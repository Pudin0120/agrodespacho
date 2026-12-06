create table public.automation_rules(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 kind text not null check(kind in ('receivable_overdue','fiscal_due','dispatch_overdue','ocr_failed','incident_overdue')),
 enabled boolean not null default false, interval_minutes int not null default 60 check(interval_minutes in (15,60,360,1440)),
 threshold_days int not null default 0 check(threshold_days between 0 and 30),
 revision int not null default 1 check(revision>0), next_run_at timestamptz not null default clock_timestamp(),
 last_run_at timestamptz, last_result text check(last_result in ('success','partial','failed')),
 updated_by uuid not null references auth.users(id), updated_at timestamptz not null default clock_timestamp(),
 unique(organization_id,kind),unique(organization_id,id),
 check(kind not in ('ocr_failed','incident_overdue') or threshold_days=0)
);
create index automation_rules_due_idx on public.automation_rules(next_run_at,id) where enabled;
create index automation_rules_actor_idx on public.automation_rules(updated_by);
create table public.automation_alerts(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,rule_id uuid not null,source_id uuid not null,
 status text not null default 'open' check(status in ('open','acknowledged','resolved')),
 generation int not null default 1 check(generation>0), revision int not null default 1 check(revision>0),
 source_label text not null, source_due_at timestamptz, first_seen_at timestamptz not null default clock_timestamp(),
 last_seen_at timestamptz not null default clock_timestamp(), acknowledged_by uuid references auth.users(id), acknowledged_at timestamptz, acknowledgement text,
 resolved_at timestamptz, foreign key(organization_id,rule_id) references public.automation_rules(organization_id,id),
 unique(organization_id,rule_id,source_id),unique(organization_id,id),
 check((status='resolved')=(resolved_at is not null)),check((acknowledged_by is null)=(acknowledged_at is null))
);
create index automation_alerts_inbox_idx on public.automation_alerts(organization_id,status,source_due_at);
create index automation_alerts_ack_idx on public.automation_alerts(acknowledged_by);
create table public.automation_runs(
 id bigint generated always as identity primary key, organization_id uuid not null,rule_id uuid not null,
 started_at timestamptz not null,finished_at timestamptz not null,
 status text not null check(status in ('success','partial','failed')),
 opened_count int not null default 0 check(opened_count>=0),resolved_count int not null default 0 check(resolved_count>=0),
 trigger_kind text not null check(trigger_kind in ('manual','scheduled')), actor_id uuid references auth.users(id),
 foreign key(organization_id,rule_id) references public.automation_rules(organization_id,id),
 check((trigger_kind='manual')=(actor_id is not null))
);
create index automation_runs_rule_idx on public.automation_runs(organization_id,rule_id,started_at desc);
create index automation_runs_actor_idx on public.automation_runs(actor_id);
alter table public.automation_rules enable row level security;
alter table public.automation_alerts enable row level security;
alter table public.automation_runs enable row level security;
revoke all on public.automation_rules,public.automation_alerts,public.automation_runs from public,anon,authenticated;
grant select on public.automation_rules,public.automation_alerts,public.automation_runs to authenticated;
create policy automation_rules_read on public.automation_rules for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy automation_alerts_read on public.automation_alerts for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy automation_runs_read on public.automation_runs for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger automation_rules_audit after insert or update on public.automation_rules for each row execute function private.audit_change();

create function private.automation_candidates(org uuid,rule_kind text,days int,stamp timestamptz)
returns table(source_id uuid,source_label text,source_due_at timestamptz)
language sql stable security invoker set search_path='' as $$
 with company as (select timezone,(stamp at time zone timezone)::date as today from public.organizations where id=org)
 select b.receivable_id,'Cartera '||left(b.receivable_id::text,8),b.due_date::timestamp at time zone c.timezone
 from public.customer_balances b cross join company c
 where rule_kind='receivable_overdue' and b.organization_id=org and b.status='approved' and b.amount_due>0 and b.due_date<c.today-days
 union all
 select b.obligation_id,'Obligación '||b.tax_kind,b.due_date::timestamp at time zone c.timezone
 from public.fiscal_obligation_balances b cross join company c
 where rule_kind='fiscal_due' and b.organization_id=org and b.status='approved' and b.amount_due>0 and b.due_date<=c.today+days
 union all
 select d.id,coalesce(nullif(d.reference,''),'Despacho '||left(d.id::text,8)),d.scheduled_date::timestamp at time zone c.timezone
 from public.dispatches d cross join company c
 where rule_kind='dispatch_overdue' and d.organization_id=org and d.status in ('reserved','in_transit') and d.scheduled_date<c.today-days
 union all
 select j.id,'OCR '||j.category||' · '||coalesce(j.failure_code,'sin código'),coalesce(j.finished_at,j.created_at)
 from public.ocr_jobs j where rule_kind='ocr_failed' and j.organization_id=org and j.status='failed'
 union all
 select i.id,'Incidencia '||i.category,i.due_at
 from public.fiscal_incidents i where rule_kind='incident_overdue' and i.organization_id=org and i.status<>'closed' and i.due_at<stamp
$$;
revoke all on function private.automation_candidates(uuid,text,int,timestamptz) from public,anon,authenticated;

create function private.automation_run(rule_key uuid,mode text,actor uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.automation_rules%rowtype; stamp timestamptz:=clock_timestamp(); opened int:=0; closed int:=0; pending boolean:=false; result_state text; run_key bigint;
begin
 select * into strict r from public.automation_rules where id=rule_key for update;
 if not r.enabled then raise exception 'automation rule disabled' using errcode='22023';end if;
 if mode not in ('manual','scheduled') or (mode='manual')<>(actor is not null) then raise exception 'invalid automation mode';end if;
 if mode='scheduled' and r.next_run_at>stamp then return jsonb_build_object('id',r.id,'status','not_due');end if;
 begin
  update public.automation_alerts a set status='resolved',resolved_at=stamp,revision=a.revision+1
  where a.organization_id=r.organization_id and a.rule_id=r.id and a.status<>'resolved'
  and not exists(select 1 from private.automation_candidates(r.organization_id,r.kind,r.threshold_days,stamp) c where c.source_id=a.source_id);
  get diagnostics closed=row_count;
  with candidates as materialized(
   select c.* from private.automation_candidates(r.organization_id,r.kind,r.threshold_days,stamp) c
   where not exists(select 1 from public.automation_alerts a where a.organization_id=r.organization_id and a.rule_id=r.id and a.source_id=c.source_id and a.status<>'resolved')
   order by c.source_due_at nulls last,c.source_id limit 251
  ), changed as (
   insert into public.automation_alerts(organization_id,rule_id,source_id,source_label,source_due_at,first_seen_at,last_seen_at)
   select r.organization_id,r.id,c.source_id,left(c.source_label,240),c.source_due_at,stamp,stamp from candidates c order by c.source_due_at nulls last,c.source_id limit 250
   on conflict(organization_id,rule_id,source_id) do update set status='open',generation=automation_alerts.generation+1,revision=automation_alerts.revision+1,source_label=excluded.source_label,source_due_at=excluded.source_due_at,first_seen_at=stamp,last_seen_at=stamp,acknowledged_by=null,acknowledged_at=null,acknowledgement=null,resolved_at=null
   where automation_alerts.status='resolved' returning 1
  )
  select (select count(*) from changed),(select count(*)>250 from candidates) into opened,pending;
  result_state:=case when pending then 'partial' else 'success' end;
 exception when others then
  opened:=0;closed:=0;result_state:='failed';
 end;
 update public.automation_rules set last_run_at=stamp,last_result=result_state,next_run_at=clock_timestamp()+make_interval(mins=>case when result_state='partial' then 15 when result_state='failed' then 30 else r.interval_minutes end) where id=r.id;
 insert into public.automation_runs(organization_id,rule_id,started_at,finished_at,status,opened_count,resolved_count,trigger_kind,actor_id)
 values(r.organization_id,r.id,stamp,clock_timestamp(),result_state,opened,closed,mode,actor) returning id into run_key;
 return jsonb_build_object('id',r.id,'run_id',run_key,'status',result_state,'opened',opened,'resolved',closed);
end $$;
revoke all on function private.automation_run(uuid,text,uuid) from public,anon,authenticated;
create function private.automation_tick() returns int language plpgsql security invoker set search_path='' as $$
declare r record; n int:=0;
begin
 if not pg_try_advisory_xact_lock(734681,20261206) then return 0;end if;
 for r in select id from public.automation_rules where enabled and next_run_at<=clock_timestamp() order by next_run_at,id limit 20 for update skip locked loop
  perform private.automation_run(r.id,'scheduled',null);n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function private.automation_tick() from public,anon,authenticated;

create function private.automation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;r public.automation_rules%rowtype;a public.automation_alerts%rowtype;answer jsonb;rule_kind_value text;expected int;enabled_value boolean;interval_value int;days int;note text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('automation.configure','automation.run','automation.acknowledge') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid automation request' using errcode='22023';end if;
 if act<>'automation.acknowledge' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act='automation.acknowledge' then array['owner','admin','accountant'] else array['owner','admin'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if coalesce(p->>'revision','')!~'^[0-9]{1,9}$' then raise exception 'invalid automation revision' using errcode='22023';end if;
 expected:=(p->>'revision')::int;
 if act='automation.configure' then
  if (p-array['kind','revision','enabled','interval_minutes','threshold_days'])<>'{}'::jsonb or jsonb_typeof(p->'enabled') is distinct from 'boolean' or coalesce(p->>'interval_minutes','')!~'^[0-9]{1,4}$' or coalesce(p->>'threshold_days','')!~'^[0-9]{1,2}$' then raise exception 'invalid automation configuration' using errcode='22023';end if;
  rule_kind_value:=p->>'kind';enabled_value:=(p->>'enabled')::boolean;interval_value:=(p->>'interval_minutes')::int;days:=(p->>'threshold_days')::int;
  select * into r from public.automation_rules where organization_id=org and automation_rules.kind=rule_kind_value for update;
  if not found then
   if expected<>0 then raise exception 'automation revision changed' using errcode='22023';end if;
   insert into public.automation_rules(organization_id,kind,enabled,interval_minutes,threshold_days,updated_by) values(org,rule_kind_value,enabled_value,interval_value,days,actor) returning * into r;
  else
   if r.revision<>expected then raise exception 'automation revision changed' using errcode='22023';end if;
   update public.automation_rules set enabled=enabled_value,interval_minutes=interval_value,threshold_days=days,revision=revision+1,updated_by=actor,updated_at=clock_timestamp(),next_run_at=clock_timestamp() where id=r.id returning * into r;
  end if;
  answer:=jsonb_build_object('id',r.id,'revision',r.revision);
 elsif act='automation.run' then
  if (p-array['id','revision'])<>'{}'::jsonb then raise exception 'invalid automation request' using errcode='22023';end if;
  select * into strict r from public.automation_rules where organization_id=org and id=(p->>'id')::uuid for update;
  if r.revision<>expected then raise exception 'automation revision changed' using errcode='22023';end if;
  if r.last_run_at>clock_timestamp()-interval '30 seconds' then raise exception 'automation run cooldown' using errcode='22023';end if;
  answer:=private.automation_run(r.id,'manual',actor);
 else
  if (p-array['id','revision','note'])<>'{}'::jsonb then raise exception 'invalid automation request' using errcode='22023';end if;
  note:=private.catalog_text(p->>'note',500,true);if length(note)<5 then raise exception 'acknowledgement required' using errcode='22023';end if;
  select * into strict a from public.automation_alerts where organization_id=org and id=(p->>'id')::uuid for update;
  if a.revision<>expected or a.status<>'open' then raise exception 'automation revision changed' using errcode='22023';end if;
  update public.automation_alerts set status='acknowledged',acknowledged_by=actor,acknowledged_at=clock_timestamp(),acknowledgement=note,revision=revision+1 where id=a.id returning * into a;
  answer:=jsonb_build_object('id',a.id,'revision',a.revision);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.automation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.automation_command(uuid,uuid,text,jsonb) to authenticated;
create function public.automation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.automation_command(org,req,act,p)$$;
revoke all on function public.automation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.automation_command(uuid,uuid,text,jsonb) to authenticated;

alter table public.automation_runs add column failure_code text check(failure_code is null or failure_code~'^[0-9A-Z]{5}$');
create table public.automation_alert_events(
 id bigint generated always as identity primary key,organization_id uuid not null,alert_id uuid not null,generation int not null check(generation>0),
 event_kind text not null check(event_kind in ('opened','reopened','acknowledged','resolved','baseline')),
 actor_id uuid references auth.users(id),note text,occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,alert_id) references public.automation_alerts(organization_id,id)
);
create index automation_alert_events_history_idx on public.automation_alert_events(organization_id,alert_id,id);
create index automation_alert_events_actor_idx on public.automation_alert_events(actor_id);
create table public.workflow_tasks(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,alert_id uuid not null,generation int not null check(generation>0),
 status text not null default 'open' check(status in ('open','in_progress','resolved')),priority text not null check(priority in ('high','normal')),
 assigned_to uuid references auth.users(id),revision int not null default 1 check(revision>0),escalation_level int not null default 0 check(escalation_level between 0 and 2),
 created_at timestamptz not null default clock_timestamp(),due_at timestamptz not null,resolved_at timestamptz,
 foreign key(organization_id,alert_id) references public.automation_alerts(organization_id,id),
 unique(organization_id,id),unique(organization_id,alert_id,generation),
 check((status='resolved')=(resolved_at is not null))
);
create index workflow_tasks_inbox_idx on public.workflow_tasks(organization_id,status,due_at);
create index workflow_tasks_escalation_idx on public.workflow_tasks(due_at,id) where status<>'resolved' and escalation_level<2;
create index workflow_tasks_assignee_idx on public.workflow_tasks(assigned_to);
create table public.workflow_task_events(
 id bigint generated always as identity primary key,organization_id uuid not null,task_id uuid not null,
 event_kind text not null check(event_kind in ('opened','assigned','started','noted','escalated','resolved')),
 actor_id uuid references auth.users(id),assignee_id uuid references auth.users(id),note text,escalation_level int not null check(escalation_level between 0 and 2),
 occurred_at timestamptz not null default clock_timestamp(),foreign key(organization_id,task_id) references public.workflow_tasks(organization_id,id)
);
create index workflow_task_events_history_idx on public.workflow_task_events(organization_id,task_id,id);
create index workflow_task_events_actor_idx on public.workflow_task_events(actor_id);
create index workflow_task_events_assignee_idx on public.workflow_task_events(assignee_id);
create table public.workflow_notifications(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,task_id uuid not null,event_id bigint not null references public.workflow_task_events(id),
 recipient_id uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),read_at timestamptz,
 foreign key(organization_id,task_id) references public.workflow_tasks(organization_id,id),unique(event_id,recipient_id)
);
create index workflow_notifications_inbox_idx on public.workflow_notifications(organization_id,recipient_id,read_at,created_at desc);
create index workflow_notifications_task_idx on public.workflow_notifications(organization_id,task_id);
create index workflow_notifications_recipient_idx on public.workflow_notifications(recipient_id);
alter table public.automation_alert_events enable row level security;
alter table public.workflow_tasks enable row level security;
alter table public.workflow_task_events enable row level security;
alter table public.workflow_notifications enable row level security;
revoke all on public.automation_alert_events,public.workflow_tasks,public.workflow_task_events,public.workflow_notifications from public,anon,authenticated;
grant select on public.automation_alert_events,public.workflow_tasks,public.workflow_task_events,public.workflow_notifications to authenticated;
create policy automation_alert_events_read on public.automation_alert_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_tasks_read on public.workflow_tasks for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_task_events_read on public.workflow_task_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_notifications_read on public.workflow_notifications for select to authenticated using(recipient_id=(select auth.uid()) and private.has_role(organization_id,array['owner','admin','accountant']));

create function private.workflow_record(t public.workflow_tasks,kind text,actor uuid,details text) returns void language plpgsql security invoker set search_path='' as $$
declare ev bigint;
begin
 insert into public.workflow_task_events(organization_id,task_id,event_kind,actor_id,assignee_id,note,escalation_level)
 values(t.organization_id,t.id,kind,actor,t.assigned_to,details,t.escalation_level) returning id into ev;
 if kind in ('opened','assigned','escalated','resolved') then
  insert into public.workflow_notifications(organization_id,task_id,event_id,recipient_id)
  select t.organization_id,t.id,ev,m.user_id from public.memberships m
  where m.organization_id=t.organization_id and m.active and m.role in ('owner','admin','accountant')
  and ((kind in ('opened','escalated') and m.role in ('owner','admin')) or m.user_id=t.assigned_to)
  on conflict(event_id,recipient_id) do nothing;
 end if;
end $$;
revoke all on function private.workflow_record(public.workflow_tasks,text,uuid,text) from public,anon,authenticated;

create function private.automation_alert_lifecycle() returns trigger language plpgsql security invoker set search_path='' as $$
declare kind text; note_value text; t public.workflow_tasks%rowtype; rule_kind text; urgency text;
begin
 if tg_op='INSERT' then kind:='opened';
 elsif new.generation<>old.generation then kind:='reopened';
 elsif new.status<>old.status then kind:=new.status;
 else return new;end if;
 if kind='acknowledged' then note_value:=new.acknowledgement;end if;
 insert into public.automation_alert_events(organization_id,alert_id,generation,event_kind,actor_id,note)
 values(new.organization_id,new.id,new.generation,kind,auth.uid(),note_value);
 if kind in ('opened','reopened') then
  select r.kind into strict rule_kind from public.automation_rules r where r.organization_id=new.organization_id and r.id=new.rule_id;
  urgency:=case when rule_kind in ('fiscal_due','incident_overdue') then 'high' else 'normal' end;
  insert into public.workflow_tasks(organization_id,alert_id,generation,priority,created_at,due_at)
  values(new.organization_id,new.id,new.generation,urgency,new.first_seen_at,new.first_seen_at+case when urgency='high' then interval '4 hours' else interval '24 hours' end)
  returning * into t;
  perform private.workflow_record(t,'opened',auth.uid(),null);
 elsif kind='resolved' then
  update public.workflow_tasks set status='resolved',resolved_at=new.resolved_at,revision=revision+1
  where organization_id=new.organization_id and alert_id=new.id and generation=new.generation and status<>'resolved' returning * into t;
  if found then perform private.workflow_record(t,'resolved',auth.uid(),'Condición de origen resuelta por evaluación automática.');end if;
 end if;
 return new;
end $$;
revoke all on function private.automation_alert_lifecycle() from public,anon,authenticated;
create trigger automation_alert_lifecycle after insert or update on public.automation_alerts for each row execute function private.automation_alert_lifecycle();

-- Preserve current state of alerts created before this migration; earlier discarded cycles cannot be reconstructed.
insert into public.automation_alert_events(organization_id,alert_id,generation,event_kind,actor_id,note)
select organization_id,id,generation,'baseline',acknowledged_by,acknowledgement from public.automation_alerts;
insert into public.workflow_tasks(organization_id,alert_id,generation,priority,created_at,due_at)
select a.organization_id,a.id,a.generation,case when r.kind in ('fiscal_due','incident_overdue') then 'high' else 'normal' end,a.first_seen_at,
 a.first_seen_at+case when r.kind in ('fiscal_due','incident_overdue') then interval '4 hours' else interval '24 hours' end
from public.automation_alerts a join public.automation_rules r on r.organization_id=a.organization_id and r.id=a.rule_id where a.status<>'resolved';
do $$declare t public.workflow_tasks%rowtype;begin for t in select * from public.workflow_tasks loop perform private.workflow_record(t,'opened',null,'Tarea inicial de alerta existente.');end loop;end$$;

create or replace function private.automation_run(rule_key uuid,mode text,actor uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.automation_rules%rowtype; stamp timestamptz:=clock_timestamp(); opened int:=0; closed int:=0; pending boolean:=false; result_state text; run_key bigint; failure_state text;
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
  update public.automation_alerts a set last_seen_at=stamp,source_label=left(c.source_label,240),source_due_at=c.source_due_at from private.automation_candidates(r.organization_id,r.kind,r.threshold_days,stamp) c where a.organization_id=r.organization_id and a.rule_id=r.id and a.source_id=c.source_id and a.status<>'resolved';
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
  get stacked diagnostics failure_state=returned_sqlstate;
  opened:=0;closed:=0;result_state:='failed';
 end;
 update public.automation_rules set last_run_at=stamp,last_result=result_state,next_run_at=clock_timestamp()+make_interval(mins=>case when result_state='partial' then 15 when result_state='failed' then 30 else r.interval_minutes end) where id=r.id;
 insert into public.automation_runs(organization_id,rule_id,started_at,finished_at,status,opened_count,resolved_count,trigger_kind,actor_id,failure_code)
 values(r.organization_id,r.id,stamp,clock_timestamp(),result_state,opened,closed,mode,actor,failure_state) returning id into run_key;
 return jsonb_build_object('id',r.id,'run_id',run_key,'status',result_state,'opened',opened,'resolved',closed);
end $$;

create function private.workflow_escalate() returns int language plpgsql security invoker set search_path='' as $$
declare t public.workflow_tasks%rowtype;n int:=0;stamp timestamptz:=clock_timestamp();
begin
 for t in select w.* from public.workflow_tasks w
 join public.automation_alerts a on a.organization_id=w.organization_id and a.id=w.alert_id and a.generation=w.generation
 join public.automation_rules r on r.organization_id=a.organization_id and r.id=a.rule_id
 where r.enabled and a.status<>'resolved' and w.status<>'resolved' and w.escalation_level<2
 and w.due_at+case when w.escalation_level=0 then interval '0' else interval '24 hours' end<=stamp
 order by w.due_at,w.id limit 100 for update of w skip locked
 loop
  update public.workflow_tasks set escalation_level=escalation_level+1,revision=revision+1 where id=t.id returning * into t;
  perform private.workflow_record(t,'escalated',null,'Plazo interno excedido; requiere seguimiento.');
  n:=n+1;
 end loop;return n;
end $$;
revoke all on function private.workflow_escalate() from public,anon,authenticated;
create or replace function private.automation_tick() returns int language plpgsql security invoker set search_path='' as $$
declare r record; n int:=0;
begin
 if not pg_try_advisory_xact_lock(734681,20261206) then return 0;end if;
 for r in select id from public.automation_rules where enabled and next_run_at<=clock_timestamp() order by next_run_at,id limit 20 for update skip locked loop
  perform private.automation_run(r.id,'scheduled',null);n:=n+1;
 end loop;
 perform private.workflow_escalate();
 return n;
end $$;

create function private.workflow_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;t public.workflow_tasks%rowtype;n public.workflow_notifications%rowtype;answer jsonb;assignee uuid;note_value text;kind text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('workflow.assign','workflow.start','workflow.note','workflow.read') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid workflow request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='workflow.read' then
  if (p-array['id'])<>'{}'::jsonb then raise exception 'invalid workflow request' using errcode='22023';end if;
  update public.workflow_notifications set read_at=coalesce(read_at,clock_timestamp()) where organization_id=org and id=(p->>'id')::uuid and recipient_id=actor returning * into strict n;
  answer:=jsonb_build_object('id',n.id);
 else
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid workflow revision' using errcode='22023';end if;
  select * into strict t from public.workflow_tasks where organization_id=org and id=(p->>'id')::uuid for update;
  if t.revision<>(p->>'revision')::int or t.status='resolved' then raise exception 'workflow revision changed or resolved' using errcode='22023';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'workflow note required' using errcode='22023';end if;
  if act='workflow.assign' then
   if (p-array['id','revision','assignee','note'])<>'{}'::jsonb then raise exception 'invalid workflow request' using errcode='22023';end if;
   assignee:=(p->>'assignee')::uuid;
   if assignee is null or ((assignee<>actor or (t.assigned_to is not null and t.assigned_to<>actor)) and not private.has_role(org,array['owner','admin'])) then raise exception 'not authorized' using errcode='42501';end if;
   if not exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=assignee and m.active and m.role in ('owner','admin','accountant')) then raise exception 'workflow assignee unavailable' using errcode='22023';end if;
   if assignee is not distinct from t.assigned_to then raise exception 'workflow already assigned' using errcode='22023';end if;
   update public.workflow_tasks set assigned_to=assignee,status='open',revision=revision+1 where id=t.id returning * into t;
   kind:='assigned';
  elsif act='workflow.start' then
   if (p-array['id','revision','note'])<>'{}'::jsonb or t.status<>'open' or t.assigned_to is distinct from actor then raise exception 'assigned workflow investigator required' using errcode='42501';end if;
   update public.workflow_tasks set status='in_progress',revision=revision+1 where id=t.id returning * into t;kind:='started';
  else
   if (p-array['id','revision','note'])<>'{}'::jsonb or (t.assigned_to is distinct from actor and not private.has_role(org,array['owner','admin'])) then raise exception 'assigned workflow investigator required' using errcode='42501';end if;
   update public.workflow_tasks set revision=revision+1 where id=t.id returning * into t;kind:='noted';
  end if;
  perform private.workflow_record(t,kind,actor,note_value);
  answer:=jsonb_build_object('id',t.id,'revision',t.revision,'status',t.status);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.workflow_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.workflow_command(uuid,uuid,text,jsonb) to authenticated;
create function public.workflow_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.workflow_command(org,req,act,p)$$;
revoke all on function public.workflow_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.workflow_command(uuid,uuid,text,jsonb) to authenticated;
create view public.workflow_task_status with(security_invoker=true) as
select t.*,a.source_label,a.source_id,a.status as alert_status,r.kind as rule_kind,r.enabled as rule_enabled,
(t.status<>'resolved' and t.due_at<statement_timestamp()) as overdue
from public.workflow_tasks t join public.automation_alerts a on a.organization_id=t.organization_id and a.id=t.alert_id
join public.automation_rules r on r.organization_id=a.organization_id and r.id=a.rule_id;
revoke all on public.workflow_task_status from public,anon,authenticated;
grant select on public.workflow_task_status to authenticated;

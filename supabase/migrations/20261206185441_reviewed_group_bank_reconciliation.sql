create table public.bank_groups(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,account_id uuid not null,
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 signed_amount numeric(24,2) not null check(signed_amount<>0),reason text not null check(length(reason) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by)
);
create table public.bank_group_lines(
 organization_id uuid not null,group_id uuid not null,statement_id uuid not null,active boolean not null default true,
 primary key(organization_id,group_id,statement_id),
 foreign key(organization_id,group_id) references public.bank_groups(organization_id,id),
 foreign key(organization_id,statement_id) references public.bank_statement_lines(organization_id,id));
create table public.bank_group_movements(
 organization_id uuid not null,group_id uuid not null,movement_id uuid not null,active boolean not null default true,
 primary key(organization_id,group_id,movement_id),
 foreign key(organization_id,group_id) references public.bank_groups(organization_id,id),
 foreign key(organization_id,movement_id) references public.cash_movements(organization_id,id));
create unique index bank_group_line_active on public.bank_group_lines(organization_id,statement_id) where active;
create unique index bank_group_movement_active on public.bank_group_movements(organization_id,movement_id) where active;
create index bank_group_line_lookup on public.bank_group_lines(organization_id,statement_id);
create index bank_group_movement_lookup on public.bank_group_movements(organization_id,movement_id);
create index bank_groups_account_idx on public.bank_groups(organization_id,account_id);
create index bank_groups_creator_idx on public.bank_groups(created_by);
create index bank_groups_reviewer_idx on public.bank_groups(reviewed_by);
alter table public.bank_groups enable row level security;
alter table public.bank_group_lines enable row level security;
alter table public.bank_group_movements enable row level security;
revoke all on public.bank_groups,public.bank_group_lines,public.bank_group_movements from public,anon,authenticated;
grant select on public.bank_groups,public.bank_group_lines,public.bank_group_movements to authenticated;
create policy bank_groups_read on public.bank_groups for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy bank_group_lines_read on public.bank_group_lines for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy bank_group_movements_read on public.bank_group_movements for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger bank_groups_audit after insert or update on public.bank_groups for each row execute function private.audit_change();
create function private.guard_bank_match_group() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.bank_group_lines where organization_id=new.organization_id and statement_id=new.statement_id and active) or exists(select 1 from public.bank_group_movements where organization_id=new.organization_id and movement_id=new.movement_id and active) then raise exception 'bank reconciliation already assigned' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_bank_match_group() from public,anon,authenticated;
create trigger guard_bank_match_group before insert on public.bank_matches for each row execute function private.guard_bank_match_group();
create function private.bank_group_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;g public.bank_groups%rowtype;aid uuid;rid uuid;
 lines uuid[];movs uuid[];n int;total_lines numeric;total_movs numeric;min_day date;max_day date;min_mov date;max_mov date;positive boolean;negative boolean;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('bank.group_create','bank.group_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid reconciliation group' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);
 if length(note_value)<5 then raise exception 'reconciliation reason required' using errcode='22023';end if;
 if act='bank.group_create' then
  if (p-array['account_id','statement_ids','movement_ids','note'])<>'{}'::jsonb or jsonb_typeof(p->'statement_ids') is distinct from 'array' or jsonb_typeof(p->'movement_ids') is distinct from 'array' or jsonb_array_length(p->'statement_ids') not between 1 and 50 or jsonb_array_length(p->'movement_ids') not between 1 and 50 then raise exception 'invalid reconciliation group' using errcode='22023';end if;
  aid:=(p->>'account_id')::uuid;
  if not exists(select 1 from public.cash_accounts where organization_id=org and id=aid and account_kind='bank') then raise exception 'invalid reconciliation account' using errcode='22023';end if;
  select array_agg(x::uuid) into lines from jsonb_array_elements_text(p->'statement_ids') x;
  select array_agg(x::uuid) into movs from jsonb_array_elements_text(p->'movement_ids') x;
  select count(*),sum(signed_amount),min(business_date),max(business_date),bool_or(signed_amount>0),bool_or(signed_amount<0) into n,total_lines,min_day,max_day,positive,negative from public.bank_statement_lines where organization_id=org and account_id=aid and id=any(lines);
  if n<>cardinality(lines) or positive and negative then raise exception 'reconciliation requires unique same-direction bank lines' using errcode='22023';end if;
  select count(*),sum(case when m.direction='in' then m.amount else -m.amount end),min(e.business_date),max(e.business_date),bool_or(m.direction='in'),bool_or(m.direction='out') into n,total_movs,min_mov,max_mov,positive,negative from public.cash_movements m join public.treasury_events e on e.organization_id=m.organization_id and e.id=m.event_id where m.organization_id=org and m.account_id=aid and m.id=any(movs) and e.kind<>'opening';
  if n<>cardinality(movs) or positive and negative or total_lines is distinct from total_movs then raise exception 'reconciliation group totals or direction mismatch' using errcode='22023';end if;
  if greatest(abs(max_day-min_mov),abs(max_mov-min_day))>7 then raise exception 'bank date outside matching window' using errcode='22023';end if;
  if exists(select 1 from public.bank_matches where organization_id=org and (statement_id=any(lines) or movement_id=any(movs))) or exists(select 1 from public.bank_group_lines where organization_id=org and statement_id=any(lines) and active) or exists(select 1 from public.bank_group_movements where organization_id=org and movement_id=any(movs) and active) then raise exception 'bank reconciliation already assigned' using errcode='22023';end if;
  insert into public.bank_groups(organization_id,account_id,signed_amount,reason,created_by) values(org,aid,total_lines,note_value,actor) returning id into rid;
  insert into public.bank_group_lines(organization_id,group_id,statement_id) select org,rid,x from unnest(lines)x;
  insert into public.bank_group_movements(organization_id,group_id,movement_id) select org,rid,x from unnest(movs)x;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid reconciliation review' using errcode='22023';end if;
  select * into strict g from public.bank_groups where organization_id=org and id=(p->>'id')::uuid;
  if g.status<>'draft' then raise exception 'reconciliation group already reviewed' using errcode='22023';end if;
  if g.created_by=actor then raise exception 'independent reconciliation review required' using errcode='42501';end if;
  rid:=g.id;
  update public.bank_groups set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  if p->>'decision'='rejected' then update public.bank_group_lines set active=false where organization_id=org and group_id=rid;update public.bank_group_movements set active=false where organization_id=org and group_id=rid;end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.bank_group_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.bank_group_command(uuid,uuid,text,jsonb) to authenticated;
create function public.bank_group_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.bank_group_command(org,req,act,p)$$;
revoke all on function public.bank_group_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.bank_group_command(uuid,uuid,text,jsonb) to authenticated;
create or replace view public.cash_journal with(security_invoker=true) as SELECT m.organization_id,
    m.id AS movement_id,
    m.account_id,
    a.name AS account_name,
    a.account_kind,
    e.id AS event_id,
    e.kind,
    e.business_date,
    e.external_reference,
    e.currency_code,
    m.direction,
    m.amount,
    (EXISTS ( SELECT 1
           FROM bank_matches b
          WHERE b.organization_id = m.organization_id AND b.movement_id = m.id)) OR EXISTS (SELECT 1 FROM public.bank_group_movements gm JOIN public.bank_groups g ON g.organization_id=gm.organization_id AND g.id=gm.group_id WHERE gm.organization_id=m.organization_id AND gm.movement_id=m.id AND gm.active AND g.status='approved') AS reconciled
   FROM cash_movements m
     JOIN treasury_events e ON e.organization_id = m.organization_id AND e.id = m.event_id
     JOIN cash_accounts a ON a.organization_id = m.organization_id AND a.id = m.account_id;
create or replace view public.bank_reconciliation_queue with(security_invoker=true) as SELECT organization_id,
    id AS statement_id,
    account_id,
    external_id,
    business_date,
    signed_amount,
    description,
    (EXISTS ( SELECT 1
           FROM bank_matches b
          WHERE b.organization_id = l.organization_id AND b.statement_id = l.id)) OR EXISTS (SELECT 1 FROM public.bank_group_lines gl JOIN public.bank_groups g ON g.organization_id=gl.organization_id AND g.id=gl.group_id WHERE gl.organization_id=l.organization_id AND gl.statement_id=l.id AND gl.active AND g.status='approved') AS reconciled
   FROM bank_statement_lines l;
create view public.bank_group_available_lines with(security_invoker=true) as select q.* from public.bank_reconciliation_queue q where not q.reconciled and not exists(select 1 from public.bank_group_lines l where l.organization_id=q.organization_id and l.statement_id=q.statement_id and l.active);
create view public.bank_group_available_movements with(security_invoker=true) as select q.* from public.cash_journal q where q.account_kind='bank' and q.kind<>'opening' and not q.reconciled and not exists(select 1 from public.bank_group_movements m where m.organization_id=q.organization_id and m.movement_id=q.movement_id and m.active);
revoke all on public.bank_group_available_lines,public.bank_group_available_movements from public,anon,authenticated;
grant select on public.bank_group_available_lines,public.bank_group_available_movements to authenticated;

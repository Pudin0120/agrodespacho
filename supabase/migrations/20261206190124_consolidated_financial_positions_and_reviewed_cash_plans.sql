create view public.finance_open_positions with(security_invoker=true) as
select b.organization_id,'customer'::text source_kind,b.receivable_id source_id,b.customer_id party_id,'in'::text direction,b.currency_code,r.business_date,b.due_date,b.amount_due,r.sale_id::text reference
from public.customer_balances b join public.customer_receivables r on r.organization_id=b.organization_id and r.id=b.receivable_id where b.status='approved' and b.amount_due>0
union all
select b.organization_id,'producer',b.settlement_id,b.supplier_id,'out',b.currency_code,s.business_date,null::date,b.amount_due,coalesce(s.reference,s.id::text)
from public.producer_balances b join public.producer_settlements s on s.organization_id=b.organization_id and s.id=b.settlement_id where b.status='approved' and b.amount_due>0
union all
select b.organization_id,'transport',b.contract_id,b.beneficiary_id,'out',b.currency_code,(c.approved_at at time zone o.timezone)::date,null::date,b.amount_due,c.dispatch_id::text
from public.transport_balances b join public.transport_contracts c on c.organization_id=b.organization_id and c.id=b.contract_id join public.organizations o on o.id=b.organization_id where b.status='settled' and b.amount_due>0
union all
select b.organization_id,'transport_refund',b.contract_id,b.beneficiary_id,'in',b.currency_code,(coalesce(c.cancelled_at,c.approved_at) at time zone o.timezone)::date,null::date,b.amount_recoverable,c.dispatch_id::text
from public.transport_balances b join public.transport_contracts c on c.organization_id=b.organization_id and c.id=b.contract_id join public.organizations o on o.id=b.organization_id where b.status in ('settled','cancelled') and b.amount_recoverable>0
union all
select b.organization_id,case when b.kind='receivable' then 'legacy_receivable' else 'legacy_payable' end,b.id,b.party_id,case when b.kind='receivable' then 'in' else 'out' end,b.currency_code,b.original_date,b.due_date,b.amount_due,b.external_reference
from public.legacy_position_balances b where b.accounting_status='posted' and b.amount_due>0
union all
select b.organization_id,'fiscal',b.obligation_id,b.authority_party_id,'out',b.currency_code,b.business_date,b.due_date,b.amount_due,b.obligation_id::text
from public.fiscal_obligation_balances b where b.status='approved' and b.amount_due>0;
revoke all on public.finance_open_positions from public,anon,authenticated;
grant select on public.finance_open_positions to authenticated;
create table public.cash_plans(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 source_kind text not null check(source_kind in ('customer','producer','transport','transport_refund','legacy_receivable','legacy_payable','fiscal')),
 source_id uuid not null,party_id uuid not null,direction text not null check(direction in ('in','out')),currency_code char(3) not null,
 scheduled_date date not null,amount numeric(24,2) not null check(amount>0),balance_at_creation numeric(24,2) not null check(balance_at_creation>=amount),
 status text not null default 'draft' check(status in ('draft','approved','rejected','cancelled')),
 note text not null check(length(note) between 5 and 500),created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 cancelled_by uuid references auth.users(id),cancelled_at timestamptz,cancel_note text,
 unique(organization_id,id),foreign key(organization_id,party_id) references public.parties(organization_id,id),
 check((reviewed_by is null)=(reviewed_at is null) and (reviewed_by is null)=(review_note is null)),
 check(status not in ('approved','rejected') or reviewed_by is not null),check(status<>'draft' or reviewed_by is null),check(reviewed_by is null or reviewed_by<>created_by),
 check((status='cancelled')=(cancelled_by is not null and cancelled_at is not null and cancel_note is not null)));
create unique index cash_plan_active_source on public.cash_plans(organization_id,source_kind,source_id) where status in ('draft','approved');
create index cash_plan_party_idx on public.cash_plans(organization_id,party_id);
create index cash_plan_creator_idx on public.cash_plans(created_by);
create index cash_plan_reviewer_idx on public.cash_plans(reviewed_by);
create index cash_plan_cancel_idx on public.cash_plans(cancelled_by);
alter table public.cash_plans enable row level security;
revoke all on public.cash_plans from public,anon,authenticated;
grant select on public.cash_plans to authenticated;
create policy cash_plan_read on public.cash_plans for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger cash_plan_audit after insert or update on public.cash_plans for each row execute function private.audit_change();
create view public.cash_plan_status with(security_invoker=true) as
select p.*,coalesce(b.amount_due,0) current_balance,
case when p.status='approved' then least(p.amount,coalesce(b.amount_due,0)) else 0::numeric end effective_amount,
case when b.source_id is null then 'source_closed' when b.amount_due<p.amount then 'balance_reduced' else 'current' end source_state
from public.cash_plans p left join public.finance_open_positions b on b.organization_id=p.organization_id and b.source_kind=p.source_kind and b.source_id=p.source_id;
revoke all on public.cash_plan_status from public,anon,authenticated;
grant select on public.cash_plan_status to authenticated;
create function private.cash_plan_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;plan public.cash_plans%rowtype;pos public.finance_open_positions%rowtype;today date;day_value date;amt numeric;note_value text;rid uuid;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('cash_plan.create','cash_plan.review','cash_plan.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid cash plan' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'cash plan justification required' using errcode='22023';end if;
 if act='cash_plan.create' then
  if (p-array['source_kind','source_id','scheduled_date','amount','note'])<>'{}'::jsonb or coalesce(p->>'scheduled_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid cash plan' using errcode='22023';end if;
  select * into strict pos from public.finance_open_positions where organization_id=org and source_kind=p->>'source_kind' and source_id=(p->>'source_id')::uuid;
  amt:=private.treasury_amount(p->>'amount');day_value:=(p->>'scheduled_date')::date;
  if day_value<today or day_value>today+365 or amt>pos.amount_due then raise exception 'cash plan date or amount invalid' using errcode='22023';end if;
  if exists(select 1 from public.cash_plans where organization_id=org and source_kind=pos.source_kind and source_id=pos.source_id and status in ('draft','approved')) then raise exception 'cash plan already active' using errcode='22023';end if;
  insert into public.cash_plans(organization_id,source_kind,source_id,party_id,direction,currency_code,scheduled_date,amount,balance_at_creation,note,created_by)
  values(org,pos.source_kind,pos.source_id,pos.party_id,pos.direction,pos.currency_code,day_value,amt,pos.amount_due,note_value,actor) returning id into rid;
 else
  select * into strict plan from public.cash_plans where organization_id=org and id=(p->>'id')::uuid;
  rid:=plan.id;
  if act='cash_plan.review' then
   if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') or plan.status<>'draft' then raise exception 'invalid cash plan review' using errcode='22023';end if;
   if plan.created_by=actor then raise exception 'independent cash plan review required' using errcode='42501';end if;
   if p->>'decision'='approved' then
    if plan.scheduled_date<today or not exists(select 1 from public.finance_open_positions b where b.organization_id=org and b.source_kind=plan.source_kind and b.source_id=plan.source_id and b.amount_due>=plan.amount) then raise exception 'cash plan source changed' using errcode='22023';end if;
   end if;
   update public.cash_plans set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   if (p-array['id','note'])<>'{}'::jsonb or plan.status not in ('draft','approved') then raise exception 'invalid cash plan cancellation' using errcode='22023';end if;
   if plan.status='approved' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
   update public.cash_plans set status='cancelled',cancelled_by=actor,cancelled_at=clock_timestamp(),cancel_note=note_value where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.cash_plan_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.cash_plan_command(uuid,uuid,text,jsonb) to authenticated;
create function public.cash_plan_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.cash_plan_command(org,req,act,p)$$;
revoke all on function public.cash_plan_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.cash_plan_command(uuid,uuid,text,jsonb) to authenticated;
create view public.finance_position_schedule with(security_invoker=true) as
select b.*,p.id plan_id,coalesce(p.status,'none') plan_status,coalesce(p.effective_amount,0) scheduled_amount,
case when p.status='approved' then p.scheduled_date end planned_date,
b.amount_due-coalesce(p.effective_amount,0) unscheduled_amount,
case when b.due_date is null then 'undated' when b.due_date>=(statement_timestamp() at time zone o.timezone)::date then 'current'
when (statement_timestamp() at time zone o.timezone)::date-b.due_date<=30 then '1_30'
when (statement_timestamp() at time zone o.timezone)::date-b.due_date<=60 then '31_60'
when (statement_timestamp() at time zone o.timezone)::date-b.due_date<=90 then '61_90' else '90_plus' end aging_bucket
from public.finance_open_positions b join public.organizations o on o.id=b.organization_id left join public.cash_plan_status p on p.organization_id=b.organization_id and p.source_kind=b.source_kind and p.source_id=b.source_id and p.status in ('draft','approved');
revoke all on public.finance_position_schedule from public,anon,authenticated;
grant select on public.finance_position_schedule to authenticated;

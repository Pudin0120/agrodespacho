create table public.ledger_close_snapshots(
 organization_id uuid not null,period_id uuid not null,month_start date not null,currency_code char(3) not null,
 assets numeric not null,liabilities numeric not null,equity numeric not null,cumulative_result numeric not null,
 monthly_income numeric not null,monthly_cost numeric not null,monthly_expense numeric not null,
 debit_total numeric not null,credit_total numeric not null,voucher_count bigint not null,
 purchase_clearing_balance numeric not null,consignment_clearing_balance numeric not null,
 closed_by uuid not null references auth.users(id),closed_at timestamptz not null,
 primary key(organization_id,period_id),foreign key(organization_id,period_id) references public.ledger_periods(organization_id,id),
 check(debit_total=credit_total),check(assets=liabilities+equity+cumulative_result),check(voucher_count>=0)
);
create index ledger_close_snapshot_actor_idx on public.ledger_close_snapshots(closed_by);
alter table public.ledger_close_snapshots enable row level security;
revoke all on public.ledger_close_snapshots from public,anon,authenticated;
grant select on public.ledger_close_snapshots to authenticated;
create policy ledger_close_snapshot_read on public.ledger_close_snapshots for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create function private.capture_ledger_close() returns trigger language plpgsql security invoker set search_path='' as $$
declare s public.ledger_monthly_management_summary%rowtype;d numeric;c numeric;n bigint;
begin
 if old.status='open' and new.status='closed' then
  -- Use the existing closing command under its organization lock. Historical
  -- openings must also be posted; never compare a past close with today's auxiliary balances.
  if not private.has_role(new.organization_id,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
  if exists(select 1 from public.legacy_position_balances b where b.organization_id=new.organization_id and b.cutoff_date<new.month_start+interval '1 month' and b.accounting_status<>'posted') then raise exception 'unposted legacy opening positions exist' using errcode='22023';end if;
  select * into strict s from public.ledger_monthly_management_summary where organization_id=new.organization_id and period_id=new.id;
  select coalesce(sum(debit),0),coalesce(sum(credit),0),count(distinct voucher_id) into d,c,n from public.ledger_journal where organization_id=new.organization_id and period_id=new.id;
  insert into public.ledger_close_snapshots(organization_id,period_id,month_start,currency_code,assets,liabilities,equity,cumulative_result,monthly_income,monthly_cost,monthly_expense,debit_total,credit_total,voucher_count,purchase_clearing_balance,consignment_clearing_balance,closed_by,closed_at)
  values(new.organization_id,new.id,new.month_start,s.currency_code,s.assets,s.liabilities,s.equity,s.cumulative_result,s.monthly_income,s.monthly_cost,s.monthly_expense,d,c,n,s.purchase_clearing_balance,s.consignment_clearing_balance,new.closed_by,new.closed_at);
 end if;
 return new;
end $$;
revoke all on function private.capture_ledger_close() from public,anon,authenticated;
create trigger capture_ledger_close after update of status on public.ledger_periods for each row execute function private.capture_ledger_close();
create view public.profitability_monthly_dimension with(security_invoker=true) as
select p.organization_id,date_trunc('month',r.recorded_at at time zone o.timezone)::date month_start,k.dimension,k.dimension_id,p.currency_code,
 count(*) item_count,count(*) filter(where p.provisional_contribution is null) unvalued_items,
 count(*) filter(where not p.differences_resolved or not p.freight_settled or not p.registered_contracts_settled) incomplete_items,
 sum(p.accepted_sales_value) accepted_sales_value,sum(p.accepted_goods_cost) owned_goods_cost,sum(p.delivery_loss_cost) delivery_loss_cost,
 sum(p.commission_amount) commissions,sum(p.approved_logistics_cost) approved_logistics_cost,
 sum(p.provisional_contribution) known_contribution,
 sum(case when p.provisional_contribution is not null and p.differences_resolved and p.freight_settled and p.registered_contracts_settled then p.provisional_contribution end) resolved_contribution
from public.dispatch_item_profitability p join public.delivery_results r on r.organization_id=p.organization_id and r.item_id=p.dispatch_item_id
join public.organizations o on o.id=p.organization_id cross join lateral(values('dispatch'::text,p.dispatch_id),('product',p.product_id),('customer',p.customer_id),('supplier',p.supplier_id)) k(dimension,dimension_id)
group by p.organization_id,date_trunc('month',r.recorded_at at time zone o.timezone)::date,k.dimension,k.dimension_id,p.currency_code;
revoke all on public.profitability_monthly_dimension from public,anon,authenticated;
grant select on public.profitability_monthly_dimension to authenticated;

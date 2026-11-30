-- Reconcile statutory base-cost snapshots with the managerial inventory view.
create view public.inventory_accounting_balances with(security_invoker=true) as
 select v.organization_id,v.lot_id,v.lot_code,v.currency_code,v.modality,v.valuation_status,v.on_hand_qty,v.stock_value as managerial_stock_value,
 x.capitalized_qty,x.capitalized_amount,x.consumed_qty,x.consumed_amount,
 case when x.capitalized_qty is not null then x.capitalized_amount-coalesce(x.consumed_amount,0) end as accounting_base_balance,
 v.additions as managerial_additions,
 (select count(*) from public.inventory_accounting_candidates c where c.organization_id=v.organization_id and c.lot_id=v.lot_id) as pending_sources
 from public.lot_valuation v left join lateral(
 select sum(s.quantity) filter(where s.source_kind='inventory_capital') as capitalized_qty,sum(s.amount) filter(where s.source_kind='inventory_capital') as capitalized_amount,
 sum(s.quantity) filter(where s.source_kind<>'inventory_capital') as consumed_qty,sum(s.amount) filter(where s.source_kind<>'inventory_capital') as consumed_amount
 from public.inventory_ledger_sources s left join public.ledger_vouchers j on j.organization_id=s.organization_id and j.id=s.voucher_id
 where s.organization_id=v.organization_id and s.lot_id=v.lot_id and (s.amount=0 or j.status='posted')
 )x on true;
create view public.commission_accounting_candidates with(security_invoker=true) as
 select s.organization_id,s.id as source_id,s.business_date,s.currency_code,s.supplier_id,s.gross_amount,s.commission_amount,s.adjustments_amount,s.net_amount,
 case when s.net_amount>0 and not exists(select 1 from public.ledger_vouchers v where v.organization_id=s.organization_id and v.source_kind='producer' and v.source_id=s.id and v.status='posted') then 'producer_not_posted'
 when exists(select 1 from public.producer_settlement_lines x where x.organization_id=s.organization_id and x.settlement_id=s.id and not exists(select 1 from public.customer_receivables r join public.ledger_vouchers v on v.organization_id=r.organization_id and v.source_kind='receivable' and v.source_id=r.id and v.status='posted' where r.organization_id=x.organization_id and r.dispatch_item_id=x.dispatch_item_id and r.status='approved')) then 'receivable_not_posted'
 else 'ready' end as readiness
 from public.producer_settlements s where s.status='approved' and s.modality<>'direct' and s.commission_amount>0
 and private.has_role(s.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.ledger_vouchers v where v.organization_id=s.organization_id and v.source_kind='commission_income' and v.source_id=s.id and v.status<>'rejected');
-- Monthly movements and cumulative balances through month end; no fiscal-year closing implied.
create view public.ledger_monthly_management_summary with(security_invoker=true) as
 select p.organization_id,p.id as period_id,p.month_start,p.status,o.currency_code,
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='asset'),0) as assets,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='liability'),0) as liabilities,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='equity'),0) as equity,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='income'),0)-coalesce(sum(j.debit-j.credit) filter(where j.account_class in ('expense','cost')),0) as cumulative_result,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='income' and j.business_date>=p.month_start),0) as monthly_income,
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='cost' and j.business_date>=p.month_start),0) as monthly_cost,
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='expense' and j.business_date>=p.month_start),0) as monthly_expense,
 coalesce(sum(j.debit-j.credit),0) as trial_difference,
 coalesce(sum(j.debit-j.credit) filter(where r.purpose='purchase_clearing'),0) as purchase_clearing_balance,
 coalesce(sum(j.credit-j.debit) filter(where r.purpose='consignment_clearing'),0) as consignment_clearing_balance
 from public.ledger_periods p join public.organizations o on o.id=p.organization_id
 left join public.ledger_journal j on j.organization_id=p.organization_id and j.business_date<p.month_start+interval '1 month'
 left join public.ledger_rules r on r.organization_id=j.organization_id and r.account_id=j.account_id
 where private.has_role(p.organization_id,array['owner','admin','accountant'])
 group by p.id,o.currency_code;
revoke all on public.inventory_accounting_balances,public.commission_accounting_candidates,public.ledger_monthly_management_summary from public,anon,authenticated;
grant select on public.inventory_accounting_balances,public.commission_accounting_candidates,public.ledger_monthly_management_summary to authenticated;

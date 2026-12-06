create view public.ledger_auxiliary_reconciliation with(security_invoker=true) as
with source_totals as (
 select organization_id,'cash:'||account_id::text purpose,account_id source_account,currency_code,balance expected_debit from public.cash_account_balances
 union all select organization_id,'customer_ar',null,currency_code,sum(amount_due) from public.customer_balances where status='approved' group by organization_id,currency_code
 union all select organization_id,'producer_ap',null,currency_code,-sum(amount_due) from public.producer_balances where status='approved' group by organization_id,currency_code
 union all select b.organization_id,'producer_advance',null,o.currency_code,sum(b.available) from public.producer_advance_balances b join public.organizations o on o.id=b.organization_id group by b.organization_id,o.currency_code
 union all select organization_id,'transport_ap',null,currency_code,-sum(amount_due) from public.transport_balances where status='settled' group by organization_id,currency_code
 union all select organization_id,'transport_advance',null,currency_code,sum(case when status in ('settled','cancelled') then coalesce(amount_recoverable,0) else net_paid end) from public.transport_balances group by organization_id,currency_code
 union all select organization_id,tax_kind||'_ap',null,currency_code,-sum(amount_due) from public.fiscal_obligation_balances where status='approved' group by organization_id,tax_kind,currency_code
 union all select organization_id,'inventory_asset',null,currency_code,sum(case when source_kind='inventory_capital' then s.amount else -s.amount end) from public.inventory_ledger_sources s where s.amount=0 or exists(select 1 from public.ledger_vouchers v where v.organization_id=s.organization_id and v.id=s.voucher_id and v.status='posted') group by organization_id,currency_code
 union all select organization_id,'legacy:'||account_id::text,account_id,currency_code,sum(case when kind='receivable' then amount_due else -amount_due end) from public.legacy_position_balances where accounting_status='posted' group by organization_id,account_id,currency_code
), mapped as (
 select s.organization_id,s.purpose,s.currency_code,s.expected_debit,case when s.purpose like 'cash:%' then m.account_id when s.purpose like 'legacy:%' then s.source_account else r.account_id end account_id
 from source_totals s left join public.ledger_cash_maps m on m.organization_id=s.organization_id and m.cash_account_id=s.source_account and s.purpose like 'cash:%'
 left join public.ledger_rules r on r.organization_id=s.organization_id and r.purpose=s.purpose
 union all select r.organization_id,r.purpose,o.currency_code,0,r.account_id from public.ledger_rules r join public.organizations o on o.id=r.organization_id where r.purpose in ('customer_ar','producer_ap','producer_advance','transport_ap','transport_advance','inventory_asset','income_withholding_ap','ica_withholding_ap','potato_levy_ap')
), grouped as (
 select organization_id,account_id,currency_code,case when account_id is null then min(purpose) else string_agg(distinct purpose,', ' order by purpose) end purposes,sum(expected_debit) auxiliary_net_debit
 from mapped group by organization_id,account_id,currency_code,case when account_id is null then purpose end
)
select g.organization_id,g.account_id,g.currency_code,g.purposes,a.code,a.name account_name,g.auxiliary_net_debit,
case when g.account_id is not null then coalesce(b.net_debit,0) end ledger_net_debit,
case when g.account_id is not null then coalesce(b.net_debit,0)-g.auxiliary_net_debit end difference,
case when g.account_id is null then 'unmapped' when coalesce(b.net_debit,0)=g.auxiliary_net_debit then 'matched' else 'difference' end reconciliation_status
from grouped g left join public.ledger_accounts a on a.organization_id=g.organization_id and a.id=g.account_id
left join public.ledger_account_balances b on b.organization_id=g.organization_id and b.account_id=g.account_id and b.currency_code=g.currency_code
where private.has_role(g.organization_id,array['owner','admin','accountant']);

create view public.ledger_close_findings with(security_invoker=true) as
select p.organization_id,p.id period_id,'draft_voucher'::text finding_kind,v.id source_id,v.business_date,'Comprobante pendiente de revisión'::text detail from public.ledger_periods p join public.ledger_vouchers v on v.organization_id=p.organization_id and v.business_date<p.month_start+interval '1 month' and v.status='draft' where p.status='open'
union all select p.organization_id,p.id,'pending_source',s.source_id,s.business_date,s.source_kind||' · '||s.label from public.ledger_periods p join public.ledger_pending_sources s on s.organization_id=p.organization_id and s.business_date<p.month_start+interval '1 month' where p.status='open'
union all select p.organization_id,p.id,'inventory',s.source_id,s.business_date,s.source_kind||' · '||s.lot_code from public.ledger_periods p join public.inventory_accounting_candidates s on s.organization_id=p.organization_id and s.business_date<p.month_start+interval '1 month' where p.status='open'
union all select p.organization_id,p.id,'commission',s.source_id,s.business_date,'Comisión pendiente' from public.ledger_periods p join public.commission_accounting_candidates s on s.organization_id=p.organization_id and s.business_date<p.month_start+interval '1 month' where p.status='open'
union all select p.organization_id,p.id,'fiscal',f.id,f.business_date,'Obligación fiscal pendiente' from public.ledger_periods p join public.fiscal_obligations f on f.organization_id=p.organization_id and f.business_date<p.month_start+interval '1 month' where p.status='open' and (f.status='draft' or f.status='approved' and not exists(select 1 from public.ledger_vouchers v where v.organization_id=f.organization_id and v.source_kind='fiscal_obligation' and v.source_id=f.id and v.status='posted'))
union all select p.organization_id,p.id,'unlinked_cash',s.source_id,s.business_date,'Pago o reintegro sin vínculo de tesorería' from public.ledger_periods p join public.unposted_financial_cash s on s.organization_id=p.organization_id and s.business_date<p.month_start+interval '1 month' where p.status='open'
union all select p.organization_id,p.id,'legacy_opening',s.id,s.cutoff_date,'Saldo histórico sin contabilizar' from public.ledger_periods p join public.legacy_position_balances s on s.organization_id=p.organization_id and s.cutoff_date<p.month_start+interval '1 month' where p.status='open' and s.accounting_status<>'posted'
union all select p.organization_id,p.id,'earlier_period',q.id,q.month_start,'Período anterior abierto' from public.ledger_periods p join public.ledger_periods q on q.organization_id=p.organization_id and q.month_start<p.month_start and q.status='open' where p.status='open'
union all select p.organization_id,p.id,'trial_difference',p.id,p.month_start,'Débitos y créditos no coinciden' from public.ledger_periods p join public.ledger_monthly_management_summary s on s.organization_id=p.organization_id and s.period_id=p.id where p.status='open' and s.trial_difference<>0;
revoke all on public.ledger_auxiliary_reconciliation,public.ledger_close_findings from public,anon,authenticated;
grant select on public.ledger_auxiliary_reconciliation,public.ledger_close_findings to authenticated;

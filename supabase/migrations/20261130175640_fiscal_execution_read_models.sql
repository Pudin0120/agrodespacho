create view public.fiscal_monthly_liabilities with(security_invoker=true) as
 select b.organization_id,date_trunc('month',b.business_date)::date as month_start,b.tax_kind,b.jurisdiction,b.authority_party_id,b.currency_code,
 count(*) filter(where b.status='draft') as draft_count,
 count(*) filter(where b.status='approved' and not b.posted) as unposted_count,
 coalesce(sum(b.amount) filter(where b.status='approved'),0) as recognized_amount,
 coalesce(sum(b.remitted) filter(where b.status='approved'),0) as remitted_amount,
 coalesce(sum(b.amount_due) filter(where b.status='approved'),0) as outstanding_amount
 from public.fiscal_obligation_balances b where b.status<>'rejected'
 group by b.organization_id,date_trunc('month',b.business_date)::date,b.tax_kind,b.jurisdiction,b.authority_party_id,b.currency_code;
create view public.fiscal_posting_queue with(security_invoker=true) as
 select f.organization_id,f.id as obligation_id,f.tax_kind,f.jurisdiction,f.business_date,f.amount,f.authority_party_id
 from public.fiscal_obligations f where f.status='approved' and not exists(select 1 from public.ledger_vouchers v where v.organization_id=f.organization_id and v.source_kind='fiscal_obligation' and v.source_id=f.id and v.status<>'rejected');
revoke all on public.fiscal_monthly_liabilities,public.fiscal_posting_queue from public,anon,authenticated;
grant select on public.fiscal_monthly_liabilities,public.fiscal_posting_queue to authenticated;

-- Posted-only cumulative balances, review totals and pending operational source queue.
create view public.ledger_voucher_totals with(security_invoker=true) as
 select v.organization_id,v.id as voucher_id,v.status,count(l.id) as line_count,coalesce(sum(l.debit),0) as debit,coalesce(sum(l.credit),0) as credit
 from public.ledger_vouchers v left join public.ledger_lines l on l.organization_id=v.organization_id and l.voucher_id=v.id group by v.id;
create view public.ledger_account_balances with(security_invoker=true) as
 select organization_id,account_id,code,account_name,account_class,normal_side,currency_code,sum(debit) as debit,sum(credit) as credit,sum(debit-credit) as net_debit
 from public.ledger_journal group by organization_id,account_id,code,account_name,account_class,normal_side,currency_code;
create view public.ledger_pending_sources with(security_invoker=true) as
 select q.organization_id,q.source_kind,q.source_id,q.business_date,q.currency_code,q.amount,q.label
 from (
 select e.organization_id,'treasury'::text as source_kind,e.id as source_id,e.business_date,e.currency_code,e.amount,'Tesorería: '||e.external_reference as label from public.treasury_events e
 union all select r.organization_id,'receivable',r.id,r.business_date,r.currency_code,r.gross_amount,'Cartera: '||r.id::text from public.customer_receivables r where r.status='approved' and r.gross_amount>0
 union all select s.organization_id,'producer',s.id,s.business_date,s.currency_code,s.net_amount,'Productor: '||s.id::text from public.producer_settlements s where s.status='approved' and s.net_amount>0
 union all select a.organization_id,'advance_application',a.id,(a.created_at at time zone o.timezone)::date,s.currency_code,a.amount,'Aplicación anticipo: '||a.id::text
 from public.advance_allocations a join public.producer_settlements s on s.organization_id=a.organization_id and s.id=a.settlement_id join public.organizations o on o.id=a.organization_id
 union all select c.organization_id,'transport',c.id,(c.approved_at at time zone o.timezone)::date,c.currency_code,c.final_amount,'Transporte: '||c.id::text
 from public.transport_contracts c join public.organizations o on o.id=c.organization_id where c.status='settled' and c.final_amount>0
 )q where private.has_role(q.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.ledger_vouchers v where v.organization_id=q.organization_id and v.source_kind=q.source_kind and v.source_id=q.source_id and v.status<>'rejected');
revoke all on public.ledger_voucher_totals,public.ledger_account_balances,public.ledger_pending_sources from public,anon,authenticated;
grant select on public.ledger_voucher_totals,public.ledger_account_balances,public.ledger_pending_sources to authenticated;

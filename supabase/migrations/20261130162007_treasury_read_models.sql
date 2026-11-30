create view public.receivable_candidates with(security_invoker=true) as
 select di.organization_id,di.id as dispatch_item_id,so.id as sale_id,so.customer_id,so.reference,so.currency_code,so.business_date,
 dr.recorded_at,dr.accepted_qty as quantity,p.name as product_name,ps.name as presentation_name,
 coalesce(sl.unit_price,v.unit_price) as unit_price,round(dr.accepted_qty*coalesce(sl.unit_price,v.unit_price),2) as gross_amount
 from public.dispatch_items di join public.dispatches d on d.organization_id=di.organization_id and d.id=di.dispatch_id
 join public.delivery_results dr on dr.organization_id=di.organization_id and dr.item_id=di.id
 join public.sale_lines sl on sl.organization_id=di.organization_id and sl.id=di.sale_line_id
 join public.sale_orders so on so.organization_id=sl.organization_id and so.id=sl.sale_id
 join public.products p on p.organization_id=di.organization_id and p.id=di.product_id
 join public.presentations ps on ps.organization_id=di.organization_id and ps.id=di.presentation_id
 left join public.commercial_valuations v on v.organization_id=sl.organization_id and v.sale_line_id=sl.id and v.status='approved'
 where d.status in ('delivered','delivered_with_exceptions') and dr.accepted_qty>0 and so.status<>'cancelled' and coalesce(sl.unit_price,v.unit_price) is not null
 and private.has_role(di.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.customer_receivables r where r.organization_id=di.organization_id and r.dispatch_item_id=di.id and r.status<>'rejected');
create view public.unposted_financial_cash with(security_invoker=true) as
 select p.organization_id,p.id as source_id,'producer'::text as source_kind,p.amount,'out'::text as direction,p.method,p.external_reference,p.business_date,s.supplier_id as beneficiary_id,s.currency_code
 from public.producer_payments p join public.producer_settlements s on s.organization_id=p.organization_id and s.id=p.settlement_id
 where not exists(select 1 from public.treasury_events e where e.organization_id=p.organization_id and e.producer_payment_id=p.id)
 union all
 select p.organization_id,p.id,'transport'::text,p.amount,case when p.kind='refund' then 'in' else 'out' end,p.method,p.external_reference,p.business_date,c.beneficiary_id,c.currency_code
 from public.transport_cash_entries p join public.transport_contracts c on c.organization_id=p.organization_id and c.id=p.contract_id
 where not exists(select 1 from public.treasury_events e where e.organization_id=p.organization_id and e.transport_cash_id=p.id);
create view public.cash_journal with(security_invoker=true) as
 select m.organization_id,m.id as movement_id,m.account_id,a.name as account_name,a.account_kind,e.id as event_id,e.kind,e.business_date,e.external_reference,e.currency_code,m.direction,m.amount,
 exists(select 1 from public.bank_matches b where b.organization_id=m.organization_id and b.movement_id=m.id) as reconciled
 from public.cash_movements m join public.treasury_events e on e.organization_id=m.organization_id and e.id=m.event_id
 join public.cash_accounts a on a.organization_id=m.organization_id and a.id=m.account_id;
create view public.bank_reconciliation_queue with(security_invoker=true) as
 select l.organization_id,l.id as statement_id,l.account_id,l.external_id,l.business_date,l.signed_amount,l.description,
 exists(select 1 from public.bank_matches b where b.organization_id=l.organization_id and b.statement_id=l.id) as reconciled
 from public.bank_statement_lines l;
revoke all on public.receivable_candidates,public.unposted_financial_cash,public.cash_journal,public.bank_reconciliation_queue from public,anon,authenticated;
grant select on public.receivable_candidates,public.unposted_financial_cash,public.cash_journal,public.bank_reconciliation_queue to authenticated;

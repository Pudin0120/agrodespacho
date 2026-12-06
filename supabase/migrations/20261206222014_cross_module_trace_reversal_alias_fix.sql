CREATE OR REPLACE FUNCTION public.dispatch_trace(org uuid, dispatch_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d public.dispatches%rowtype; answer jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into strict d from public.dispatches where organization_id=org and id=dispatch_key;
 with items as (
 select i.id,i.lot_id,l.lot_code,pl.purchase_id,coalesce(po.modality,case when root.opening_batch_id is not null then 'opening' end) modality,sl.sale_id,i.product_id,p.name product_name,i.presentation_id,ps.name presentation_name,ps.unit,i.quantity,i.weight_kg,i.stop_id,
 s.destination,s.sequence_no,s.customer_id,po.supplier_id,r.accepted_qty,r.rejected_qty,r.missing_qty,r.recorded_at,
 f.returned_qty,f.loss_qty,f.unresolved_qty,f.provisional_contribution, root.id root_lot_id,root.lot_code root_lot_code,root.opening_batch_id,case when l.id<>root.id then 'derived' when root.opening_batch_id is not null then 'opening' else 'purchase' end lot_origin, f.dispatch_item_id is not null profitability_available
 from public.dispatch_items i
 join public.stock_lots l on l.organization_id=i.organization_id and l.id=i.lot_id
 join public.stock_lots root on root.organization_id=l.organization_id and root.id=coalesce(l.capital_root_id,l.id)
 left join public.purchase_lines pl on pl.organization_id=root.organization_id and pl.id=root.purchase_line_id
 left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id
 join public.sale_lines sl on sl.organization_id=i.organization_id and sl.id=i.sale_line_id
 join public.dispatch_stops s on s.organization_id=i.organization_id and s.id=i.stop_id
 join public.products p on p.organization_id=i.organization_id and p.id=i.product_id
 join public.presentations ps on ps.organization_id=i.organization_id and ps.id=i.presentation_id
 left join public.delivery_results r on r.organization_id=i.organization_id and r.item_id=i.id
 left join public.dispatch_item_profitability f on f.organization_id=i.organization_id and f.dispatch_item_id=i.id
 where i.organization_id=org and i.dispatch_id=dispatch_key
 ), settlements as (
 select distinct x.settlement_id from public.producer_settlement_lines x
 join items i on (x.dispatch_item_id=i.id or (x.dispatch_item_id is null and x.lot_id in (i.lot_id,i.root_lot_id)))
 where x.organization_id=org and not x.released
 ), receivables as (
 select r.id,r.dispatch_item_id,r.status,r.business_date,r.due_date,r.currency_code,r.gross_amount,b.paid,b.amount_due
 from public.customer_receivables r join items i on i.id=r.dispatch_item_id
 left join public.customer_balances b on b.organization_id=r.organization_id and b.receivable_id=r.id
 where r.organization_id=org
 ), contracts as (
 select c.id,c.kind,c.stop_id,c.status,c.currency_code,b.estimated_amount,b.final_amount,b.net_paid,b.amount_due,b.amount_recoverable
 from public.transport_contracts c join public.transport_balances b on b.organization_id=c.organization_id and b.contract_id=c.id
 where c.organization_id=org and c.dispatch_id=dispatch_key
 ), producer as (
 select s.id,s.purchase_id,s.modality,s.status,s.business_date,s.currency_code,b.net_amount,b.paid,b.amount_due
 from public.producer_settlements s join settlements x on x.settlement_id=s.id
 join public.producer_balances b on b.organization_id=s.organization_id and b.settlement_id=s.id where s.organization_id=org
 ), docs as (
 select x.id,x.document_kind,x.source_kind,x.source_id,x.status,x.internal_reference,x.document_date,x.base_amount,x.currency_code
 from public.business_documents x where x.organization_id=org and (
 (x.source_kind='receivable' and x.source_id in(select id from receivables)) or
 (x.source_kind in ('producer','commission') and x.source_id in(select id from producer)) or
 (x.source_kind='transport' and x.source_id in(select id from contracts)))
 ), all_docs as (
 select * from docs union all
 select x.id,x.document_kind,x.source_kind,x.source_id,x.status,x.internal_reference,x.document_date,x.base_amount,x.currency_code from public.business_documents x where x.organization_id=org and x.original_id in(select id from docs)
 ), direct_vouchers as (
 select v.id,v.source_kind,v.source_id,v.business_date,v.status,v.voucher_no
 from public.ledger_vouchers v where v.organization_id=org and (
 (v.source_kind='receivable' and v.source_id in(select id from receivables)) or
 (v.source_kind in ('producer','commission_income') and v.source_id in(select id from producer)) or
 (v.source_kind='transport' and v.source_id in(select id from contracts)) or
 v.id in(select z.voucher_id from public.inventory_ledger_sources z where z.organization_id=org and (z.dispatch_item_id in(select id from items) or (z.source_kind='inventory_capital' and z.lot_id in(select lot_id from items union select root_lot_id from items))))
 or v.id in(select p.voucher_id from public.sales_tax_posting_status p where p.organization_id=org and p.document_id in(select id from all_docs)) )
 ), vouchers as (
 select * from direct_vouchers
 union all
 select v.id,v.source_kind,v.source_id,v.business_date,v.status,v.voucher_no from public.ledger_vouchers v
 where v.organization_id=org and v.reverse_of in(select id from direct_vouchers) and not exists(select 1 from direct_vouchers dv where dv.id=v.id)
 )
 select jsonb_build_object('dispatch',jsonb_build_object('id',d.id,'status',d.status,'reference',d.reference,'scheduled_date',d.scheduled_date,'departed_at',d.departed_at,'completed_at',d.completed_at,'branch_id',d.branch_id,'vehicle_plate',d.vehicle_plate_snapshot),
 'items',(select coalesce(jsonb_agg(to_jsonb(i) order by sequence_no,id),'[]') from items i),
 'receivables',(select coalesce(jsonb_agg(to_jsonb(r) order by id),'[]') from receivables r),
 'producer_settlements',(select coalesce(jsonb_agg(to_jsonb(p) order by id),'[]') from producer p),
 'transport_contracts',(select coalesce(jsonb_agg(to_jsonb(c) order by id),'[]') from contracts c),
 'documents',(select coalesce(jsonb_agg(to_jsonb(x) order by id),'[]') from all_docs x),
 'vouchers',(select coalesce(jsonb_agg(to_jsonb(v) order by id),'[]') from vouchers v),
 'financial_scope','Producer settlements and transport contracts are whole source obligations, not allocated dispatch-item totals.',
 'item_count',(select count(*) from public.dispatch_items where organization_id=org and dispatch_id=dispatch_key),
 'trace_item_count',(select count(*) from items),
 'evidence_count',case when private.has_role(org,array['owner','admin']) then (select count(*) from public.evidence_files where organization_id=org and dispatch_id=dispatch_key and status='approved') else null end)
 into answer;
 return answer;
end $function$
;

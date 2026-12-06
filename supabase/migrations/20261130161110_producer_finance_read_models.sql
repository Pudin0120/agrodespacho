-- Financial read models: security invoker preserves the source-table RLS.
create view public.producer_eligible_sources with(security_invoker=true) as
 select po.organization_id,po.id as purchase_id,po.supplier_id,po.modality,po.currency_code,
 'receipt'::text as source_kind,l.id as source_id,l.id as lot_id,l.lot_code,
 pr.name as product_name,ps.name as presentation_name,ps.unit,l.received_qty as quantity,
 coalesce(pl.unit_price,v.unit_price) as unit_price,
 round(l.received_qty*coalesce(pl.unit_price,v.unit_price),2) as gross_amount,
 0::numeric as commission_amount,l.received_at as source_at
 from public.purchase_orders po
 join public.purchase_lines pl on pl.organization_id=po.organization_id and pl.purchase_id=po.id
 join public.stock_lots l on l.organization_id=pl.organization_id and l.purchase_line_id=pl.id
 join public.products pr on pr.organization_id=l.organization_id and pr.id=l.product_id
 join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id
 left join public.commercial_valuations v on v.organization_id=pl.organization_id and v.purchase_line_id=pl.id and v.status='approved'
 where po.modality='direct' and po.status<>'cancelled' and coalesce(pl.unit_price,v.unit_price) is not null
 and private.has_role(po.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.producer_settlement_lines x where x.organization_id=l.organization_id and x.lot_id=l.id and x.source_kind='receipt' and not x.released)
 union all
 select po.organization_id,po.id,po.supplier_id,po.modality,po.currency_code,
 'accepted_delivery'::text,di.id,l.id,l.lot_code,pr.name,ps.name,ps.unit,dr.accepted_qty,
 coalesce(sl.unit_price,v.unit_price),
 round(dr.accepted_qty*coalesce(sl.unit_price,v.unit_price),2),
 case when t.commission_kind='percent' then round(round(dr.accepted_qty*coalesce(sl.unit_price,v.unit_price),2)*t.commission_rate/100,2)
 when t.commission_kind='per_unit' then round(dr.accepted_qty*t.commission_rate,2) else 0 end,
 dr.recorded_at
 from public.purchase_orders po
 join public.purchase_lines pl on pl.organization_id=po.organization_id and pl.purchase_id=po.id
 join public.stock_lots l on l.organization_id=pl.organization_id and l.purchase_line_id=pl.id
 join public.dispatch_items di on di.organization_id=l.organization_id and di.lot_id=l.id
 join public.dispatches d on d.organization_id=di.organization_id and d.id=di.dispatch_id
 join public.delivery_results dr on dr.organization_id=di.organization_id and dr.item_id=di.id
 join public.sale_lines sl on sl.organization_id=di.organization_id and sl.id=di.sale_line_id
 join public.sale_orders so on so.organization_id=sl.organization_id and so.id=sl.sale_id
 join public.products pr on pr.organization_id=l.organization_id and pr.id=l.product_id
 join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id
 join public.producer_terms t on t.organization_id=po.organization_id and t.purchase_id=po.id and t.status='approved'
 left join public.commercial_valuations v on v.organization_id=sl.organization_id and v.sale_line_id=sl.id and v.status='approved'
 where po.modality in ('consignment','commission') and po.status<>'cancelled' and d.status in ('delivered','delivered_with_exceptions')
 and dr.accepted_qty>0 and so.currency_code=po.currency_code and coalesce(sl.unit_price,v.unit_price) is not null
 and (t.commission_kind<>'per_unit' or t.commission_unit=ps.unit)
 and private.has_role(po.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.producer_settlement_lines x where x.organization_id=di.organization_id and x.dispatch_item_id=di.id and not x.released);
create view public.open_valuation_candidates with(security_invoker=true) as
 select o.organization_id,l.id as line_id,'purchase'::text as line_type,o.id as order_id,o.reference,o.business_date,o.currency_code,p.name as product_name,ps.name as presentation_name,l.ordered_qty
 from public.purchase_orders o join public.purchase_lines l on l.organization_id=o.organization_id and l.purchase_id=o.id
 join public.products p on p.organization_id=l.organization_id and p.id=l.product_id
 join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id
 where o.pricing='open' and o.modality='direct' and o.status<>'cancelled' and private.has_role(o.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.commercial_valuations v where v.organization_id=l.organization_id and v.purchase_line_id=l.id and v.status<>'rejected')
 union all
 select o.organization_id,l.id,'sale'::text,o.id,o.reference,o.business_date,o.currency_code,p.name,ps.name,l.ordered_qty
 from public.sale_orders o join public.sale_lines l on l.organization_id=o.organization_id and l.sale_id=o.id
 join public.products p on p.organization_id=l.organization_id and p.id=l.product_id
 join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id
 where o.pricing='open' and o.status<>'cancelled' and private.has_role(o.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.commercial_valuations v where v.organization_id=l.organization_id and v.sale_line_id=l.id and v.status<>'rejected');
create view public.producer_terms_candidates with(security_invoker=true) as
 select o.organization_id,o.id as purchase_id,o.supplier_id,o.modality,o.business_date,o.reference,o.currency_code
 from public.purchase_orders o where o.modality in ('consignment','commission') and o.status<>'cancelled'
 and private.has_role(o.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.producer_terms t where t.organization_id=o.organization_id and t.purchase_id=o.id and t.status<>'rejected');
revoke all on public.producer_eligible_sources,public.open_valuation_candidates,public.producer_terms_candidates from public,anon,authenticated;
grant select on public.producer_eligible_sources,public.open_valuation_candidates,public.producer_terms_candidates to authenticated;

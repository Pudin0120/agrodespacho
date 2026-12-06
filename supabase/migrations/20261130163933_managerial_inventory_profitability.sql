-- Managerial valuation, not a statutory inventory journal.
create view public.lot_valuation with(security_invoker=true) as
 select l.organization_id,l.id as lot_id,l.lot_code,l.branch_id,l.product_id,l.presentation_id,po.supplier_id,po.modality,po.currency_code,
 l.received_qty,l.on_hand_qty,l.reserved_qty,l.received_kg,l.on_hand_kg,
 case when po.modality<>'direct' then 'third_party' when b.base_cost is null then 'pending' else 'valued' end as valuation_status,
 b.base_cost,coalesce(a.additions,0) as additions,
 case when po.modality='direct' and b.base_cost is not null then b.base_cost+coalesce(a.additions,0) end as total_cost,
 case when po.modality='direct' and b.base_cost is not null then (b.base_cost+coalesce(a.additions,0))/l.received_qty end as unit_cost,
 case when po.modality='direct' and b.base_cost is not null then round((b.base_cost+coalesce(a.additions,0))*l.on_hand_qty/l.received_qty,2) end as stock_value
 from public.stock_lots l join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id
 join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id
 left join lateral(select x.gross_amount as base_cost from public.producer_settlement_lines x join public.producer_settlements s on s.organization_id=x.organization_id and s.id=x.settlement_id where x.organization_id=l.organization_id and x.lot_id=l.id and x.source_kind='receipt' and not x.released and s.status='approved') b on true
 left join lateral(select sum(amount) as additions from public.lot_cost_additions a where a.organization_id=l.organization_id and a.lot_id=l.id and a.status='approved') a on true
 where private.has_role(l.organization_id,array['owner','admin','accountant']);
create view public.delivery_difference_balances with(security_invoker=true) as
 select i.organization_id,i.id as dispatch_item_id,i.dispatch_id,i.lot_id,i.quantity as shipped_qty,i.weight_kg as shipped_kg,d.accepted_qty,d.rejected_qty,d.missing_qty,
 coalesce(c.returned,0) as returned_qty,coalesce(c.losses,0) as loss_qty,
 d.rejected_qty+d.missing_qty-coalesce(c.returned,0)-coalesce(c.losses,0) as unresolved_qty
 from public.dispatch_items i join public.delivery_results d on d.organization_id=i.organization_id and d.item_id=i.id
 left join lateral(select sum(quantity) filter(where kind='delivery_return') returned,sum(quantity) filter(where kind='delivery_loss') losses from public.stock_corrections c where c.organization_id=i.organization_id and c.dispatch_item_id=i.id and c.status='approved') c on true
 where private.has_role(i.organization_id,array['owner','admin','accountant','logistics']);
-- Allocate each approved contract separately, in cents, by cumulative rounded weight.
-- Telescoping differences preserve the exact amount even for a multi-stop dispatch.
create view public.dispatch_cost_allocations with(security_invoker=true) as
 with weighted as (
 select c.organization_id,c.id as contract_id,i.id as dispatch_item_id,i.dispatch_id,c.final_amount,c.currency_code,
 sum(i.weight_kg) over(partition by c.organization_id,c.id) as total_weight,
 sum(i.weight_kg) over(partition by c.organization_id,c.id order by i.id rows unbounded preceding) as cumulative_weight,i.weight_kg
 from public.transport_contracts c join public.dispatch_items i on i.organization_id=c.organization_id and i.dispatch_id=c.dispatch_id and (c.stop_id is null or i.stop_id=c.stop_id)
 where c.status='settled' and private.has_role(c.organization_id,array['owner','admin','accountant'])
 )
 select organization_id,contract_id,dispatch_item_id,dispatch_id,currency_code,
 round(final_amount*cumulative_weight/total_weight,2)-round(final_amount*(cumulative_weight-weight_kg)/total_weight,2) as allocated_amount from weighted;
create view public.dispatch_item_profitability with(security_invoker=true) as
 select i.organization_id,i.id as dispatch_item_id,i.dispatch_id,i.lot_id,i.product_id,i.presentation_id,so.customer_id,v.supplier_id,v.modality,so.currency_code,
 dr.accepted_qty,dr.rejected_qty,dr.missing_qty,diff.returned_qty,diff.loss_qty,diff.unresolved_qty,
 coalesce(sl.unit_price,price.unit_price) as sale_unit_price,
 round(dr.accepted_qty*coalesce(sl.unit_price,price.unit_price),2) as accepted_sales_value,
 case when v.modality='direct' then round(v.total_cost*dr.accepted_qty/v.received_qty,2) end as accepted_goods_cost,
 case when v.modality='direct' then round(v.total_cost*diff.loss_qty/v.received_qty,2) end as delivery_loss_cost,
 case when v.modality='direct' then round(v.total_cost*diff.unresolved_qty/v.received_qty,2) end as unresolved_goods_cost,
 commission.commission_amount,coalesce(logistics.allocated_amount,0) as approved_logistics_cost,
 case when v.modality='direct' and v.total_cost is not null and coalesce(sl.unit_price,price.unit_price) is not null then
 round(dr.accepted_qty*coalesce(sl.unit_price,price.unit_price),2)-round(v.total_cost*dr.accepted_qty/v.received_qty,2)-round(v.total_cost*diff.loss_qty/v.received_qty,2)-coalesce(logistics.allocated_amount,0)
 when v.modality<>'direct' and commission.commission_amount is not null then commission.commission_amount-coalesce(logistics.allocated_amount,0) end as provisional_contribution,
 (diff.unresolved_qty=0) as differences_resolved,
 exists(select 1 from public.transport_contracts c where c.organization_id=i.organization_id and c.dispatch_id=i.dispatch_id and c.status='settled' and c.kind='freight') as freight_settled,
 not exists(select 1 from public.transport_contracts c where c.organization_id=i.organization_id and c.dispatch_id=i.dispatch_id and c.status not in ('settled','cancelled')) as registered_contracts_settled
 from public.dispatch_items i join public.delivery_results dr on dr.organization_id=i.organization_id and dr.item_id=i.id
 join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id
 join public.sale_lines sl on sl.organization_id=i.organization_id and sl.id=i.sale_line_id
 join public.sale_orders so on so.organization_id=sl.organization_id and so.id=sl.sale_id
 join public.lot_valuation v on v.organization_id=i.organization_id and v.lot_id=i.lot_id
 join public.delivery_difference_balances diff on diff.organization_id=i.organization_id and diff.dispatch_item_id=i.id
 left join public.commercial_valuations price on price.organization_id=sl.organization_id and price.sale_line_id=sl.id and price.status='approved'
 left join lateral(select sum(a.allocated_amount) as allocated_amount from public.dispatch_cost_allocations a where a.organization_id=i.organization_id and a.dispatch_item_id=i.id) logistics on true
 left join lateral(select x.commission_amount from public.producer_settlement_lines x join public.producer_settlements s on s.organization_id=x.organization_id and s.id=x.settlement_id where x.organization_id=i.organization_id and x.dispatch_item_id=i.id and not x.released and s.status='approved') commission on true
 where d.status in ('delivered','delivered_with_exceptions') and v.currency_code=so.currency_code and private.has_role(i.organization_id,array['owner','admin','accountant']);
revoke all on public.lot_valuation,public.delivery_difference_balances,public.dispatch_cost_allocations,public.dispatch_item_profitability from public,anon,authenticated;
grant select on public.lot_valuation,public.delivery_difference_balances,public.dispatch_cost_allocations,public.dispatch_item_profitability to authenticated;

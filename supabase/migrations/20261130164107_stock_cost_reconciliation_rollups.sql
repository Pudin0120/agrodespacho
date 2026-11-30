create view public.lot_cost_reconciliation with(security_invoker=true) as
 with quantities as (
 select v.*,
 coalesce((select sum(c.quantity) from public.stock_corrections c where c.organization_id=v.organization_id and c.lot_id=v.lot_id and c.kind='warehouse_loss' and c.status='approved'),0) as warehouse_loss_qty,
 coalesce((select sum(i.quantity) from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id where i.organization_id=v.organization_id and i.lot_id=v.lot_id and d.status='in_transit'),0) as transit_qty,
 coalesce((select sum(b.accepted_qty) from public.delivery_difference_balances b join public.dispatches d on d.organization_id=b.organization_id and d.id=b.dispatch_id where b.organization_id=v.organization_id and b.lot_id=v.lot_id and d.status in ('delivered','delivered_with_exceptions')),0) as accepted_qty,
 coalesce((select sum(b.loss_qty) from public.delivery_difference_balances b join public.dispatches d on d.organization_id=b.organization_id and d.id=b.dispatch_id where b.organization_id=v.organization_id and b.lot_id=v.lot_id and d.status in ('delivered','delivered_with_exceptions')),0) as delivery_loss_qty,
 coalesce((select sum(b.unresolved_qty) from public.delivery_difference_balances b join public.dispatches d on d.organization_id=b.organization_id and d.id=b.dispatch_id where b.organization_id=v.organization_id and b.lot_id=v.lot_id and d.status in ('delivered','delivered_with_exceptions')),0) as unresolved_qty
 from public.lot_valuation v
 )
 select q.*,received_qty-on_hand_qty-warehouse_loss_qty-transit_qty-accepted_qty-delivery_loss_qty-unresolved_qty as quantity_difference,
 round(total_cost*warehouse_loss_qty/received_qty,2) as warehouse_loss_cost,
 round(total_cost*transit_qty/received_qty,2) as transit_cost,
 round(total_cost*accepted_qty/received_qty,2) as accepted_cost,
 round(total_cost*delivery_loss_qty/received_qty,2) as delivery_loss_cost,
 round(total_cost*unresolved_qty/received_qty,2) as unresolved_cost
 from quantities q;
create view public.profitability_by_dimension with(security_invoker=true) as
 select p.organization_id,k.dimension,k.dimension_id,p.currency_code,count(*) as item_count,
 count(*) filter(where p.provisional_contribution is null) as unvalued_items,
 count(*) filter(where not p.differences_resolved or not p.freight_settled or not p.registered_contracts_settled) as incomplete_items,
 sum(p.accepted_sales_value) as accepted_sales_value,
 sum(p.accepted_goods_cost) as owned_goods_cost,
 sum(p.delivery_loss_cost) as delivery_loss_cost,
 sum(p.commission_amount) as commissions,
 sum(p.approved_logistics_cost) as approved_logistics_cost,
 sum(p.provisional_contribution) as known_contribution
 from public.dispatch_item_profitability p
 cross join lateral(values('dispatch',p.dispatch_id),('product',p.product_id),('customer',p.customer_id),('supplier',p.supplier_id)) k(dimension,dimension_id)
 group by p.organization_id,k.dimension,k.dimension_id,p.currency_code;
revoke all on public.lot_cost_reconciliation,public.profitability_by_dimension from public,anon,authenticated;
grant select on public.lot_cost_reconciliation,public.profitability_by_dimension to authenticated;

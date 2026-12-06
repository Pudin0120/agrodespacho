-- Management reporting, separate from posted financial statements.
create view public.bi_delivery_facts with(security_invoker=true) as
select f.organization_id,f.dispatch_item_id,f.dispatch_id,f.product_id,f.presentation_id,f.supplier_id,f.customer_id,
 d.vehicle_id,d.branch_id,s.destination,p.unit,(d.completed_at at time zone o.timezone)::date as completion_date,
 f.modality,f.currency_code,i.quantity as shipped_qty,i.weight_kg as shipped_kg,f.accepted_qty,f.rejected_qty,f.missing_qty,
 f.returned_qty,f.loss_qty,f.unresolved_qty,f.accepted_sales_value,f.accepted_goods_cost,f.delivery_loss_cost,f.commission_amount,
 f.approved_logistics_cost,f.provisional_contribution,
 (f.provisional_contribution is not null and f.differences_resolved and f.freight_settled and f.registered_contracts_settled
 and not exists(select 1 from public.dispatch_stops ds where ds.organization_id=d.organization_id and ds.dispatch_id=d.id and ds.unloading_rate is not null and not exists(select 1 from public.transport_contracts c where c.organization_id=ds.organization_id and c.stop_id=ds.id and c.kind='unloading' and c.status='settled'))) as reviewed_inputs_complete
from public.dispatch_item_profitability f join public.dispatches d on d.organization_id=f.organization_id and d.id=f.dispatch_id
join public.organizations o on o.id=f.organization_id
join public.dispatch_items i on i.organization_id=f.organization_id and i.id=f.dispatch_item_id
join public.dispatch_stops s on s.organization_id=i.organization_id and s.id=i.stop_id
join public.presentations p on p.organization_id=i.organization_id and p.id=i.presentation_id
where private.has_role(f.organization_id,array['owner','admin','accountant']);
create view public.bi_price_history with(security_invoker=true) as
with latest as (
 select distinct on(organization_id,product_id,presentation_id,market,price_date,price_type,currency_code)
 organization_id,product_id,presentation_id,market,price_date,price_type,currency_code,amount,source,id,created_at
 from public.daily_prices where private.has_role(organization_id,array['owner','admin','accountant'])
 order by organization_id,product_id,presentation_id,market,price_date,price_type,currency_code,created_at desc,id desc
)
select l.organization_id,l.product_id,l.presentation_id,l.market,l.price_date,l.currency_code,
 max(l.amount) filter(where l.price_type='purchase') purchase_price,
 max(l.amount) filter(where l.price_type='sale') sale_price,
 max(l.amount) filter(where l.price_type='reference') reference_price,
 max(l.source) filter(where l.price_type='reference') reference_source,
 max(l.amount) filter(where l.price_type='sale')-max(l.amount) filter(where l.price_type='purchase') price_spread,
 round(100*(max(l.amount) filter(where l.price_type='sale')-max(l.amount) filter(where l.price_type='purchase'))/nullif(max(l.amount) filter(where l.price_type='purchase'),0),2) markup_percent
from latest l group by l.organization_id,l.product_id,l.presentation_id,l.market,l.price_date,l.currency_code;
create view public.bi_receivable_aging with(security_invoker=true) as
select b.organization_id,b.receivable_id,b.customer_id,b.currency_code,b.due_date,b.amount_due,
 greatest((now() at time zone o.timezone)::date-b.due_date,0) as overdue_days,
 case when b.due_date>=(now() at time zone o.timezone)::date then 'current'
 when (now() at time zone o.timezone)::date-b.due_date<=30 then '1_30'
 when (now() at time zone o.timezone)::date-b.due_date<=60 then '31_60'
 when (now() at time zone o.timezone)::date-b.due_date<=90 then '61_90' else '91_plus' end as aging_bucket
from public.customer_balances b join public.organizations o on o.id=b.organization_id
where b.status='approved' and b.amount_due>0 and private.has_role(b.organization_id,array['owner','admin','accountant']);
create view public.bi_stock_position with(security_invoker=true) as
select v.organization_id,v.lot_id,v.lot_code,v.branch_id,v.product_id,v.presentation_id,p.unit,v.modality,v.currency_code,
 v.on_hand_qty,v.reserved_qty,v.on_hand_kg,v.stock_value,v.valuation_status,
 greatest((now() at time zone o.timezone)::date-(l.received_at at time zone o.timezone)::date,0) age_days,
 v.on_hand_qty-v.reserved_qty available_qty
from public.lot_valuation v join public.stock_lots l on l.organization_id=v.organization_id and l.id=v.lot_id
join public.organizations o on o.id=v.organization_id join public.presentations p on p.organization_id=v.organization_id and p.id=v.presentation_id
where v.on_hand_qty>0 and private.has_role(v.organization_id,array['owner','admin','accountant']);
create view public.bi_due_cash with(security_invoker=true) as
select organization_id,currency_code,due_date,'customer'::text source_kind,'in'::text direction,amount_due
from public.bi_receivable_aging
union all
select organization_id,currency_code,due_date,'fiscal','out',amount_due
from public.fiscal_obligation_balances where status='approved' and amount_due>0 and private.has_role(organization_id,array['owner','admin','accountant']);
revoke all on public.bi_delivery_facts,public.bi_price_history,public.bi_receivable_aging,public.bi_stock_position,public.bi_due_cash from public,anon,authenticated;
grant select on public.bi_delivery_facts,public.bi_price_history,public.bi_receivable_aging,public.bi_stock_position,public.bi_due_cash to authenticated;
create function public.bi_report(org uuid,from_day date,to_day date,dimension text default 'product',horizon integer default 30) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare today date; curr char(3); answer jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select (now() at time zone timezone)::date,currency_code into strict today,curr from public.organizations where id=org;
 if from_day is null or to_day is null or from_day>to_day or to_day-from_day>365 or to_day>today or horizon is null or horizon not in (7,30,60,90) or dimension is null or dimension not in ('product','supplier','customer','dispatch','vehicle','destination','branch') then raise exception 'invalid analytics range' using errcode='22023';end if;
 with facts as (
 select f.* from public.bi_delivery_facts f where f.organization_id=org and f.completion_date between from_day and to_day and f.currency_code=curr
 ), grouped as (
 select case dimension when 'product' then product_id::text when 'supplier' then supplier_id::text when 'customer' then customer_id::text when 'dispatch' then dispatch_id::text when 'vehicle' then vehicle_id::text when 'branch' then branch_id::text else destination end as dimension_key,
 count(*) item_count,count(*) filter(where not reviewed_inputs_complete) incomplete_items,
 count(*) filter(where provisional_contribution is null) unvalued_items,
 sum(accepted_sales_value) filter(where modality='direct') direct_sales,
 sum(accepted_sales_value) filter(where modality<>'direct') third_party_sales,
 sum(commission_amount) commissions,sum(approved_logistics_cost) approved_logistics_cost,
 sum(provisional_contribution) known_contribution,
 sum(provisional_contribution) filter(where reviewed_inputs_complete) complete_inputs_contribution,
 sum(shipped_kg) shipped_kg,round(sum(approved_logistics_cost)/nullif(sum(shipped_kg),0),2) known_logistics_per_shipped_kg
 from facts group by 1
 ), named as (
 select g.*,case dimension when 'product' then (select p.name from public.products p where p.organization_id=org and p.id::text=g.dimension_key)
 when 'supplier' then (select p.display_name from public.parties p where p.organization_id=org and p.id::text=g.dimension_key)
 when 'customer' then (select p.display_name from public.parties p where p.organization_id=org and p.id::text=g.dimension_key)
 when 'vehicle' then (select v.plate from public.vehicles v where v.organization_id=org and v.id::text=g.dimension_key)
 when 'branch' then (select b.name from public.branches b where b.organization_id=org and b.id::text=g.dimension_key)
 when 'dispatch' then (select coalesce(d.reference,left(d.id::text,8)) from public.dispatches d where d.organization_id=org and d.id::text=g.dimension_key)
 else g.dimension_key end as label from grouped g
 ), ranked as (select * from named order by known_contribution asc nulls last,dimension_key limit 100),
 daily as (
 select completion_date,count(*) item_count,count(*) filter(where not reviewed_inputs_complete) incomplete_items,
 sum(accepted_sales_value) filter(where modality='direct') direct_sales,sum(commission_amount) commissions,sum(provisional_contribution) known_contribution
 from facts group by completion_date
 ), aging as (
 select aging_bucket,count(*) items,sum(amount_due) amount from public.bi_receivable_aging where organization_id=org and currency_code=curr group by aging_bucket
 ), stock as (
 select product_id,presentation_id,unit,modality,count(*) lots,sum(on_hand_qty) quantity,sum(available_qty) available_qty,
 sum(on_hand_kg) kg,max(age_days) oldest_days,sum(stock_value) known_stock_value,count(*) filter(where modality='direct' and stock_value is null) unvalued_lots
 from public.bi_stock_position where organization_id=org and currency_code=curr group by product_id,presentation_id,unit,modality
 ), cash_schedule as (
 select greatest(due_date,today) day_value,sum(amount_due) filter(where direction='in') incoming,sum(amount_due) filter(where direction='out') outgoing
 from public.bi_due_cash where organization_id=org and currency_code=curr and due_date<=today+horizon group by greatest(due_date,today)
 ), delivery_units as (
 select unit,count(*) items,sum(shipped_qty) shipped,sum(accepted_qty) accepted,sum(rejected_qty) rejected,sum(missing_qty) missing,
 sum(returned_qty) returned,sum(loss_qty) loss,sum(unresolved_qty) unresolved,
 round(100*sum(accepted_qty)/nullif(sum(shipped_qty),0),2) acceptance_percent,
 case when unit='bag' then round(sum(approved_logistics_cost)/nullif(sum(shipped_qty),0),2) end known_cost_per_bag
 from facts group by unit
 )
 select jsonb_build_object('currency',curr,'today',today,'from',from_day,'to',to_day,'dimension',dimension,'horizon',horizon,
 'overview',(select jsonb_build_object('items',count(*),'dispatches',count(distinct dispatch_id),'incomplete_items',count(*) filter(where not reviewed_inputs_complete),'unvalued_items',count(*) filter(where provisional_contribution is null),'direct_sales',sum(accepted_sales_value) filter(where modality='direct'),'third_party_sales',sum(accepted_sales_value) filter(where modality<>'direct'),'commissions',sum(commission_amount),'approved_logistics_cost',sum(approved_logistics_cost),'known_contribution',sum(provisional_contribution),'complete_inputs_contribution',sum(provisional_contribution) filter(where reviewed_inputs_complete),'shipped_kg',sum(shipped_kg)) from facts),
 'group_count',(select count(*) from grouped),'groups',(select coalesce(jsonb_agg(to_jsonb(r) order by known_contribution asc nulls last,dimension_key),'[]') from ranked r),
 'daily',(select coalesce(jsonb_agg(to_jsonb(x) order by completion_date),'[]') from daily x),
 'delivery_units',(select coalesce(jsonb_agg(to_jsonb(x) order by unit),'[]') from delivery_units x),
 'aging',(select coalesce(jsonb_agg(to_jsonb(x) order by aging_bucket),'[]') from aging x),
 'stock_group_count',(select count(*) from stock),
 'stock',(select coalesce(jsonb_agg(to_jsonb(x) order by oldest_days desc,product_id,presentation_id,modality),'[]') from (select * from stock order by oldest_days desc,product_id,presentation_id,modality limit 100)x),
 'cash',(select jsonb_build_object('registered_balance',coalesce(sum(balance),0)) from public.cash_account_balances where organization_id=org and currency_code=curr),
 'cash_schedule',(select coalesce(jsonb_agg(to_jsonb(x) order by day_value),'[]') from cash_schedule x),
 'undated_producer_payables',(select coalesce(sum(amount_due),0) from public.producer_balances where organization_id=org and currency_code=curr and status='approved'),
 'undated_transport_payables',(select coalesce(sum(amount_due),0) from public.transport_balances where organization_id=org and currency_code=curr and status='settled'),
 'unposted_cash_count',(select count(*) from public.unposted_financial_cash where organization_id=org and currency_code=curr),
 'other_currency_items',(select count(*) from public.bi_delivery_facts where organization_id=org and completion_date between from_day and to_day and currency_code<>curr))
 into answer;
 return answer;
end $$;
revoke all on function public.bi_report(uuid,date,date,text,integer) from public,anon,authenticated;
grant execute on function public.bi_report(uuid,date,date,text,integer) to authenticated;

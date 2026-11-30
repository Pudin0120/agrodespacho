-- Operational projections: no commercial unit prices returned to logistics.
create function private.operation_context(org uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare answer jsonb; begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','commercial','logistics','accountant']) then raise exception 'not authorized' using errcode='42501'; end if;
 select jsonb_build_object(
 'pending_receipts',coalesce((select jsonb_agg(to_jsonb(q)) from (
  select pl.id,po.id as purchase_id,po.branch_id,po.supplier_id,t.display_name as supplier_name,pl.product_id,pl.presentation_id,pr.name as product_name,ps.name as presentation_name,ps.unit,pl.ordered_qty-pl.received_qty as pending_qty,po.business_date
  from public.purchase_lines pl join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id
  join public.parties t on t.organization_id=po.organization_id and t.id=po.supplier_id
  join public.products pr on pr.organization_id=pl.organization_id and pr.id=pl.product_id
  join public.presentations ps on ps.organization_id=pl.organization_id and ps.id=pl.presentation_id
  where pl.organization_id=org and po.status='open' and pl.received_qty<pl.ordered_qty order by po.business_date desc,pl.id limit 200
 ) q),'[]'::jsonb),
 'pending_sales',coalesce((select jsonb_agg(to_jsonb(q)) from (
  select sl.id,so.id as sale_id,so.customer_id,t.display_name as customer_name,sl.product_id,sl.presentation_id,pr.name as product_name,ps.name as presentation_name,ps.unit,sl.ordered_qty-sl.reserved_qty-sl.shipped_qty as pending_qty,so.business_date
  from public.sale_lines sl join public.sale_orders so on so.organization_id=sl.organization_id and so.id=sl.sale_id
  join public.parties t on t.organization_id=so.organization_id and t.id=so.customer_id
  join public.products pr on pr.organization_id=sl.organization_id and pr.id=sl.product_id
  join public.presentations ps on ps.organization_id=sl.organization_id and ps.id=sl.presentation_id
  where sl.organization_id=org and so.status='open' and sl.ordered_qty>sl.reserved_qty+sl.shipped_qty order by so.business_date desc,sl.id limit 200
 ) q),'[]'::jsonb)
 ) into answer;
 return answer;
end $$;
revoke all on function private.operation_context(uuid) from public,anon,authenticated;
grant execute on function private.operation_context(uuid) to authenticated;
create function public.operation_context(org uuid) returns jsonb language sql stable security invoker set search_path='' as $$ select private.operation_context(org) $$;
revoke all on function public.operation_context(uuid) from public,anon,authenticated;
grant execute on function public.operation_context(uuid) to authenticated;

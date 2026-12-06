create function private.opening_lot_operable(org uuid,lot uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.has_role(org,array['owner','admin','commercial','logistics','accountant']) and exists(select 1 from public.stock_lots l where l.organization_id=org and l.id=lot and (l.opening_batch_id is null or exists(select 1 from public.inventory_ledger_sources s join public.ledger_vouchers v on v.organization_id=s.organization_id and v.id=s.voucher_id where s.organization_id=org and s.lot_id=lot and s.source_kind='inventory_capital' and v.status='posted')))
$$;
revoke all on function private.opening_lot_operable(uuid,uuid) from public,anon,authenticated;
grant execute on function private.opening_lot_operable(uuid,uuid) to authenticated;
create view public.stock_lot_operability with(security_invoker=true) as
select l.id,l.organization_id,l.branch_id,l.product_id,l.presentation_id,l.lot_code,l.on_hand_qty,l.reserved_qty,l.on_hand_kg,l.reserved_kg,l.received_at,l.opening_batch_id is not null as is_opening,private.opening_lot_operable(l.organization_id,l.id) as operable from public.stock_lots l;
revoke all on public.stock_lot_operability from public,anon,authenticated;
grant select on public.stock_lot_operability to authenticated;

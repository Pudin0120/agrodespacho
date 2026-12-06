create or replace view public.weighing_sources with(security_invoker=true) as
select s.* from (SELECT l.organization_id,
    'receipt'::text AS source_kind,
    l.id AS source_id,
    l.lot_code AS label,
    l.received_kg AS expected_kg,
    l.id AS evidence_lot_id,
    NULL::uuid AS evidence_dispatch_id,
    l.branch_id,
    'lot_receipt'::text AS evidence_category
   FROM stock_lots l
  WHERE l.purchase_line_id IS NOT NULL
UNION ALL
 SELECT c.organization_id,
    'count'::text AS source_kind,
    c.id AS source_id,
    (l.lot_code || ' · Conteo '::text) || c.id::text AS label,
    c.counted_kg AS expected_kg,
    l.id AS evidence_lot_id,
    NULL::uuid AS evidence_dispatch_id,
    c.branch_id,
    'lot_receipt'::text AS evidence_category
   FROM warehouse_counts c
     JOIN stock_lots l ON l.organization_id = c.organization_id AND l.id = c.lot_id
UNION ALL
 SELECT d.organization_id,
    'dispatch'::text AS source_kind,
    d.id AS source_id,
    COALESCE(d.reference, d.id::text) AS label,
    sum(i.weight_kg) AS expected_kg,
    NULL::uuid AS evidence_lot_id,
    d.id AS evidence_dispatch_id,
    d.branch_id,
    'dispatch_photo'::text AS evidence_category
   FROM dispatches d
     JOIN dispatch_items i ON i.organization_id = d.organization_id AND i.dispatch_id = d.id
  WHERE d.status <> 'cancelled'::text
  GROUP BY d.organization_id, d.id
UNION ALL
 SELECT r.organization_id,
    'delivery'::text AS source_kind,
    r.id AS source_id,
    (COALESCE(d.reference, d.id::text) || ' · '::text) || l.lot_code AS label,
    i.weight_kg AS expected_kg,
    NULL::uuid AS evidence_lot_id,
    d.id AS evidence_dispatch_id,
    d.branch_id,
    'delivery_proof'::text AS evidence_category
   FROM delivery_results r
     JOIN dispatch_items i ON i.organization_id = r.organization_id AND i.id = r.item_id
     JOIN dispatches d ON d.organization_id = r.organization_id AND d.id = r.dispatch_id
     JOIN stock_lots l ON l.organization_id = i.organization_id AND l.id = i.lot_id) s where private.has_role(s.organization_id,array['owner','admin','logistics','accountant']);
create function private.audit_weighing_policy() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_events(organization_id,actor_id,entity,operation,record_key)
 values(new.organization_id,auth.uid(),'weighing_policies',TG_OP,jsonb_build_object('organization_id',new.organization_id,'revision',new.revision,'tolerance_kg',new.tolerance_kg));
 return new;
end $$;
revoke all on function private.audit_weighing_policy() from public,anon,authenticated;
create trigger weighing_policy_audit after insert or update on public.weighing_policies for each row execute function private.audit_weighing_policy();

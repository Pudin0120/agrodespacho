set local lock_timeout='5s';
set local statement_timeout='60s';
create index stock_lot_root_fk_cover on public.stock_lots(organization_id,capital_root_id,product_id,presentation_id);
create index stock_lot_presentation_fk_cover on public.stock_lots(organization_id,product_id,presentation_id);
create index weighing_ticket_predecessor_fk_cover on public.weighing_tickets(organization_id,source_kind,source_id,previous_id);
alter policy document_attestation_read on public.document_attestations using(
 (signer_id=(select auth.uid()) or requested_by=(select auth.uid()) or private.has_role(organization_id,array['owner','admin']))
 and exists(select 1 from public.evidence_files e where e.organization_id=document_attestations.organization_id and e.id=document_attestations.evidence_id and private.evidence_access(e.organization_id,e.category))
);
-- Match the organization-scoped chronology used by the reviewed workspaces.
create index document_attestation_chronology on public.document_attestations(organization_id,requested_at desc,id);
create index external_fiscal_chronology on public.external_fiscal_reviews(organization_id,created_at desc,id);

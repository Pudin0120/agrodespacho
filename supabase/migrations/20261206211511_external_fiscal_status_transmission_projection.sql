create or replace view public.external_fiscal_status with(security_invoker=true) as
 SELECT r.id,
    r.organization_id,
    r.document_id,
    r.calculation_id,
    r.document_kind,
    r.fiscal_number,
    r.fiscal_code,
    r.code_kind,
    r.issuer_document,
    r.party_document,
    r.issued_on,
    r.validated_at,
    r.consulted_at,
    r.validation_reference,
    r.original_review_id,
    r.original_fiscal_code,
    r.evidence_id,
    r.evidence_sha256,
    r.calculation_sha256,
    r.declared_net,
    r.declared_vat,
    r.declared_total,
    r.expected_net,
    r.expected_vat,
    r.expected_total,
    r.status,
    r.note,
    r.created_by,
    r.created_at,
    r.reviewed_by,
    r.reviewed_at,
    r.review_note,
    d.internal_reference,
    r.declared_net - r.expected_net AS net_difference,
    r.declared_vat - r.expected_vat AS vat_difference,
    r.declared_total - r.expected_total AS total_difference,
        CASE
            WHEN c.status IS DISTINCT FROM 'approved'::text OR c.payload_sha256 IS DISTINCT FROM r.calculation_sha256 THEN 'calculation_changed'::text
            WHEN e.status IS DISTINCT FROM 'approved'::text OR e.declared_sha256 IS DISTINCT FROM r.evidence_sha256 THEN 'evidence_changed'::text
            WHEN r.declared_net <> r.expected_net OR r.declared_vat <> r.expected_vat OR r.declared_total <> r.expected_total THEN 'amount_difference'::text
            ELSE 'matched'::text
        END AS reconciliation,
    ( SELECT count(*) AS count
           FROM public.sales_tax_posting_status p
          WHERE p.organization_id = r.organization_id AND p.calculation_id = r.calculation_id AND p.status = 'posted'::text) AS posted_vouchers,r.issuer_identity_id,r.outage_id,r.transmitted_at,r.transmission_reference,r.original_fiscal_number,r.original_issued_on
   FROM public.external_fiscal_reviews r
     JOIN public.business_documents d ON d.organization_id = r.organization_id AND d.id = r.document_id
     LEFT JOIN public.document_fiscal_calculations c ON c.organization_id = r.organization_id AND c.id = r.calculation_id
     LEFT JOIN public.evidence_files e ON e.organization_id = r.organization_id AND e.id = r.evidence_id;

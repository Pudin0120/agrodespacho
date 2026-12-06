create or replace view public.ledger_pending_sources with(security_invoker=true) as SELECT organization_id,
    source_kind,
    source_id,
    business_date,
    currency_code,
    amount,
    label
   FROM ( SELECT e.organization_id,
            'treasury'::text AS source_kind,
            e.id AS source_id,
            e.business_date,
            e.currency_code,
            e.amount,
            'Tesorería: '::text || e.external_reference AS label
           FROM treasury_events e
        UNION ALL
         SELECT r.organization_id,
            'receivable'::text,
            r.id,
            r.business_date,
            r.currency_code,
            r.gross_amount,
            'Cartera: '::text || r.id::text
           FROM customer_receivables r
          WHERE r.status = 'approved'::text AND r.gross_amount > 0::numeric
        UNION ALL
         SELECT s.organization_id,
            'producer'::text,
            s.id,
            s.business_date,
            s.currency_code,
            s.net_amount,
            'Productor: '::text || s.id::text
           FROM producer_settlements s
          WHERE s.status = 'approved'::text AND s.net_amount > 0::numeric
        UNION ALL
         SELECT a.organization_id,
            'advance_application'::text,
            a.id,
            (a.created_at AT TIME ZONE o.timezone)::date AS timezone,
            s.currency_code,
            a.amount,
            'Aplicación anticipo: '::text || a.id::text
           FROM advance_allocations a
             JOIN producer_settlements s ON s.organization_id = a.organization_id AND s.id = a.settlement_id
             JOIN organizations o ON o.id = a.organization_id
          WHERE a.settlement_id IS NOT NULL
        UNION ALL
         SELECT c.organization_id,
            'transport'::text,
            c.id,
            (c.approved_at AT TIME ZONE o.timezone)::date AS timezone,
            c.currency_code,
            c.final_amount,
            'Transporte: '::text || c.id::text
           FROM transport_contracts c
             JOIN organizations o ON o.id = c.organization_id
          WHERE c.status = 'settled'::text AND c.final_amount > 0::numeric) q
  WHERE private.has_role(organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text]) AND NOT (EXISTS ( SELECT 1
           FROM ledger_vouchers v
          WHERE v.organization_id = q.organization_id AND v.source_kind = q.source_kind AND v.source_id = q.source_id AND v.status <> 'rejected'::text));

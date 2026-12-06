alter table public.cash_plans drop constraint cash_plans_source_kind_check;
alter table public.cash_plans add constraint cash_plans_source_kind_check CHECK ((source_kind = ANY (ARRAY['customer'::text, 'producer'::text, 'transport'::text, 'transport_refund'::text, 'legacy_receivable'::text, 'legacy_payable'::text, 'fiscal'::text,'customer_refund'::text])));
create or replace view public.finance_open_positions with(security_invoker=true) as SELECT b.organization_id,
    'customer'::text AS source_kind,
    b.receivable_id AS source_id,
    b.customer_id AS party_id,
    'in'::text AS direction,
    b.currency_code,
    r.business_date,
    b.due_date,
    b.amount_due,
    r.sale_id::text AS reference
   FROM customer_balances b
     JOIN customer_receivables r ON r.organization_id = b.organization_id AND r.id = b.receivable_id
  WHERE b.status = 'approved'::text AND b.amount_due > 0::numeric
UNION ALL
 SELECT b.organization_id,
    'producer'::text AS source_kind,
    b.settlement_id AS source_id,
    b.supplier_id AS party_id,
    'out'::text AS direction,
    b.currency_code,
    s.business_date,
    NULL::date AS due_date,
    b.amount_due,
    COALESCE(s.reference, s.id::text) AS reference
   FROM producer_balances b
     JOIN producer_settlements s ON s.organization_id = b.organization_id AND s.id = b.settlement_id
  WHERE b.status = 'approved'::text AND b.amount_due > 0::numeric
UNION ALL
 SELECT b.organization_id,
    'transport'::text AS source_kind,
    b.contract_id AS source_id,
    b.beneficiary_id AS party_id,
    'out'::text AS direction,
    b.currency_code,
    (c.approved_at AT TIME ZONE o.timezone)::date AS business_date,
    NULL::date AS due_date,
    b.amount_due,
    c.dispatch_id::text AS reference
   FROM transport_balances b
     JOIN transport_contracts c ON c.organization_id = b.organization_id AND c.id = b.contract_id
     JOIN organizations o ON o.id = b.organization_id
  WHERE b.status = 'settled'::text AND b.amount_due > 0::numeric
UNION ALL
 SELECT b.organization_id,
    'transport_refund'::text AS source_kind,
    b.contract_id AS source_id,
    b.beneficiary_id AS party_id,
    'in'::text AS direction,
    b.currency_code,
    (COALESCE(c.cancelled_at, c.approved_at) AT TIME ZONE o.timezone)::date AS business_date,
    NULL::date AS due_date,
    b.amount_recoverable AS amount_due,
    c.dispatch_id::text AS reference
   FROM transport_balances b
     JOIN transport_contracts c ON c.organization_id = b.organization_id AND c.id = b.contract_id
     JOIN organizations o ON o.id = b.organization_id
  WHERE (b.status = ANY (ARRAY['settled'::text, 'cancelled'::text])) AND b.amount_recoverable > 0::numeric
UNION ALL
 SELECT b.organization_id,
        CASE
            WHEN b.kind = 'receivable'::text THEN 'legacy_receivable'::text
            ELSE 'legacy_payable'::text
        END AS source_kind,
    b.id AS source_id,
    b.party_id,
        CASE
            WHEN b.kind = 'receivable'::text THEN 'in'::text
            ELSE 'out'::text
        END AS direction,
    b.currency_code,
    b.original_date AS business_date,
    b.due_date,
    b.amount_due,
    b.external_reference AS reference
   FROM legacy_position_balances b
  WHERE b.accounting_status = 'posted'::text AND b.amount_due > 0::numeric
UNION ALL
 SELECT b.organization_id,
    'fiscal'::text AS source_kind,
    b.obligation_id AS source_id,
    b.authority_party_id AS party_id,
    'out'::text AS direction,
    b.currency_code,
    b.business_date,
    b.due_date,
    b.amount_due,
    b.obligation_id::text AS reference
   FROM fiscal_obligation_balances b
  WHERE b.status = 'approved'::text AND b.amount_due > 0::numeric
union all select organization_id,'customer_refund',posting_id,customer_id,'out',currency_code,business_date,null::date,amount_due,internal_reference from public.customer_refund_balances where amount_due>0;
create or replace view public.ledger_auxiliary_reconciliation with(security_invoker=true) as WITH source_totals AS (
         SELECT cash_account_balances.organization_id,
            'cash:'::text || cash_account_balances.account_id::text AS purpose,
            cash_account_balances.account_id AS source_account,
            cash_account_balances.currency_code,
            cash_account_balances.balance AS expected_debit
           FROM cash_account_balances
        UNION ALL
         SELECT customer_balances.organization_id,
            'customer_ar'::text AS text,
            NULL::uuid AS uuid,
            customer_balances.currency_code,
            sum(customer_balances.amount_due) AS sum
           FROM customer_balances
          WHERE customer_balances.status = 'approved'::text
          GROUP BY customer_balances.organization_id, customer_balances.currency_code
        UNION ALL
         SELECT producer_balances.organization_id,
            'producer_ap'::text AS text,
            NULL::uuid AS uuid,
            producer_balances.currency_code,
            - sum(producer_balances.amount_due)
           FROM producer_balances
          WHERE producer_balances.status = 'approved'::text
          GROUP BY producer_balances.organization_id, producer_balances.currency_code
        UNION ALL
         SELECT b_1.organization_id,
            'producer_advance'::text AS text,
            NULL::uuid AS uuid,
            o.currency_code,
            sum(b_1.available) AS sum
           FROM producer_advance_balances b_1
             JOIN organizations o ON o.id = b_1.organization_id
          GROUP BY b_1.organization_id, o.currency_code
        UNION ALL
         SELECT transport_balances.organization_id,
            'transport_ap'::text AS text,
            NULL::uuid AS uuid,
            transport_balances.currency_code,
            - sum(transport_balances.amount_due)
           FROM transport_balances
          WHERE transport_balances.status = 'settled'::text
          GROUP BY transport_balances.organization_id, transport_balances.currency_code
        UNION ALL
         SELECT transport_balances.organization_id,
            'transport_advance'::text AS text,
            NULL::uuid AS uuid,
            transport_balances.currency_code,
            sum(
                CASE
                    WHEN transport_balances.status = ANY (ARRAY['settled'::text, 'cancelled'::text]) THEN COALESCE(transport_balances.amount_recoverable, 0::numeric)
                    ELSE transport_balances.net_paid
                END) AS sum
           FROM transport_balances
          GROUP BY transport_balances.organization_id, transport_balances.currency_code
        UNION ALL
         SELECT fiscal_obligation_balances.organization_id,
            fiscal_obligation_balances.tax_kind || '_ap'::text,
            NULL::uuid AS uuid,
            fiscal_obligation_balances.currency_code,
            - sum(fiscal_obligation_balances.amount_due)
           FROM fiscal_obligation_balances
          WHERE fiscal_obligation_balances.status = 'approved'::text
          GROUP BY fiscal_obligation_balances.organization_id, fiscal_obligation_balances.tax_kind, fiscal_obligation_balances.currency_code
        UNION ALL
         SELECT a_1.organization_id,
            'sales_vat_ap'::text AS text,
            NULL::uuid AS uuid,
            'COP'::character(3) AS bpchar,
            - sum(a_1.vat_delta)
           FROM sales_tax_posting_status a_1
          WHERE a_1.status = 'posted'::text
          GROUP BY a_1.organization_id
        UNION ALL
         SELECT b.organization_id,'customer_refund_ap'::text,NULL::uuid,b.currency_code,-sum(b.amount_due) FROM public.customer_refund_balances b GROUP BY b.organization_id,b.currency_code
        UNION ALL
         SELECT s.organization_id,
            'inventory_asset'::text AS text,
            NULL::uuid AS uuid,
            s.currency_code,
            sum(
                CASE
                    WHEN s.source_kind = 'inventory_capital'::text THEN s.amount
                    ELSE - s.amount
                END) AS sum
           FROM inventory_ledger_sources s
          WHERE s.amount = 0::numeric OR (EXISTS ( SELECT 1
                   FROM ledger_vouchers v
                  WHERE v.organization_id = s.organization_id AND v.id = s.voucher_id AND v.status = 'posted'::text))
          GROUP BY s.organization_id, s.currency_code
        UNION ALL
         SELECT legacy_position_balances.organization_id,
            'legacy:'::text || legacy_position_balances.account_id::text,
            legacy_position_balances.account_id,
            legacy_position_balances.currency_code,
            sum(
                CASE
                    WHEN legacy_position_balances.kind = 'receivable'::text THEN legacy_position_balances.amount_due
                    ELSE - legacy_position_balances.amount_due
                END) AS sum
           FROM legacy_position_balances
          WHERE legacy_position_balances.accounting_status = 'posted'::text
          GROUP BY legacy_position_balances.organization_id, legacy_position_balances.account_id, legacy_position_balances.currency_code
        ), mapped AS (
         SELECT s.organization_id,
            s.purpose,
            s.currency_code,
            s.expected_debit,
                CASE
                    WHEN s.purpose ~~ 'cash:%'::text THEN m.account_id
                    WHEN s.purpose ~~ 'legacy:%'::text THEN s.source_account
                    ELSE r.account_id
                END AS account_id
           FROM source_totals s
             LEFT JOIN ledger_cash_maps m ON m.organization_id = s.organization_id AND m.cash_account_id = s.source_account AND s.purpose ~~ 'cash:%'::text
             LEFT JOIN ledger_rules r ON r.organization_id = s.organization_id AND r.purpose = s.purpose
        UNION ALL
         SELECT r.organization_id,
            r.purpose,
            o.currency_code,
            0,
            r.account_id
           FROM ledger_rules r
             JOIN organizations o ON o.id = r.organization_id
          WHERE r.purpose = ANY (ARRAY['customer_ar'::text, 'producer_ap'::text, 'producer_advance'::text, 'transport_ap'::text, 'transport_advance'::text, 'inventory_asset'::text, 'income_withholding_ap'::text, 'ica_withholding_ap'::text, 'potato_levy_ap'::text, 'sales_vat_ap'::text,'customer_refund_ap'::text])
        ), grouped AS (
         SELECT mapped.organization_id,
            mapped.account_id,
            mapped.currency_code,
                CASE
                    WHEN mapped.account_id IS NULL THEN min(mapped.purpose)
                    ELSE string_agg(DISTINCT mapped.purpose, ', '::text ORDER BY mapped.purpose)
                END AS purposes,
            sum(mapped.expected_debit) AS auxiliary_net_debit
           FROM mapped
          GROUP BY mapped.organization_id, mapped.account_id, mapped.currency_code, (
                CASE
                    WHEN mapped.account_id IS NULL THEN mapped.purpose
                    ELSE NULL::text
                END)
        )
 SELECT g.organization_id,
    g.account_id,
    g.currency_code,
    g.purposes,
    a.code,
    a.name AS account_name,
    g.auxiliary_net_debit,
        CASE
            WHEN g.account_id IS NOT NULL THEN COALESCE(b.net_debit, 0::numeric)
            ELSE NULL::numeric
        END AS ledger_net_debit,
        CASE
            WHEN g.account_id IS NOT NULL THEN COALESCE(b.net_debit, 0::numeric) - g.auxiliary_net_debit
            ELSE NULL::numeric
        END AS difference,
        CASE
            WHEN g.account_id IS NULL THEN 'unmapped'::text
            WHEN COALESCE(b.net_debit, 0::numeric) = g.auxiliary_net_debit THEN 'matched'::text
            ELSE 'difference'::text
        END AS reconciliation_status
   FROM grouped g
     LEFT JOIN ledger_accounts a ON a.organization_id = g.organization_id AND a.id = g.account_id
     LEFT JOIN ledger_account_balances b ON b.organization_id = g.organization_id AND b.account_id = g.account_id AND b.currency_code = g.currency_code
  WHERE private.has_role(g.organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text]);
create or replace view public.sales_vat_monthly with(security_invoker=true) as
select a.organization_id,date_trunc('month',v.business_date)::date month_start,sum(a.gross_delta+a.refund_amount) receivable_delta,sum(a.net_delta) income_delta,sum(a.vat_delta) generated_vat_delta,count(*) posted_count,sum(a.refund_amount) refund_liability_created
from public.sales_tax_posting_requests a join public.ledger_vouchers v on v.organization_id=a.organization_id and v.id=a.voucher_id where v.status='posted' group by a.organization_id,date_trunc('month',v.business_date)::date;
create view public.customer_refund_review_queue with(security_invoker=true) as select p.*,b.customer_id,b.internal_reference,b.amount_due from public.customer_refund_payments p join public.customer_refund_balances b on b.organization_id=p.organization_id and b.posting_id=p.posting_id;
revoke all on public.customer_refund_review_queue from public,anon,authenticated;
grant select on public.customer_refund_review_queue to authenticated;

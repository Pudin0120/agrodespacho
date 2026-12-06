create or replace view public.ledger_auxiliary_reconciliation with(security_invoker=true) as WITH source_totals AS (
         SELECT cash_account_balances.organization_id,
            'cash:'::text || cash_account_balances.account_id::text AS purpose,
            cash_account_balances.account_id AS source_account,
            cash_account_balances.currency_code,
            cash_account_balances.balance AS expected_debit
           FROM cash_account_balances
        UNION ALL
         SELECT customer_balances.organization_id,
            'customer_ar'::text,
            NULL::uuid,
            customer_balances.currency_code,
            sum(customer_balances.amount_due) AS sum
           FROM customer_balances
          WHERE customer_balances.status = 'approved'::text
          GROUP BY customer_balances.organization_id, customer_balances.currency_code
        UNION ALL
         SELECT producer_balances.organization_id,
            'producer_ap'::text,
            NULL::uuid,
            producer_balances.currency_code,
            - sum(producer_balances.amount_due)
           FROM producer_balances
          WHERE producer_balances.status = 'approved'::text
          GROUP BY producer_balances.organization_id, producer_balances.currency_code
        UNION ALL
         SELECT b_1.organization_id,
            'producer_advance'::text,
            NULL::uuid,
            o.currency_code,
            sum(b_1.available) AS sum
           FROM producer_advance_balances b_1
             JOIN organizations o ON o.id = b_1.organization_id
          GROUP BY b_1.organization_id, o.currency_code
        UNION ALL
         SELECT transport_balances.organization_id,
            'transport_ap'::text,
            NULL::uuid,
            transport_balances.currency_code,
            - sum(transport_balances.amount_due)
           FROM transport_balances
          WHERE transport_balances.status = 'settled'::text
          GROUP BY transport_balances.organization_id, transport_balances.currency_code
        UNION ALL
         SELECT transport_balances.organization_id,
            'transport_advance'::text,
            NULL::uuid,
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
            NULL::uuid,
            fiscal_obligation_balances.currency_code,
            - sum(fiscal_obligation_balances.amount_due)
           FROM fiscal_obligation_balances
          WHERE fiscal_obligation_balances.status = 'approved'::text
          GROUP BY fiscal_obligation_balances.organization_id, fiscal_obligation_balances.tax_kind, fiscal_obligation_balances.currency_code
        UNION ALL
         SELECT a.organization_id,'sales_vat_ap'::text,NULL::uuid,'COP'::char(3),-sum(a.vat_delta) FROM public.sales_tax_posting_status a WHERE a.status='posted' GROUP BY a.organization_id
        UNION ALL
         SELECT s.organization_id,
            'inventory_asset'::text,
            NULL::uuid,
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
          WHERE r.purpose = ANY (ARRAY['customer_ar'::text, 'producer_ap'::text, 'producer_advance'::text, 'transport_ap'::text, 'transport_advance'::text, 'inventory_asset'::text, 'income_withholding_ap'::text, 'ica_withholding_ap'::text, 'potato_levy_ap'::text,'sales_vat_ap'::text])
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
create view public.sales_tax_posting_candidates with(security_invoker=true) as
select c.organization_id,c.id calculation_id,d.id document_id,d.internal_reference,d.document_kind,d.document_date,c.commercial_total,c.net_amount,c.vat_amount,
case when d.document_kind='sale_invoice' then 'vat_reclassification' when d.note_direction='decrease' then 'credit' else 'debit' end effect,
b.amount_due,
case when v.id is not null then v.status when orig.id is null or b.receivable_id is null then 'unsupported_origin'
when not exists(select 1 from public.ledger_vouchers x where x.organization_id=d.organization_id and x.source_kind='receivable' and x.source_id=orig.source_id and x.status='posted') then 'original_unposted'
when not exists(select 1 from public.ledger_periods p where p.organization_id=d.organization_id and p.month_start=date_trunc('month',d.document_date)::date and p.status='open') then 'period_unavailable'
when d.note_direction='decrease' and c.commercial_total>b.amount_due then 'refund_required'
else 'review_required' end readiness
from public.document_fiscal_calculations c join public.business_documents d on d.organization_id=c.organization_id and d.id=c.document_id
left join public.business_documents orig on orig.organization_id=d.organization_id and orig.id=coalesce(d.original_id,d.id) and orig.document_kind='sale_invoice'
left join public.customer_balances b on b.organization_id=orig.organization_id and b.receivable_id=orig.source_id and b.status='approved'
left join public.ledger_vouchers v on v.organization_id=c.organization_id and v.source_kind='sales_tax_adjustment' and v.source_id=c.id and v.status<>'rejected'
where c.status='approved' and d.status='prepared' and (d.document_kind='sale_invoice' and c.vat_amount>0 or d.document_kind in ('credit_note','debit_note')) and orig.id is not null;
revoke all on public.sales_tax_posting_candidates from public,anon,authenticated;
grant select on public.sales_tax_posting_candidates to authenticated;

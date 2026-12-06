create or replace view public.sales_tax_posting_status with(security_invoker=true) as SELECT a.id,
    a.organization_id,
    a.calculation_id,
    a.receivable_id,
    a.voucher_id,
    a.effect,
    a.gross_delta,
    a.net_delta,
    a.vat_delta,
    a.evidence_reference,
    a.reason,
    a.created_by,
    a.created_at,
    v.status,
    v.business_date,
    v.voucher_no,
    c.document_id,
    d.internal_reference,
    d.document_kind,
    b.amount_due,a.refund_amount,a.gross_delta+a.refund_amount receivable_delta
   FROM sales_tax_posting_requests a
     JOIN ledger_vouchers v ON v.organization_id = a.organization_id AND v.id = a.voucher_id
     JOIN document_fiscal_calculations c ON c.organization_id = a.organization_id AND c.id = a.calculation_id
     JOIN business_documents d ON d.organization_id = c.organization_id AND d.id = c.document_id
     JOIN customer_balances b ON b.organization_id = a.organization_id AND b.receivable_id = a.receivable_id;
create or replace view public.ledger_close_findings with(security_invoker=true) as SELECT p.organization_id,
    p.id AS period_id,
    'draft_voucher'::text AS finding_kind,
    v.id AS source_id,
    v.business_date,
    'Comprobante pendiente de revisión'::text AS detail
   FROM ledger_periods p
     JOIN ledger_vouchers v ON v.organization_id = p.organization_id AND v.business_date < (p.month_start + '1 mon'::interval) AND v.status = 'draft'::text
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'pending_source'::text AS finding_kind,
    s.source_id,
    s.business_date,
    (s.source_kind || ' · '::text) || s.label AS detail
   FROM ledger_periods p
     JOIN ledger_pending_sources s ON s.organization_id = p.organization_id AND s.business_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'inventory'::text AS finding_kind,
    s.source_id,
    s.business_date,
    (s.source_kind || ' · '::text) || s.lot_code AS detail
   FROM ledger_periods p
     JOIN inventory_accounting_candidates s ON s.organization_id = p.organization_id AND s.business_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'commission'::text AS finding_kind,
    s.source_id,
    s.business_date,
    'Comisión pendiente'::text AS detail
   FROM ledger_periods p
     JOIN commission_accounting_candidates s ON s.organization_id = p.organization_id AND s.business_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'fiscal'::text AS finding_kind,
    f.id AS source_id,
    f.business_date,
    'Obligación fiscal pendiente'::text AS detail
   FROM ledger_periods p
     JOIN fiscal_obligations f ON f.organization_id = p.organization_id AND f.business_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text AND (f.status = 'draft'::text OR f.status = 'approved'::text AND NOT (EXISTS ( SELECT 1
           FROM ledger_vouchers v
          WHERE v.organization_id = f.organization_id AND v.source_kind = 'fiscal_obligation'::text AND v.source_id = f.id AND v.status = 'posted'::text)))
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'unlinked_cash'::text AS finding_kind,
    s.source_id,
    s.business_date,
    'Pago o reintegro sin vínculo de tesorería'::text AS detail
   FROM ledger_periods p
     JOIN unposted_financial_cash s ON s.organization_id = p.organization_id AND s.business_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'legacy_opening'::text AS finding_kind,
    s.id AS source_id,
    s.cutoff_date AS business_date,
    'Saldo histórico sin contabilizar'::text AS detail
   FROM ledger_periods p
     JOIN legacy_position_balances s ON s.organization_id = p.organization_id AND s.cutoff_date < (p.month_start + '1 mon'::interval)
  WHERE p.status = 'open'::text AND s.accounting_status <> 'posted'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'earlier_period'::text AS finding_kind,
    q.id AS source_id,
    q.month_start AS business_date,
    'Período anterior abierto'::text AS detail
   FROM ledger_periods p
     JOIN ledger_periods q ON q.organization_id = p.organization_id AND q.month_start < p.month_start AND q.status = 'open'::text
  WHERE p.status = 'open'::text
UNION ALL
 SELECT p.organization_id,
    p.id AS period_id,
    'trial_difference'::text AS finding_kind,
    p.id AS source_id,
    p.month_start AS business_date,
    'Débitos y créditos no coinciden'::text AS detail
   FROM ledger_periods p
     JOIN ledger_monthly_management_summary s ON s.organization_id = p.organization_id AND s.period_id = p.id
  WHERE p.status = 'open'::text AND s.trial_difference <> 0::numeric
union all select p.organization_id,p.id,'customer_refund_pending',r.id,r.business_date,'Devolución realizada pendiente de revisión' from public.ledger_periods p join public.customer_refund_payments r on r.organization_id=p.organization_id and r.business_date<p.month_start+interval '1 month' and r.status='draft' where p.status='open';
CREATE OR REPLACE FUNCTION private.capture_ledger_close()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.ledger_monthly_management_summary%rowtype;d numeric;c numeric;n bigint;
begin
 if old.status='open' and new.status='closed' then
  -- Use the existing closing command under its organization lock. Historical
  -- openings must also be posted; never compare a past close with today's auxiliary balances.
  if not private.has_role(new.organization_id,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
  if exists(select 1 from public.legacy_position_balances b where b.organization_id=new.organization_id and b.cutoff_date<new.month_start+interval '1 month' and b.accounting_status<>'posted') then raise exception 'unposted legacy opening positions exist' using errcode='22023';end if;
  if exists(select 1 from public.customer_refund_payments r where r.organization_id=new.organization_id and r.business_date<new.month_start+interval '1 month' and r.status='draft') then raise exception 'customer refunds pending review' using errcode='22023';end if;
  select * into strict s from public.ledger_monthly_management_summary where organization_id=new.organization_id and period_id=new.id;
  select coalesce(sum(debit),0),coalesce(sum(credit),0),count(distinct voucher_id) into d,c,n from public.ledger_journal where organization_id=new.organization_id and period_id=new.id;
  insert into public.ledger_close_snapshots(organization_id,period_id,month_start,currency_code,assets,liabilities,equity,cumulative_result,monthly_income,monthly_cost,monthly_expense,debit_total,credit_total,voucher_count,purchase_clearing_balance,consignment_clearing_balance,closed_by,closed_at)
  values(new.organization_id,new.id,new.month_start,s.currency_code,s.assets,s.liabilities,s.equity,s.cumulative_result,s.monthly_income,s.monthly_cost,s.monthly_expense,d,c,n,s.purchase_clearing_balance,s.consignment_clearing_balance,new.closed_by,new.closed_at);
 end if;
 return new;
end $function$;

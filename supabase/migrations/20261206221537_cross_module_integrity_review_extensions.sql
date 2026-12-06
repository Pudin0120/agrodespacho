alter table public.integrity_reviews drop constraint integrity_reviews_check_kind_check;
alter table public.integrity_reviews add constraint integrity_reviews_check_kind_check check(check_kind in ('lot_movement_mismatch','lot_reservation_mismatch','purchase_receipt_mismatch','sale_allocation_mismatch','delivery_quantity_mismatch','posted_voucher_unbalanced','document_payload_mismatch','fiscal_calculation_hash','transport_packet_hash','transport_closure_hash','scale_ticket_mismatch','provider_receipt_mismatch','external_fiscal_amount_mismatch'));
create or replace view public.integrity_findings with(security_invoker=true) as
select * from (WITH movements AS (
         SELECT stock_movements.organization_id,
            stock_movements.lot_id,
            sum(
                CASE
                    WHEN stock_movements.kind = ANY (ARRAY['receipt'::text, 'transform_in'::text]) THEN stock_movements.quantity
                    ELSE 0::numeric
                END) AS received_qty,
            sum(
                CASE
                    WHEN stock_movements.kind = ANY (ARRAY['receipt'::text, 'transform_in'::text]) THEN stock_movements.weight_kg
                    ELSE 0::numeric
                END) AS received_kg,
            sum(
                CASE
                    WHEN stock_movements.kind = ANY (ARRAY['receipt'::text, 'return'::text, 'transform_in'::text]) THEN stock_movements.quantity
                    WHEN stock_movements.kind = ANY (ARRAY['ship'::text, 'loss'::text, 'transform_out'::text]) THEN - stock_movements.quantity
                    ELSE 0::numeric
                END) AS on_hand_qty,
            sum(
                CASE
                    WHEN stock_movements.kind = ANY (ARRAY['receipt'::text, 'return'::text, 'transform_in'::text]) THEN stock_movements.weight_kg
                    WHEN stock_movements.kind = ANY (ARRAY['ship'::text, 'loss'::text, 'transform_out'::text]) THEN - stock_movements.weight_kg
                    ELSE 0::numeric
                END) AS on_hand_kg,
            sum(
                CASE
                    WHEN stock_movements.kind = 'reserve'::text THEN stock_movements.quantity
                    WHEN stock_movements.kind = ANY (ARRAY['release'::text, 'ship'::text]) THEN - stock_movements.quantity
                    ELSE 0::numeric
                END) AS reserved_qty,
            sum(
                CASE
                    WHEN stock_movements.kind = 'reserve'::text THEN stock_movements.weight_kg
                    WHEN stock_movements.kind = ANY (ARRAY['release'::text, 'ship'::text]) THEN - stock_movements.weight_kg
                    ELSE 0::numeric
                END) AS reserved_kg
           FROM stock_movements
          GROUP BY stock_movements.organization_id, stock_movements.lot_id
        ), reservations AS (
         SELECT i.organization_id,
            i.lot_id,
            sum(i.quantity) AS qty,
            sum(i.weight_kg) AS kg
           FROM dispatch_items i
             JOIN dispatches d ON d.organization_id = i.organization_id AND d.id = i.dispatch_id
          WHERE d.status = 'reserved'::text
          GROUP BY i.organization_id, i.lot_id
        ), purchases AS (
         SELECT stock_lots.organization_id,
            stock_lots.purchase_line_id,
            sum(stock_lots.received_qty) AS qty
           FROM stock_lots
          GROUP BY stock_lots.organization_id, stock_lots.purchase_line_id
        ), sales AS (
         SELECT i.organization_id,
            i.sale_line_id,
            sum(
                CASE
                    WHEN d.status = 'reserved'::text THEN i.quantity
                    ELSE 0::numeric
                END) AS reserved_qty,
            sum(
                CASE
                    WHEN d.status = ANY (ARRAY['in_transit'::text, 'delivered'::text, 'delivered_with_exceptions'::text]) THEN i.quantity
                    ELSE 0::numeric
                END) AS shipped_qty
           FROM dispatch_items i
             JOIN dispatches d ON d.organization_id = i.organization_id AND d.id = i.dispatch_id
          GROUP BY i.organization_id, i.sale_line_id
        ), vouchers AS (
         SELECT ledger_lines.organization_id,
            ledger_lines.voucher_id,
            count(*) AS line_count,
            sum(ledger_lines.debit) AS debit,
            sum(ledger_lines.credit) AS credit
           FROM ledger_lines
          GROUP BY ledger_lines.organization_id, ledger_lines.voucher_id
        ), findings AS (
         SELECT l.organization_id,
            'lot_movement_mismatch'::text AS check_kind,
            l.id AS source_id,
            l.lot_code AS label,
            jsonb_build_object('received_qty', l.received_qty, 'received_kg', l.received_kg, 'on_hand_qty', l.on_hand_qty, 'on_hand_kg', l.on_hand_kg, 'reserved_qty', l.reserved_qty, 'reserved_kg', l.reserved_kg) AS recorded,
            jsonb_build_object('received_qty', COALESCE(m.received_qty, 0::numeric), 'received_kg', COALESCE(m.received_kg, 0::numeric), 'on_hand_qty', COALESCE(m.on_hand_qty, 0::numeric), 'on_hand_kg', COALESCE(m.on_hand_kg, 0::numeric), 'reserved_qty', COALESCE(m.reserved_qty, 0::numeric), 'reserved_kg', COALESCE(m.reserved_kg, 0::numeric)) AS expected
           FROM stock_lots l
             LEFT JOIN movements m ON m.organization_id = l.organization_id AND m.lot_id = l.id
          WHERE l.received_qty IS DISTINCT FROM COALESCE(m.received_qty, 0::numeric) OR l.received_kg IS DISTINCT FROM COALESCE(m.received_kg, 0::numeric) OR l.on_hand_qty IS DISTINCT FROM COALESCE(m.on_hand_qty, 0::numeric) OR l.on_hand_kg IS DISTINCT FROM COALESCE(m.on_hand_kg, 0::numeric) OR l.reserved_qty IS DISTINCT FROM COALESCE(m.reserved_qty, 0::numeric) OR l.reserved_kg IS DISTINCT FROM COALESCE(m.reserved_kg, 0::numeric)
        UNION ALL
         SELECT l.organization_id,
            'lot_reservation_mismatch'::text AS text,
            l.id,
            l.lot_code,
            jsonb_build_object('qty', l.reserved_qty, 'kg', l.reserved_kg) AS jsonb_build_object,
            jsonb_build_object('qty', COALESCE(r.qty, 0::numeric), 'kg', COALESCE(r.kg, 0::numeric)) AS jsonb_build_object
           FROM stock_lots l
             LEFT JOIN reservations r ON r.organization_id = l.organization_id AND r.lot_id = l.id
          WHERE l.reserved_qty IS DISTINCT FROM COALESCE(r.qty, 0::numeric) OR l.reserved_kg IS DISTINCT FROM COALESCE(r.kg, 0::numeric)
        UNION ALL
         SELECT l.organization_id,
            'purchase_receipt_mismatch'::text AS text,
            l.id,
            l.purchase_id::text AS purchase_id,
            jsonb_build_object('qty', l.received_qty) AS jsonb_build_object,
            jsonb_build_object('qty', COALESCE(p.qty, 0::numeric)) AS jsonb_build_object
           FROM purchase_lines l
             LEFT JOIN purchases p ON p.organization_id = l.organization_id AND p.purchase_line_id = l.id
          WHERE l.received_qty <> COALESCE(p.qty, 0::numeric)
        UNION ALL
         SELECT l.organization_id,
            'sale_allocation_mismatch'::text AS text,
            l.id,
            l.sale_id::text AS sale_id,
            jsonb_build_object('reserved_qty', l.reserved_qty, 'shipped_qty', l.shipped_qty) AS jsonb_build_object,
            jsonb_build_object('reserved_qty', COALESCE(s.reserved_qty, 0::numeric), 'shipped_qty', COALESCE(s.shipped_qty, 0::numeric)) AS jsonb_build_object
           FROM sale_lines l
             LEFT JOIN sales s ON s.organization_id = l.organization_id AND s.sale_line_id = l.id
          WHERE l.reserved_qty IS DISTINCT FROM COALESCE(s.reserved_qty, 0::numeric) OR l.shipped_qty IS DISTINCT FROM COALESCE(s.shipped_qty, 0::numeric)
        UNION ALL
         SELECT i.organization_id,
            'delivery_quantity_mismatch'::text AS text,
            i.id,
            COALESCE(d.reference, d.id::text) AS "coalesce",
            jsonb_build_object('qty', COALESCE(r.accepted_qty + r.rejected_qty + r.missing_qty, 0::numeric), 'delivery_record', r.id IS NOT NULL) AS jsonb_build_object,
            jsonb_build_object('qty', i.quantity, 'delivery_record', true) AS jsonb_build_object
           FROM dispatch_items i
             JOIN dispatches d ON d.organization_id = i.organization_id AND d.id = i.dispatch_id
             LEFT JOIN delivery_results r ON r.organization_id = i.organization_id AND r.item_id = i.id
          WHERE (d.status = ANY (ARRAY['delivered'::text, 'delivered_with_exceptions'::text])) AND (r.id IS NULL OR (r.accepted_qty + r.rejected_qty + r.missing_qty) <> i.quantity)
        UNION ALL
         SELECT v.organization_id,
            'posted_voucher_unbalanced'::text AS text,
            v.id,
            COALESCE(v.voucher_no::text, v.id::text) AS "coalesce",
            jsonb_build_object('line_count', COALESCE(l.line_count, 0::bigint), 'debit', COALESCE(l.debit, 0::numeric), 'credit', COALESCE(l.credit, 0::numeric)) AS jsonb_build_object,
            jsonb_build_object('minimum_lines', 2, 'equal_positive_totals', true) AS jsonb_build_object
           FROM ledger_vouchers v
             LEFT JOIN vouchers l ON l.organization_id = v.organization_id AND l.voucher_id = v.id
          WHERE v.status = 'posted'::text AND (COALESCE(l.line_count, 0::bigint) < 2 OR COALESCE(l.debit, 0::numeric) <= 0::numeric OR l.debit IS DISTINCT FROM l.credit)
        UNION ALL
         SELECT q.organization_id,
            'document_payload_mismatch'::text AS text,
            q.id,
            q.document_id::text AS document_id,
            jsonb_build_object('hash_matches', false) AS jsonb_build_object,
            jsonb_build_object('hash_matches', true) AS jsonb_build_object
           FROM document_dispatch_queue q
          WHERE q.payload_sha256 IS DISTINCT FROM encode(sha256(convert_to(q.payload::text, 'UTF8'::name)), 'hex'::text)
        )
 SELECT organization_id,
    check_kind,
    source_id,
    label,
    recorded,
    expected
   FROM findings f
  WHERE private.has_role(organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text])) legacy
union all
select c.organization_id,'fiscal_calculation_hash',c.id,d.internal_reference,
 jsonb_build_object('hash_matches',false),jsonb_build_object('hash_matches',true)
from public.document_fiscal_calculations c join public.business_documents d on d.organization_id=c.organization_id and d.id=c.document_id
where private.has_role(c.organization_id,array['owner','admin','accountant']) and c.payload_sha256 is distinct from encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
union all
select p.organization_id,'transport_packet_hash',p.id,coalesce(d.reference,d.id::text),
 jsonb_build_object('hash_matches',false),jsonb_build_object('hash_matches',true)
from public.transport_compliance_packets p join public.dispatches d on d.organization_id=p.organization_id and d.id=p.dispatch_id
where private.has_role(p.organization_id,array['owner','admin','accountant']) and p.payload_sha256 is distinct from encode(sha256(convert_to(p.payload::text,'UTF8')),'hex')
union all
select c.organization_id,'transport_closure_hash',c.id,c.packet_id::text,
 jsonb_build_object('hash_matches',false),jsonb_build_object('hash_matches',true)
from public.transport_compliance_closures c
where private.has_role(c.organization_id,array['owner','admin','accountant']) and c.payload_sha256 is distinct from encode(sha256(convert_to(c.payload::text,'UTF8')),'hex')
union all
select s.organization_id,'scale_ticket_mismatch',s.id,t.ticket_reference,
 jsonb_build_object('gross_kg',s.gross_kg,'tare_kg',s.tare_kg,'net_kg',s.gross_kg-s.tare_kg),jsonb_build_object('gross_kg',t.gross_kg,'tare_kg',t.tare_kg,'net_kg',t.net_kg)
from public.scale_capture_evidence s join public.weighing_tickets t on t.organization_id=s.organization_id and t.id=s.ticket_id
where private.has_role(s.organization_id,array['owner','admin','accountant']) and (s.gross_kg is distinct from t.gross_kg or s.tare_kg is distinct from t.tare_kg or s.gross_kg-s.tare_kg is distinct from t.net_kg)
union all
select r.organization_id,'provider_receipt_mismatch',r.id,r.message_id::text,
 jsonb_build_object('provider_reference_matches',false),jsonb_build_object('provider_reference_matches',true)
from public.communication_provider_receipts r join public.communication_outbox q on q.organization_id=r.organization_id and q.id=r.message_id
where private.has_role(r.organization_id,array['owner','admin','accountant']) and r.provider_id is distinct from q.provider_message_id
union all
select r.organization_id,'external_fiscal_amount_mismatch',r.id,r.fiscal_number,
 jsonb_build_object('net',r.declared_net,'vat',r.declared_vat,'total',r.declared_total),jsonb_build_object('net',c.net_amount,'vat',c.vat_amount,'total',c.commercial_total)
from public.external_fiscal_reviews r join public.document_fiscal_calculations c on c.organization_id=r.organization_id and c.id=r.calculation_id
where private.has_role(r.organization_id,array['owner','admin','accountant']) and r.status='approved' and (r.declared_net is distinct from c.net_amount or r.declared_vat is distinct from c.vat_amount or r.declared_total is distinct from c.commercial_total);

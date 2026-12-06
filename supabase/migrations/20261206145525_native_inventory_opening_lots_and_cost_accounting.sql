alter table public.stock_lots alter column purchase_line_id drop not null;
alter table public.stock_lots add column opening_batch_id uuid,add column opening_row_no int,add column opening_currency_code char(3);
alter table public.stock_lots add constraint stock_lot_origin_check check((purchase_line_id is not null and opening_batch_id is null and opening_row_no is null and opening_currency_code is null) or (purchase_line_id is null and opening_batch_id is not null and opening_row_no is not null and opening_currency_code is not null));
alter table public.stock_lots add constraint stock_lot_opening_fk foreign key(organization_id,opening_batch_id,opening_row_no) references public.opening_rows(organization_id,batch_id,row_no);
alter table public.stock_lots add constraint stock_lot_presentation_fk foreign key(organization_id,product_id,presentation_id) references public.presentations(organization_id,product_id,id);
create unique index stock_lot_opening_once on public.stock_lots(organization_id,opening_batch_id,opening_row_no) where opening_batch_id is not null;
alter table public.inventory_ledger_sources alter column settlement_id drop not null;
create or replace view public.lot_valuation with(security_invoker=true) as  SELECT l.organization_id,
    l.id AS lot_id,
    l.lot_code,
    l.branch_id,
    l.product_id,
    l.presentation_id,
    po.supplier_id,
    po.modality,
    po.currency_code,
    l.received_qty,
    l.on_hand_qty,
    l.reserved_qty,
    l.received_kg,
    l.on_hand_kg,
        CASE
            WHEN po.modality <> 'direct'::text THEN 'third_party'::text
            WHEN b.base_cost IS NULL THEN 'pending'::text
            ELSE 'valued'::text
        END AS valuation_status,
    b.base_cost,
    COALESCE(a.additions, 0::numeric) AS additions,
        CASE
            WHEN po.modality = 'direct'::text AND b.base_cost IS NOT NULL THEN b.base_cost + COALESCE(a.additions, 0::numeric)
            ELSE NULL::numeric
        END AS total_cost,
        CASE
            WHEN po.modality = 'direct'::text AND b.base_cost IS NOT NULL THEN (b.base_cost + COALESCE(a.additions, 0::numeric)) / l.received_qty
            ELSE NULL::numeric
        END AS unit_cost,
        CASE
            WHEN po.modality = 'direct'::text AND b.base_cost IS NOT NULL THEN round((b.base_cost + COALESCE(a.additions, 0::numeric)) * l.on_hand_qty / l.received_qty, 2)
            ELSE NULL::numeric
        END AS stock_value
   FROM stock_lots l
     JOIN purchase_lines pl ON pl.organization_id = l.organization_id AND pl.id = l.purchase_line_id
     JOIN purchase_orders po ON po.organization_id = pl.organization_id AND po.id = pl.purchase_id
     LEFT JOIN LATERAL ( SELECT x.gross_amount AS base_cost
           FROM producer_settlement_lines x
             JOIN producer_settlements s ON s.organization_id = x.organization_id AND s.id = x.settlement_id
          WHERE x.organization_id = l.organization_id AND x.lot_id = l.id AND x.source_kind = 'receipt'::text AND NOT x.released AND s.status = 'approved'::text) b ON true
     LEFT JOIN LATERAL ( SELECT sum(a_1.amount) AS additions
           FROM lot_cost_additions a_1
          WHERE a_1.organization_id = l.organization_id AND a_1.lot_id = l.id AND a_1.status = 'approved'::text) a ON true
  WHERE private.has_role(l.organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text])
union all select l.organization_id,l.id,l.lot_code,l.branch_id,l.product_id,l.presentation_id,null::uuid,'direct'::text,l.opening_currency_code,l.received_qty,l.on_hand_qty,l.reserved_qty,l.received_kg,l.on_hand_kg,'valued'::text,r.amount::numeric(24,2),0::numeric,r.amount::numeric,r.amount/l.received_qty,round(r.amount*l.on_hand_qty/l.received_qty,2)
from public.stock_lots l join public.opening_rows r on r.organization_id=l.organization_id and r.batch_id=l.opening_batch_id and r.row_no=l.opening_row_no
where private.has_role(l.organization_id,array['owner','admin','accountant']);
create or replace view public.inventory_accounting_candidates with(security_invoker=true) as  WITH base AS (
         SELECT l.organization_id,
            l.id AS lot_id,
            l.received_qty,
            s.id AS settlement_id,
            s.business_date,
            s.currency_code,
            x.gross_amount,
            s.adjustments_amount,
            l.lot_code
           FROM stock_lots l
             JOIN producer_settlement_lines x ON x.organization_id = l.organization_id AND x.lot_id = l.id AND x.source_kind = 'receipt'::text AND NOT x.released
             JOIN producer_settlements s ON s.organization_id = x.organization_id AND s.id = x.settlement_id AND s.status = 'approved'::text AND s.modality = 'direct'::text
          WHERE private.has_role(l.organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text])
          union all
          select l.organization_id,l.id,l.received_qty,null::uuid,b.cutoff_date,l.opening_currency_code,r.amount::numeric(24,2),0::numeric(24,2),l.lot_code
          from public.stock_lots l join public.opening_rows r on r.organization_id=l.organization_id and r.batch_id=l.opening_batch_id and r.row_no=l.opening_row_no
          join public.opening_batches b on b.organization_id=r.organization_id and b.id=r.batch_id
          where b.status='applied' and private.has_role(l.organization_id,array['owner','admin','accountant'])
        ), candidates AS (
         SELECT b.organization_id,
            b.lot_id,
            b.settlement_id,
            'inventory_capital'::text AS source_kind,
            b.lot_id AS source_id,
            b.received_qty AS quantity,
            b.gross_amount AS base_cost,
            b.business_date,
            b.currency_code,
            b.adjustments_amount,
            b.lot_code
           FROM base b
        UNION ALL
         SELECT b.organization_id,
            b.lot_id,
            b.settlement_id,
            'inventory_sale'::text,
            i.id,
            d.accepted_qty,
            b.gross_amount,
            GREATEST(b.business_date, (d.recorded_at AT TIME ZONE o.timezone)::date) AS "greatest",
            b.currency_code,
            b.adjustments_amount,
            b.lot_code
           FROM base b
             JOIN dispatch_items i ON i.organization_id = b.organization_id AND i.lot_id = b.lot_id
             JOIN delivery_results d ON d.organization_id = i.organization_id AND d.item_id = i.id
             JOIN dispatches t ON t.organization_id = i.organization_id AND t.id = i.dispatch_id AND (t.status = ANY (ARRAY['delivered'::text, 'delivered_with_exceptions'::text]))
             JOIN organizations o ON o.id = b.organization_id
          WHERE d.accepted_qty > 0::numeric
        UNION ALL
         SELECT b.organization_id,
            b.lot_id,
            b.settlement_id,
            'inventory_loss'::text,
            c_1.id,
            c_1.quantity,
            b.gross_amount,
            GREATEST(b.business_date, (c_1.reviewed_at AT TIME ZONE o.timezone)::date) AS "greatest",
            b.currency_code,
            b.adjustments_amount,
            b.lot_code
           FROM base b
             JOIN stock_corrections c_1 ON c_1.organization_id = b.organization_id AND c_1.lot_id = b.lot_id AND c_1.status = 'approved'::text AND (c_1.kind = ANY (ARRAY['warehouse_loss'::text, 'delivery_loss'::text]))
             JOIN organizations o ON o.id = b.organization_id
        )
 SELECT organization_id,
    lot_id,
    settlement_id,
    source_kind,
    source_id,
    quantity,
    base_cost,
    business_date,
    currency_code,
    adjustments_amount,
    lot_code,
        CASE
            WHEN adjustments_amount <> 0::numeric THEN 'settlement_adjustments'::text
            WHEN source_kind = 'inventory_capital'::text AND settlement_id IS NOT NULL AND NOT (EXISTS ( SELECT 1
               FROM ledger_vouchers v
              WHERE v.organization_id = c.organization_id AND v.source_kind = 'producer'::text AND v.source_id = c.settlement_id AND v.status = 'posted'::text)) AND base_cost > 0::numeric THEN 'producer_not_posted'::text
            WHEN source_kind <> 'inventory_capital'::text AND NOT (EXISTS ( SELECT 1
               FROM inventory_ledger_sources x
                 LEFT JOIN ledger_vouchers v ON v.organization_id = x.organization_id AND v.id = x.voucher_id
              WHERE x.organization_id = c.organization_id AND x.lot_id = c.lot_id AND x.source_kind = 'inventory_capital'::text AND (x.amount = 0::numeric OR v.status = 'posted'::text))) THEN 'capital_not_posted'::text
            ELSE 'ready'::text
        END AS readiness
   FROM candidates c
  WHERE NOT (EXISTS ( SELECT 1
           FROM inventory_ledger_sources x
             LEFT JOIN ledger_vouchers v ON v.organization_id = x.organization_id AND v.id = x.voucher_id
          WHERE x.organization_id = c.organization_id AND x.source_kind = c.source_kind AND
                CASE c.source_kind
                    WHEN 'inventory_capital'::text THEN x.lot_id
                    WHEN 'inventory_sale'::text THEN x.dispatch_item_id
                    ELSE x.correction_id
                END = c.source_id AND (x.amount = 0::numeric OR (v.status = ANY (ARRAY['draft'::text, 'posted'::text])))));
create or replace view public.business_document_candidates with(security_invoker=true) as  SELECT d.organization_id,
    d.source_kind,
    d.source_id,
    d.party_id,
    d.business_date,
    d.currency_code,
    d.label,
        CASE
            WHEN d.source_kind = 'commission'::text THEN d.commission_amount
            WHEN d.source_kind = 'transport'::text THEN d.net_amount
            ELSE d.gross_amount
        END AS base_amount,
        CASE
            WHEN d.source_kind = 'commission'::text THEN 'commission_invoice'::text
            WHEN d.source_kind = 'receivable'::text THEN 'sale_invoice'::text
            WHEN q.document_route = 'review_support_document'::text THEN 'support_document'::text
            WHEN q.document_route = 'review_supplier_invoice'::text THEN 'supplier_invoice'::text
            ELSE NULL::text
        END AS document_kind,
        CASE
            WHEN q.document_route = 'review_profile'::text THEN 'review_profile'::text
            ELSE 'ready'::text
        END AS readiness
   FROM tax_source_documents d
     JOIN tax_document_review_queue q ON q.organization_id = d.organization_id AND q.source_kind = d.source_kind AND q.source_id = d.source_id
  WHERE d.currency_code = 'COP'::bpchar AND private.has_role(d.organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text]) AND (d.source_kind <> 'receivable'::text OR (EXISTS ( SELECT 1
           FROM customer_receivables r
             JOIN dispatch_items i ON i.organization_id = r.organization_id AND i.id = r.dispatch_item_id
             JOIN stock_lots l ON l.organization_id = i.organization_id AND l.id = i.lot_id
             LEFT JOIN purchase_lines p ON p.organization_id = l.organization_id AND p.id = l.purchase_line_id
             LEFT JOIN purchase_orders o ON o.organization_id = p.organization_id AND o.id = p.purchase_id
          WHERE r.organization_id = d.organization_id AND r.id = d.source_id AND (o.modality = 'direct'::text OR l.opening_batch_id IS NOT NULL)))) AND (d.source_kind <> 'producer'::text OR (EXISTS ( SELECT 1
           FROM producer_settlements s
          WHERE s.organization_id = d.organization_id AND s.id = d.source_id AND s.modality = 'direct'::text AND s.adjustments_amount = 0::numeric))) AND
        CASE
            WHEN d.source_kind = 'commission'::text THEN d.commission_amount
            WHEN d.source_kind = 'transport'::text THEN d.net_amount
            ELSE d.gross_amount
        END > 0::numeric AND NOT (EXISTS ( SELECT 1
           FROM business_documents b
          WHERE b.organization_id = d.organization_id AND b.source_kind = d.source_kind AND b.source_id = d.source_id AND b.status <> 'rejected'::text));
CREATE OR REPLACE FUNCTION private.ledger_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; result jsonb; rid uuid; acct uuid; parent uuid; branch uuid; center uuid;
 currency char(3); tz text; today date; day date; period public.ledger_periods%rowtype; v public.ledger_vouchers%rowtype; account_row public.ledger_accounts%rowtype;
 source_kind_value text; source_key uuid; description_value text; purpose_value text; class_value text; line jsonb; dr numeric; cr numeric; total_d numeric; total_c numeric;
 party uuid; counterpart uuid; cash_ledger uuid; n bigint; note text; m record; source_row record; transfer_kind text; amount_value numeric; advance_value numeric; payment_kind text; mode_value text; source_currency char(3); inv record; cap public.inventory_ledger_sources%rowtype; consumed_qty numeric; consumed_amount numeric; inventory_source boolean:=false;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>131072 then raise exception 'invalid command' using errcode='22023';end if;
 if act not in ('ledger.account','ledger.center','ledger.period','ledger.rule','ledger.cash_map','ledger.manual','ledger.source','ledger.reverse','ledger.post','ledger.reject','ledger.close') then raise exception 'unsupported ledger command' using errcode='22023';end if;
 select currency_code,timezone,(now() at time zone timezone)::date into currency,tz,today from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 if act in ('ledger.account','ledger.center','ledger.period','ledger.rule','ledger.cash_map','ledger.close') and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;

 if act='ledger.account' then
  parent:=(p->>'parent_id')::uuid;class_value:=p->>'account_class';
  if parent is not null and not exists(select 1 from public.ledger_accounts where organization_id=org and id=parent and not is_postable and active and account_class=class_value) then raise exception 'invalid parent ledger account';end if;
  insert into public.ledger_accounts(organization_id,parent_id,code,name,account_class,normal_side,is_postable,created_by)
  values(org,parent,upper(trim(p->>'code')),trim(p->>'name'),class_value,p->>'normal_side',(p->>'is_postable')::boolean,actor) returning id into rid;
 elsif act='ledger.center' then
  branch:=(p->>'branch_id')::uuid;
  if branch is not null and not exists(select 1 from public.branches where organization_id=org and id=branch and active) then raise exception 'invalid branch';end if;
  insert into public.cost_centers(organization_id,branch_id,code,name,created_by) values(org,branch,upper(trim(p->>'code')),trim(p->>'name'),actor) returning id into rid;
 elsif act='ledger.period' then
  day:=(p->>'month_start')::date;
  if exists(select 1 from public.ledger_periods where organization_id=org and status='closed' and month_start>=day) then raise exception 'historical period already locked';end if;
  insert into public.ledger_periods(organization_id,month_start,created_by) values(org,day,actor) returning id into rid;
 elsif act in ('ledger.rule','ledger.cash_map') then
  acct:=(p->>'account_id')::uuid;
  select * into strict account_row from public.ledger_accounts where organization_id=org and id=acct and active and is_postable;
  if exists(select 1 from public.ledger_lines where organization_id=org and account_id=acct) then raise exception 'mapping requires unused account';end if;
  if act='ledger.rule' then
   purpose_value:=p->>'purpose';
   class_value:=case purpose_value when 'opening_equity' then 'equity' when 'customer_ar' then 'asset' when 'direct_sales' then 'income' when 'consignment_clearing' then 'liability' when 'purchase_clearing' then 'asset' when 'producer_ap' then 'liability' when 'producer_advance' then 'asset' when 'transport_ap' then 'liability' when 'transport_advance' then 'asset' when 'transport_expense' then 'expense' when 'inventory_asset' then 'asset' when 'cost_of_sales' then 'cost' when 'inventory_loss' then 'expense' when 'commission_income' then 'income' when 'income_withholding_ap' then 'liability' when 'ica_withholding_ap' then 'liability' when 'potato_levy_ap' then 'liability' end;
   if class_value is null or account_row.account_class<>class_value then raise exception 'ledger mapping class mismatch';end if;
   if exists(select 1 from public.ledger_cash_maps where organization_id=org and account_id=acct) then raise exception 'cash ledger account already mapped';end if;
   if exists(select 1 from public.ledger_rules where organization_id=org and account_id=acct and purpose<>purpose_value) then raise exception 'ledger account already assigned';end if;
   insert into public.ledger_rules(organization_id,purpose,account_id,created_by) values(org,purpose_value,acct,actor);
  else
   if account_row.account_class<>'asset' or account_row.normal_side<>'debit' then raise exception 'cash mapping requires debit asset';end if;
   if exists(select 1 from public.ledger_rules where organization_id=org and account_id=acct) then raise exception 'ledger account already assigned';end if;
   if not exists(select 1 from public.cash_accounts where organization_id=org and id=(p->>'cash_account_id')::uuid and currency_code=currency) then raise exception 'invalid cash account';end if;
   insert into public.ledger_cash_maps(organization_id,cash_account_id,account_id,created_by) values(org,(p->>'cash_account_id')::uuid,acct,actor);
  end if;rid:=acct;
 elsif act in ('ledger.manual','ledger.source','ledger.reverse') then
  day:=(p->>'business_date')::date;source_kind_value:='manual';description_value:=trim(p->>'description');
  if act='ledger.source' then
   source_kind_value:=p->>'source_kind';source_key:=(p->>'source_id')::uuid;
   if source_kind_value in ('inventory_capital','inventory_sale','inventory_loss') then
    select c.* into strict inv from public.inventory_accounting_candidates c where c.organization_id=org and c.source_kind=source_kind_value and c.source_id=source_key;
    if inv.readiness<>'ready' then raise exception 'inventory source prerequisites not met: %',inv.readiness;end if;
    inventory_source:=true;day:=inv.business_date;source_currency:=inv.currency_code;description_value:='Inventario: '||inv.lot_code||' · '||source_kind_value;
    if source_kind_value='inventory_capital' then amount_value:=inv.base_cost;
    else
     select x.* into strict cap from public.inventory_ledger_sources x left join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and x.lot_id=inv.lot_id and x.source_kind='inventory_capital' and (x.amount=0 or v2.status='posted');
     if exists(select 1 from public.inventory_ledger_sources x join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and x.lot_id=inv.lot_id and v2.status='draft') then raise exception 'review pending inventory voucher first';end if;
     select coalesce(sum(x.quantity),0),coalesce(sum(x.amount),0) into consumed_qty,consumed_amount from public.inventory_ledger_sources x left join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and x.lot_id=inv.lot_id and x.source_kind<>'inventory_capital' and (x.amount=0 or v2.status='posted');
     if consumed_qty+inv.quantity>cap.quantity then raise exception 'inventory cost quantity exceeds capitalization';end if;
     amount_value:=round(cap.amount*(consumed_qty+inv.quantity)/cap.quantity,2)-consumed_amount;
     if amount_value<0 then raise exception 'inventory cost allocation inconsistent';end if;
    end if;
   elsif source_kind_value='treasury' then
    select e.business_date,e.currency_code,e.amount,e.kind,e.external_reference,e.producer_payment_id,e.transport_cash_id into strict source_row from public.treasury_events e where e.organization_id=org and e.id=source_key;
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.amount;transfer_kind:=source_row.kind;description_value:='Tesorería: '||source_row.external_reference;
   elsif source_kind_value='receivable' then
    select r.business_date,r.currency_code,r.gross_amount,r.customer_id,case when l.opening_batch_id is not null then 'direct' else po.modality end as modality into strict source_row from public.customer_receivables r join public.dispatch_items di on di.organization_id=r.organization_id and di.id=r.dispatch_item_id join public.stock_lots l on l.organization_id=di.organization_id and l.id=di.lot_id left join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where r.organization_id=org and r.id=source_key and r.status='approved';
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.gross_amount;party:=source_row.customer_id;mode_value:=source_row.modality;description_value:='Reconocimiento cartera: '||source_key::text;
   elsif source_kind_value='producer' then
    select s.business_date,s.currency_code,s.net_amount,s.supplier_id,s.modality into strict source_row from public.producer_settlements s where s.organization_id=org and s.id=source_key and s.status='approved';
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.net_amount;party:=source_row.supplier_id;mode_value:=source_row.modality;description_value:='Liquidación productor: '||source_key::text;
   elsif source_kind_value='advance_application' then
    select (a.created_at at time zone tz)::date as day_value,s.currency_code,a.amount,s.supplier_id into strict source_row from public.advance_allocations a join public.producer_settlements s on s.organization_id=a.organization_id and s.id=a.settlement_id where a.organization_id=org and a.id=source_key;
    day:=source_row.day_value;source_currency:=source_row.currency_code;amount_value:=source_row.amount;party:=source_row.supplier_id;description_value:='Aplicación anticipo productor: '||source_key::text;
   elsif source_kind_value='fiscal_obligation' then
    select f.business_date,f.currency_code,f.amount,f.authority_party_id,f.tax_kind,s.supplier_id into strict source_row from public.fiscal_obligations f join public.producer_settlements s on s.organization_id=f.organization_id and s.id=f.settlement_id where f.organization_id=org and f.id=source_key and f.status='approved';
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.amount;description_value:='Retención o cuota: '||source_key::text;
   elsif source_kind_value='commission_income' then
    select s.business_date,s.currency_code,s.commission_amount,s.supplier_id into strict source_row from public.producer_settlements s where s.organization_id=org and s.id=source_key and s.status='approved' and s.modality<>'direct';
    if not exists(select 1 from public.ledger_vouchers v2 where v2.organization_id=org and v2.source_kind='producer' and v2.source_id=source_key and v2.status='posted') and exists(select 1 from public.producer_settlements s where s.organization_id=org and s.id=source_key and s.net_amount>0) then raise exception 'producer voucher required';end if;
    if exists(select 1 from public.producer_settlement_lines x where x.organization_id=org and x.settlement_id=source_key and not exists(select 1 from public.customer_receivables r join public.ledger_vouchers v2 on v2.organization_id=r.organization_id and v2.source_kind='receivable' and v2.source_id=r.id and v2.status='posted' where r.organization_id=org and r.dispatch_item_id=x.dispatch_item_id and r.status='approved')) then raise exception 'receivable vouchers required';end if;
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.commission_amount;party:=source_row.supplier_id;description_value:='Ingreso por comisión: '||source_key::text;
   elsif source_kind_value='transport' then
    select (c.approved_at at time zone tz)::date as day_value,c.currency_code,c.final_amount,c.beneficiary_id into strict source_row from public.transport_contracts c where c.organization_id=org and c.id=source_key and c.status='settled';
    day:=source_row.day_value;source_currency:=source_row.currency_code;amount_value:=source_row.final_amount;party:=source_row.beneficiary_id;description_value:='Liquidación transporte: '||source_key::text;
   else raise exception 'unsupported ledger source';end if;
   if source_currency<>currency then raise exception 'ledger currency mismatch';end if;
   if amount_value is null or amount_value<0 or (amount_value=0 and not inventory_source) then raise exception 'zero amount source not postable';end if;
  elsif act='ledger.reverse' then
   source_kind_value:='reversal';
   select * into strict v from public.ledger_vouchers where organization_id=org and id=(p->>'id')::uuid and status='posted' and source_kind='manual';
   if day<v.business_date then raise exception 'invalid reversal date';end if;
   if length(coalesce(description_value,''))<3 then raise exception 'reversal reason required';end if;
  end if;
  if day is null or day>today then raise exception 'invalid accounting date';end if;
  select * into strict period from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day)::date and status='open';
  if inventory_source and amount_value=0 then
   insert into public.inventory_ledger_sources(organization_id,lot_id,settlement_id,dispatch_item_id,correction_id,source_kind,quantity,amount,business_date,currency_code,created_by)
   values(org,inv.lot_id,inv.settlement_id,case when source_kind_value='inventory_sale' then source_key end,case when source_kind_value='inventory_loss' then source_key end,source_kind_value,inv.quantity,0,day,currency,actor) returning id into rid;
   result:=jsonb_build_object('id',rid,'zero_cost',true);
   insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);return result;
  end if;
  insert into public.ledger_vouchers(organization_id,period_id,business_date,currency_code,description,source_kind,source_id,reverse_of,created_by)
  values(org,period.id,day,currency,description_value,source_kind_value,source_key,case when act='ledger.reverse' then v.id end,actor) returning id into rid;
  if inventory_source then
   insert into public.inventory_ledger_sources(organization_id,lot_id,settlement_id,dispatch_item_id,correction_id,source_kind,quantity,amount,business_date,currency_code,voucher_id,created_by)
   values(org,inv.lot_id,inv.settlement_id,case when source_kind_value='inventory_sale' then source_key end,case when source_kind_value='inventory_loss' then source_key end,source_kind_value,inv.quantity,amount_value,day,currency,rid,actor);
   if source_kind_value='inventory_capital' then
    perform private.ledger_add(org,rid,private.ledger_rule(org,'inventory_asset'),amount_value,0);
    perform private.ledger_add(org,rid,private.ledger_rule(org,case when inv.settlement_id is null then 'opening_equity' else 'purchase_clearing' end),0,amount_value);
   else
    perform private.ledger_add(org,rid,private.ledger_rule(org,case when source_kind_value='inventory_sale' then 'cost_of_sales' else 'inventory_loss' end),amount_value,0);
    perform private.ledger_add(org,rid,private.ledger_rule(org,'inventory_asset'),0,amount_value);
   end if;
  elsif act='ledger.manual' then
   if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 2 and 100 then raise exception '2 to 100 ledger lines required';end if;
   for line in select value from jsonb_array_elements(p->'lines') loop
    dr:=private.ledger_money(coalesce(line->>'debit','0'));cr:=private.ledger_money(coalesce(line->>'credit','0'));
    if (dr=0 and cr=0) or (dr>0 and cr>0) then raise exception 'one side per ledger line required';end if;
    acct:=(line->>'account_id')::uuid;
    if exists(select 1 from public.ledger_cash_maps where organization_id=org and account_id=acct) or exists(select 1 from public.ledger_rules where organization_id=org and account_id=acct and purpose in ('customer_ar','producer_ap','producer_advance','transport_ap','transport_advance','inventory_asset','cost_of_sales','inventory_loss','commission_income','income_withholding_ap','ica_withholding_ap','potato_levy_ap')) then raise exception 'manual posting to controlled account forbidden';end if;
    perform private.ledger_add(org,rid,acct,dr,cr,(line->>'party_id')::uuid,(line->>'cost_center_id')::uuid,nullif(trim(line->>'memo'),''));
   end loop;
  elsif act='ledger.reverse' then
   for m in select * from public.ledger_lines where organization_id=org and voucher_id=v.id order by line_no loop
    perform private.ledger_add(org,rid,m.account_id,m.credit,m.debit,m.party_id,m.cost_center_id,'Reversión');
   end loop;
  elsif source_kind_value='treasury' then
   for m in select x.*,a.account_id as ledger_id from public.cash_movements x left join public.ledger_cash_maps a on a.organization_id=x.organization_id and a.cash_account_id=x.account_id where x.organization_id=org and x.event_id=source_key order by x.id loop
    if m.ledger_id is null then raise exception 'missing cash ledger mapping';end if;
    perform private.ledger_add(org,rid,m.ledger_id,case when m.direction='in' then m.amount else 0 end,case when m.direction='out' then m.amount else 0 end);
   end loop;
   if transfer_kind='opening' then perform private.ledger_add(org,rid,private.ledger_rule(org,'opening_equity'),0,amount_value);
   elsif transfer_kind='customer_receipt' then
    for m in select a.amount,r.customer_id from public.receipt_allocations a join public.customer_receivables r on r.organization_id=a.organization_id and r.id=a.receivable_id where a.organization_id=org and a.event_id=source_key loop
     perform private.ledger_add(org,rid,private.ledger_rule(org,'customer_ar'),0,m.amount,m.customer_id);
    end loop;
   elsif transfer_kind='producer_advance' then
    select supplier_id into strict party from public.producer_advances where organization_id=org and event_id=source_key;
    perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_advance'),amount_value,0,party);
   elsif transfer_kind='advance_refund' then
    select a.supplier_id into strict party from public.advance_allocations x join public.producer_advances a on a.organization_id=x.organization_id and a.id=x.advance_id where x.organization_id=org and x.refund_event_id=source_key;
    perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_advance'),0,amount_value,party);
   elsif transfer_kind='producer_payment' then
    select s.supplier_id into strict party from public.producer_payments x join public.producer_settlements s on s.organization_id=x.organization_id and s.id=x.settlement_id where x.organization_id=org and x.id=source_row.producer_payment_id;
    perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_ap'),amount_value,0,party);
   elsif transfer_kind='transport_cash' then
    select x.kind,c.beneficiary_id into strict payment_kind,party from public.transport_cash_entries x join public.transport_contracts c on c.organization_id=x.organization_id and c.id=x.contract_id where x.organization_id=org and x.id=source_row.transport_cash_id;
    if payment_kind='advance' then perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_advance'),amount_value,0,party);
    elsif payment_kind='refund' then perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_advance'),0,amount_value,party);
    else perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_ap'),amount_value,0,party);end if;
   elsif transfer_kind='fiscal_remittance' then
    select f.tax_kind,f.authority_party_id into strict payment_kind,party from public.fiscal_remittances x join public.fiscal_obligations f on f.organization_id=x.organization_id and f.id=x.obligation_id where x.organization_id=org and x.event_id=source_key;
    perform private.ledger_add(org,rid,private.ledger_rule(org,payment_kind||'_ap'),amount_value,0,party);
   elsif transfer_kind<>'transfer' then raise exception 'unsupported treasury source';end if;
  elsif source_kind_value='receivable' then
   perform private.ledger_add(org,rid,private.ledger_rule(org,'customer_ar'),amount_value,0,party);
   perform private.ledger_add(org,rid,private.ledger_rule(org,case when mode_value='direct' then 'direct_sales' else 'consignment_clearing' end),0,amount_value);
  elsif source_kind_value='producer' then
   perform private.ledger_add(org,rid,private.ledger_rule(org,case when mode_value='direct' then 'purchase_clearing' else 'consignment_clearing' end),amount_value,0);
   perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_ap'),0,amount_value,party);
  elsif source_kind_value='advance_application' then
   perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_ap'),amount_value,0,party);
   perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_advance'),0,amount_value,party);
  elsif source_kind_value='fiscal_obligation' then
   perform private.ledger_add(org,rid,private.ledger_rule(org,'producer_ap'),amount_value,0,source_row.supplier_id);
   perform private.ledger_add(org,rid,private.ledger_rule(org,source_row.tax_kind||'_ap'),0,amount_value,source_row.authority_party_id);
  elsif source_kind_value='commission_income' then
   perform private.ledger_add(org,rid,private.ledger_rule(org,'consignment_clearing'),amount_value,0);
   perform private.ledger_add(org,rid,private.ledger_rule(org,'commission_income'),0,amount_value,party);
  elsif source_kind_value='transport' then
   select least(amount_value,coalesce(sum(x.amount) filter(where x.kind='advance'),0)) into advance_value from public.transport_cash_entries x where x.organization_id=org and x.contract_id=source_key;
   perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_expense'),amount_value,0,party);
   perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_ap'),0,amount_value-advance_value,party);
   if advance_value>0 then perform private.ledger_add(org,rid,private.ledger_rule(org,'transport_advance'),0,advance_value,party);end if;
  end if;
  select coalesce(sum(debit),0),coalesce(sum(credit),0) into total_d,total_c from public.ledger_lines where organization_id=org and voucher_id=rid;
  if total_d<=0 or total_d<>total_c then raise exception 'voucher is not balanced';end if;
 elsif act in ('ledger.post','ledger.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict v from public.ledger_vouchers where organization_id=org and id=rid and status='draft' for update;
  if v.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='ledger.post' then
   if exists(select 1 from public.ledger_lines l join public.ledger_accounts a on a.organization_id=l.organization_id and a.id=l.account_id where l.organization_id=org and l.voucher_id=rid and (not a.active or not a.is_postable)) then raise exception 'account not postable';end if;
   select coalesce(max(voucher_no),0)+1 into n from public.ledger_vouchers where organization_id=org;
   update public.ledger_vouchers set status='posted',voucher_no=n,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
  else
   if length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
   update public.ledger_vouchers set status='rejected',reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
  end if;
 else
  rid:=(p->>'id')::uuid;note:=nullif(trim(p->>'reason'),'');
  select * into strict period from public.ledger_periods where organization_id=org and id=rid and status='open' for update;
  if exists(select 1 from public.ledger_periods where organization_id=org and month_start<period.month_start and status='open') then raise exception 'earlier accounting period remains open';end if;
  if period.month_start+interval '1 month'>today then raise exception 'period has not ended';end if;
  if length(coalesce(note,''))<3 then raise exception 'closure reason required';end if;
  if exists(select 1 from public.ledger_vouchers where organization_id=org and period_id=rid and status='draft') then raise exception 'period contains draft vouchers';end if;
  -- Closure requires all recognized source events to have posted vouchers, including earlier periods.
  if exists(
   select 1 from (
    select 'treasury' as k,e.id as sid,e.business_date as day_value from public.treasury_events e where e.organization_id=org
    union all select 'receivable',r.id,r.business_date from public.customer_receivables r where r.organization_id=org and r.status='approved' and r.gross_amount>0
    union all select 'producer',s.id,s.business_date from public.producer_settlements s where s.organization_id=org and s.status='approved' and s.net_amount>0
    union all select 'advance_application',a.id,(a.created_at at time zone tz)::date from public.advance_allocations a where a.organization_id=org and a.settlement_id is not null
    union all select 'transport',c.id,(c.approved_at at time zone tz)::date from public.transport_contracts c where c.organization_id=org and c.status='settled' and c.final_amount>0
   ) q where q.day_value<period.month_start+interval '1 month' and not exists(select 1 from public.ledger_vouchers v2 where v2.organization_id=org and v2.source_kind=q.k and v2.source_id=q.sid and v2.status='posted')
  ) then raise exception 'unposted accounting sources exist';end if;
  if exists(select 1 from public.inventory_accounting_candidates c where c.organization_id=org and c.business_date<period.month_start+interval '1 month') then raise exception 'unposted inventory sources exist';end if;
  if exists(select 1 from public.producer_settlements s where s.organization_id=org and s.status='approved' and s.modality<>'direct' and s.commission_amount>0 and s.business_date<period.month_start+interval '1 month' and not exists(select 1 from public.ledger_vouchers v2 where v2.organization_id=org and v2.source_kind='commission_income' and v2.source_id=s.id and v2.status='posted')) then raise exception 'unposted commission sources exist';end if;
  if exists(select 1 from public.fiscal_obligations f where f.organization_id=org and f.business_date<period.month_start+interval '1 month' and (f.status='draft' or (f.status='approved' and not exists(select 1 from public.ledger_vouchers v2 where v2.organization_id=org and v2.source_kind='fiscal_obligation' and v2.source_id=f.id and v2.status='posted')))) then raise exception 'unposted fiscal obligations exist';end if;
  if exists(select 1 from public.unposted_financial_cash where organization_id=org and business_date<period.month_start+interval '1 month') then raise exception 'unposted treasury payments exist';end if;
  update public.ledger_periods set status='closed',closed_by=actor,closed_at=now(),close_note=note where organization_id=org and id=rid;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $function$;
create function private.guard_opening_lot_movement() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.kind<>'receipt' and exists(select 1 from public.stock_lots l where l.organization_id=new.organization_id and l.id=new.lot_id and l.opening_batch_id is not null) and not exists(select 1 from public.inventory_ledger_sources s join public.ledger_vouchers v on v.organization_id=s.organization_id and v.id=s.voucher_id where s.organization_id=new.organization_id and s.lot_id=new.lot_id and s.source_kind='inventory_capital' and v.status='posted') then raise exception 'opening inventory capitalization not posted' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_opening_lot_movement() from public,anon,authenticated;
create trigger guard_opening_lot_movement before insert on public.stock_movements for each row execute function private.guard_opening_lot_movement();
create function private.opening_inventory_apply(org uuid,req uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.opening_batches%rowtype;r public.opening_rows%rowtype;today date;currency char(3);lot_key uuid;unit_value text;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or (p-array['id','revision','note'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid opening inventory request' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date,currency_code into strict today,currency from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>'opening.inventory' or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<10 then raise exception 'opening note required' using errcode='22023';end if;
 select * into strict b from public.opening_batches where organization_id=org and id=(p->>'id')::uuid for update;
 if b.kind<>'inventory' or b.status<>'reviewed' or b.revision<>(p->>'revision')::int then raise exception 'reviewed inventory opening required' using errcode='22023';end if;
 if b.created_by=actor then raise exception 'independent opening reviewer required' using errcode='42501';end if;
 if b.cutoff_date>today or not exists(select 1 from public.company_setup_profiles where organization_id=org and migration_mode='legacy_import' and intended_start=b.cutoff_date+1) then raise exception 'opening cutoff changed' using errcode='22023';end if;
 for r in select * from public.opening_rows where organization_id=org and batch_id=b.id order by row_no loop
  if not exists(select 1 from public.branches where organization_id=org and id=r.branch_id and active) then raise exception 'opening branch unavailable' using errcode='22023';end if;
  select s.unit into strict unit_value from public.presentations s join public.products v on v.organization_id=s.organization_id and v.id=s.product_id where s.organization_id=org and s.id=r.presentation_id and s.product_id=r.product_id and s.active and v.active;
  if unit_value in ('bag','crate','unit') and r.quantity<>trunc(r.quantity) then raise exception 'opening quantity must be integral' using errcode='22023';end if;
  if (unit_value='kg' and r.quantity<>r.weight_kg) or (unit_value='tonne' and r.quantity*1000<>r.weight_kg) then raise exception 'opening quantity and weight mismatch' using errcode='22023';end if;
  insert into public.stock_lots(organization_id,branch_id,product_id,presentation_id,lot_code,received_qty,received_kg,on_hand_qty,on_hand_kg,origin,opening_batch_id,opening_row_no,opening_currency_code)
  values(org,r.branch_id,r.product_id,r.presentation_id,'OPEN-'||b.id::text||'-'||r.row_no,r.quantity,r.weight_kg,r.quantity,r.weight_kg,'Saldo de apertura: '||r.external_reference,b.id,r.row_no,currency) returning id into lot_key;
  insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id) values(org,lot_key,'receipt',r.quantity,r.weight_kg,lot_key,actor);
 end loop;
 update public.opening_batches set status='applied',applied_by=actor,applied_at=clock_timestamp(),revision=revision+1 where id=b.id;
 for lot_key in select id from public.stock_lots where organization_id=org and opening_batch_id=b.id order by opening_row_no loop
  perform private.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','inventory_capital','source_id',lot_key,'business_date',b.cutoff_date));
 end loop;
 insert into public.opening_events(organization_id,batch_id,kind,actor_id,note) values(org,b.id,'applied',actor,note_value);
 answer:=jsonb_build_object('id',b.id);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'opening.inventory',p,answer);return answer;
end $$;
revoke all on function private.opening_inventory_apply(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.opening_inventory_apply(uuid,uuid,jsonb) to authenticated;
create function public.opening_inventory_apply(org uuid,req uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.opening_inventory_apply(org,req,p)$$;
revoke all on function public.opening_inventory_apply(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.opening_inventory_apply(uuid,uuid,jsonb) to authenticated;
create view public.opening_inventory_status with(security_invoker=true) as
select l.organization_id,l.id lot_id,l.opening_batch_id,l.opening_row_no,l.lot_code,r.external_reference,l.branch_id,l.product_id,l.presentation_id,l.received_qty,l.received_kg,l.on_hand_qty,l.on_hand_kg,r.amount,l.opening_currency_code currency_code,
coalesce(v.status,'missing') accounting_status,v.id voucher_id
from public.stock_lots l join public.opening_rows r on r.organization_id=l.organization_id and r.batch_id=l.opening_batch_id and r.row_no=l.opening_row_no
left join lateral(select v0.id,v0.status from public.ledger_vouchers v0 where v0.organization_id=l.organization_id and v0.source_kind='inventory_capital' and v0.source_id=l.id order by (v0.status<>'rejected') desc,v0.created_at desc,v0.id desc limit 1) v on true
where private.has_role(l.organization_id,array['owner','admin','accountant']);
revoke all on public.opening_inventory_status from public,anon,authenticated;
grant select on public.opening_inventory_status to authenticated;

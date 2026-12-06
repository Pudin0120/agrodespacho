alter table public.ledger_rules drop constraint ledger_rules_purpose_check;
alter table public.ledger_rules add constraint ledger_rules_purpose_check CHECK ((purpose = ANY (ARRAY['opening_equity'::text, 'customer_ar'::text, 'direct_sales'::text, 'consignment_clearing'::text, 'purchase_clearing'::text, 'producer_ap'::text, 'producer_advance'::text, 'transport_ap'::text, 'transport_advance'::text, 'transport_expense'::text, 'inventory_asset'::text, 'cost_of_sales'::text, 'inventory_loss'::text, 'commission_income'::text, 'income_withholding_ap'::text, 'ica_withholding_ap'::text, 'potato_levy_ap'::text, 'sales_vat_ap'::text,'customer_refund_ap'::text])));
alter table public.treasury_events drop constraint treasury_events_kind_check;
alter table public.treasury_events add constraint treasury_events_kind_check CHECK ((kind = ANY (ARRAY['opening'::text, 'transfer'::text, 'customer_receipt'::text, 'producer_advance'::text, 'producer_payment'::text, 'transport_cash'::text, 'advance_refund'::text, 'fiscal_remittance'::text, 'legacy_receipt'::text, 'legacy_payment'::text,'customer_refund'::text])));
alter table public.sales_tax_posting_requests add column refund_amount numeric(24,2) not null default 0 check(refund_amount>=0 and (refund_amount=0 or effect='credit' and refund_amount<=-gross_delta));
create or replace view public.customer_balances with(security_invoker=true) as
select r.organization_id,r.id receivable_id,r.customer_id,r.currency_code,r.due_date,r.status,r.gross_amount,coalesce(x.paid,0::numeric) paid,
case when r.status='approved' then r.gross_amount+coalesce(a.delta,0)-coalesce(x.paid,0) else null::numeric end amount_due
from public.customer_receivables r
left join lateral(select sum(a.amount) paid from public.receipt_allocations a where a.organization_id=r.organization_id and a.receivable_id=r.id)x on true
left join lateral(select sum(a.gross_delta+a.refund_amount) delta from public.sales_tax_posting_requests a join public.ledger_vouchers v on v.organization_id=a.organization_id and v.id=a.voucher_id and v.status='posted' where a.organization_id=r.organization_id and a.receivable_id=r.id)a on true;
CREATE OR REPLACE FUNCTION private.sales_tax_posting_values(org uuid, calc_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare c public.document_fiscal_calculations%rowtype;d public.business_documents%rowtype;o public.business_documents%rowtype;orig public.document_fiscal_calculations%rowtype;b public.customer_balances%rowtype;effect_value text;gd numeric;nd numeric;vd numeric;ar uuid;
begin
 select * into strict c from public.document_fiscal_calculations where organization_id=org and id=calc_id and status='approved';
 select * into strict d from public.business_documents where organization_id=org and id=c.document_id and status='prepared' and document_kind in ('sale_invoice','credit_note','debit_note');
 if d.document_kind='sale_invoice' then o:=d;effect_value:='vat_reclassification';gd:=0;vd:=c.vat_amount;nd:=-vd;
  if vd<=0 then raise exception 'no sales VAT to reclassify' using errcode='22023';end if;
 else
  select * into strict o from public.business_documents where organization_id=org and id=d.original_id and status='prepared' and document_kind='sale_invoice';
  select * into strict orig from public.document_fiscal_calculations where organization_id=org and document_id=o.id and status='approved';
  if c.payload->>'original_calculation_id' is distinct from orig.id::text then raise exception 'fiscal adjustment origin mismatch' using errcode='22023';end if;
  if orig.vat_amount>0 and not exists(select 1 from public.ledger_vouchers v where v.organization_id=org and v.source_kind='sales_tax_adjustment' and v.source_id=orig.id and v.status='posted') then raise exception 'original VAT reclassification must be posted first' using errcode='22023';end if;
  if d.note_direction='decrease' then effect_value:='credit';gd:=-c.commercial_total;nd:=-c.net_amount;vd:=-c.vat_amount;
   if exists(select 1 from public.business_documents n join public.fiscal_note_preparation_order a on a.organization_id=n.organization_id and a.document_id=n.id join public.fiscal_note_preparation_order z on z.organization_id=a.organization_id and z.document_id=d.id where n.organization_id=org and n.original_id=o.id and n.status='prepared' and n.note_direction='decrease' and a.sequence_no<z.sequence_no and not exists(select 1 from public.document_fiscal_calculations k join public.ledger_vouchers v on v.organization_id=k.organization_id and v.source_id=k.id and v.source_kind='sales_tax_adjustment' and v.status='posted' where k.organization_id=org and k.document_id=n.id and k.status='approved')) then raise exception 'post earlier credit adjustments first' using errcode='22023';end if;
  else effect_value:='debit';gd:=c.commercial_total;nd:=c.net_amount;vd:=c.vat_amount;end if;
 end if;
 ar:=o.source_id;
 select * into strict b from public.customer_balances where organization_id=org and receivable_id=ar and status='approved';
 if o.source_kind<>'receivable' or b.gross_amount<>o.base_amount or b.customer_id<>o.party_id or not exists(select 1 from public.ledger_vouchers v join public.ledger_lines l on l.organization_id=v.organization_id and l.voucher_id=v.id join public.ledger_rules r on r.organization_id=l.organization_id and r.account_id=l.account_id and r.purpose='direct_sales' where v.organization_id=org and v.source_kind='receivable' and v.source_id=ar and v.status='posted' and l.credit=o.base_amount) then raise exception 'posted original direct sale required' using errcode='22023';end if;
 if b.amount_due<0 then raise exception 'invalid negative receivable balance' using errcode='22023';end if;
 return jsonb_build_object('receivable_id',ar,'effect',effect_value,'gross_delta',gd,'refund_amount',greatest(0,-(b.amount_due+gd)),'net_delta',nd,'vat_delta',vd,'party_id',b.customer_id,'business_date',d.document_date);
end $function$;
CREATE OR REPLACE FUNCTION private.sales_tax_posting_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;data_value jsonb;rid uuid;calc uuid;ar uuid;party uuid;day_value date;today date;period_key uuid;gd numeric;nd numeric;vd numeric;reason_value text;evidence_value text;answer jsonb;vat_account uuid;refund numeric;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is distinct from 'sales_tax.prepare' or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or (p-array['calculation_id','evidence_reference','reason','confirmed_tax_effect','confirmed_refund_obligation'])<>'{}'::jsonb or p->'confirmed_tax_effect' is distinct from 'true'::jsonb then raise exception 'explicit tax accounting confirmation required' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org and currency_code='COP' for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 reason_value:=private.catalog_text(p->>'reason',500,true);evidence_value:=private.catalog_text(p->>'evidence_reference',300,true);
 if length(reason_value)<5 or length(evidence_value)<5 then raise exception 'tax accounting support required' using errcode='22023';end if;
 calc:=(p->>'calculation_id')::uuid;data_value:=private.sales_tax_posting_values(org,calc);ar:=(data_value->>'receivable_id')::uuid;party:=(data_value->>'party_id')::uuid;day_value:=(data_value->>'business_date')::date;
 gd:=(data_value->>'gross_delta')::numeric;nd:=(data_value->>'net_delta')::numeric;vd:=(data_value->>'vat_delta')::numeric;refund:=(data_value->>'refund_amount')::numeric;
 if refund>0 and p->'confirmed_refund_obligation' is distinct from 'true'::jsonb then raise exception 'credit exceeds unpaid balance; refund workflow required' using errcode='22023';end if;
 select id into strict period_key from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day_value)::date and status='open';
 if day_value>today then raise exception 'invalid tax accounting date' using errcode='22023';end if;
 if vd<>0 then vat_account:=private.ledger_rule(org,'sales_vat_ap');end if;
 insert into public.ledger_vouchers(organization_id,period_id,business_date,currency_code,description,source_kind,source_id,created_by) values(org,period_key,day_value,'COP','Ajuste fiscal de venta: '||calc::text,'sales_tax_adjustment',calc,actor) returning id into rid;
 if gd+refund<>0 then perform private.ledger_add(org,rid,private.ledger_rule(org,'customer_ar'),greatest(gd+refund,0),greatest(-gd-refund,0),party);end if;
 if refund>0 then perform private.ledger_add(org,rid,private.ledger_rule(org,'customer_refund_ap'),0,refund,party);end if;
 if nd<>0 then perform private.ledger_add(org,rid,private.ledger_rule(org,'direct_sales'),greatest(-nd,0),greatest(nd,0));end if;
 if vd<>0 then perform private.ledger_add(org,rid,vat_account,greatest(-vd,0),greatest(vd,0));end if;
 insert into public.sales_tax_posting_requests(organization_id,calculation_id,receivable_id,voucher_id,effect,gross_delta,net_delta,vat_delta,refund_amount,evidence_reference,reason,created_by)
 values(org,calc,ar,rid,data_value->>'effect',gd,nd,vd,refund,evidence_value,reason_value,actor);
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $function$;
CREATE OR REPLACE FUNCTION private.guard_sales_tax_post()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.sales_tax_posting_requests%rowtype;data_value jsonb;
begin
 if new.source_kind='sales_tax_adjustment' and old.status='draft' and new.status='posted' then
  select * into strict a from public.sales_tax_posting_requests where organization_id=new.organization_id and voucher_id=new.id;
  data_value:=private.sales_tax_posting_values(new.organization_id,a.calculation_id);
  if (data_value->>'refund_amount')::numeric<>a.refund_amount then
   if a.refund_amount=0 then raise exception 'credit exceeds unpaid balance; refund workflow required' using errcode='22023';end if;
   raise exception 'refund split changed; reject and prepare again' using errcode='22023';
  end if;
  if (data_value->>'gross_delta')::numeric<>a.gross_delta or (data_value->>'vat_delta')::numeric<>a.vat_delta or (data_value->>'net_delta')::numeric<>a.net_delta or (data_value->>'receivable_id')::uuid<>a.receivable_id then raise exception 'sales tax posting source changed' using errcode='22023';end if;
 end if;
 return new;
end $function$;
CREATE OR REPLACE FUNCTION private.ledger_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; result jsonb; rid uuid; acct uuid; parent uuid; branch uuid; center uuid;
 currency char(3); tz text; today date; day date; period public.ledger_periods%rowtype; v public.ledger_vouchers%rowtype; account_row public.ledger_accounts%rowtype;
 source_kind_value text; source_key uuid; description_value text; purpose_value text; class_value text; line jsonb; dr numeric; cr numeric; total_d numeric; total_c numeric;
 party uuid; counterpart uuid; cash_ledger uuid; n bigint; note text; m record; source_row record; transfer_kind text; amount_value numeric; advance_value numeric; payment_kind text; mode_value text; source_currency char(3); inv record; cap public.inventory_ledger_sources%rowtype; consumed_qty numeric; consumed_amount numeric; inventory_source boolean:=false;capital_root uuid;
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
   class_value:=case purpose_value when 'opening_equity' then 'equity' when 'customer_ar' then 'asset' when 'direct_sales' then 'income' when 'consignment_clearing' then 'liability' when 'purchase_clearing' then 'asset' when 'producer_ap' then 'liability' when 'producer_advance' then 'asset' when 'transport_ap' then 'liability' when 'transport_advance' then 'asset' when 'transport_expense' then 'expense' when 'inventory_asset' then 'asset' when 'cost_of_sales' then 'cost' when 'inventory_loss' then 'expense' when 'commission_income' then 'income' when 'income_withholding_ap' then 'liability' when 'ica_withholding_ap' then 'liability' when 'potato_levy_ap' then 'liability' when 'sales_vat_ap' then 'liability' when 'customer_refund_ap' then 'liability' end;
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
     select coalesce(l.capital_root_id,l.id) into strict capital_root from public.stock_lots l where l.organization_id=org and l.id=inv.lot_id;
     select x.* into strict cap from public.inventory_ledger_sources x left join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and x.lot_id=capital_root and x.source_kind='inventory_capital' and (x.amount=0 or v2.status='posted');
     if exists(select 1 from public.inventory_ledger_sources x join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and exists(select 1 from public.stock_lots sl where sl.organization_id=org and sl.id=x.lot_id and coalesce(sl.capital_root_id,sl.id)=capital_root) and v2.status='draft') then raise exception 'review pending inventory voucher first';end if;
     select coalesce(sum(x.quantity),0),coalesce(sum(x.amount),0) into consumed_qty,consumed_amount from public.inventory_ledger_sources x left join public.ledger_vouchers v2 on v2.organization_id=x.organization_id and v2.id=x.voucher_id where x.organization_id=org and exists(select 1 from public.stock_lots sl where sl.organization_id=org and sl.id=x.lot_id and coalesce(sl.capital_root_id,sl.id)=capital_root) and x.source_kind<>'inventory_capital' and (x.amount=0 or v2.status='posted');
     if consumed_qty+inv.quantity>cap.quantity then raise exception 'inventory cost quantity exceeds capitalization';end if;
     amount_value:=round(cap.amount*(consumed_qty+inv.quantity)/cap.quantity,2)-consumed_amount;
     if amount_value<0 then raise exception 'inventory cost allocation inconsistent';end if;
    end if;
   elsif source_kind_value='treasury' then
    select e.business_date,e.currency_code,e.amount,e.kind,e.external_reference,e.producer_payment_id,e.transport_cash_id into strict source_row from public.treasury_events e where e.organization_id=org and e.id=source_key;
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.amount;transfer_kind:=source_row.kind;description_value:='Tesorería: '||source_row.external_reference;
   elsif source_kind_value='receivable' then
    select r.business_date,r.currency_code,r.gross_amount,r.customer_id,case when l.opening_batch_id is not null or l.capital_root_id is not null then 'direct' else po.modality end as modality into strict source_row from public.customer_receivables r join public.dispatch_items di on di.organization_id=r.organization_id and di.id=r.dispatch_item_id join public.stock_lots l on l.organization_id=di.organization_id and l.id=di.lot_id left join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where r.organization_id=org and r.id=source_key and r.status='approved';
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
    if exists(select 1 from public.ledger_cash_maps where organization_id=org and account_id=acct) or exists(select 1 from public.ledger_rules where organization_id=org and account_id=acct and purpose in ('customer_ar','producer_ap','producer_advance','transport_ap','transport_advance','inventory_asset','cost_of_sales','inventory_loss','commission_income','income_withholding_ap','ica_withholding_ap','potato_levy_ap','sales_vat_ap','customer_refund_ap')) then raise exception 'manual posting to controlled account forbidden';end if;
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
create table public.customer_refund_payments(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,posting_id uuid not null,account_id uuid not null,
 business_date date not null,amount numeric(24,2) not null check(amount>0),external_reference text not null check(length(external_reference) between 3 and 150),evidence_reference text not null check(length(evidence_reference) between 5 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,event_id uuid,voucher_id uuid,
 unique(organization_id,id),unique(organization_id,event_id),unique(organization_id,voucher_id),
 foreign key(organization_id,posting_id) references public.sales_tax_posting_requests(organization_id,id),
 foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id),
 foreign key(organization_id,event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,voucher_id) references public.ledger_vouchers(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='approved')=(event_id is not null and voucher_id is not null))
);
create unique index customer_refund_active_reference on public.customer_refund_payments(organization_id,external_reference) where status<>'rejected';
create index customer_refund_posting_idx on public.customer_refund_payments(organization_id,posting_id);
create index customer_refund_account_idx on public.customer_refund_payments(organization_id,account_id);
create index customer_refund_actor_idx on public.customer_refund_payments(created_by);
create index customer_refund_reviewer_idx on public.customer_refund_payments(reviewed_by);
alter table public.customer_refund_payments enable row level security;
revoke all on public.customer_refund_payments from public,anon,authenticated;
grant select on public.customer_refund_payments to authenticated;
create policy customer_refund_read on public.customer_refund_payments for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger customer_refund_audit after insert or update on public.customer_refund_payments for each row execute function private.audit_change();
create view public.customer_refund_balances with(security_invoker=true) as
select a.organization_id,a.id posting_id,a.receivable_id,r.customer_id,v.business_date,d.internal_reference,r.currency_code,a.refund_amount,
coalesce(p.paid,0) paid,a.refund_amount-coalesce(p.paid,0) amount_due,coalesce(p.pending,0) pending_amount
from public.sales_tax_posting_requests a join public.ledger_vouchers v on v.organization_id=a.organization_id and v.id=a.voucher_id and v.status='posted'
join public.customer_receivables r on r.organization_id=a.organization_id and r.id=a.receivable_id
join public.document_fiscal_calculations c on c.organization_id=a.organization_id and c.id=a.calculation_id
join public.business_documents d on d.organization_id=c.organization_id and d.id=c.document_id
left join lateral(select sum(x.amount) filter(where x.status='approved') paid,sum(x.amount) filter(where x.status='draft') pending from public.customer_refund_payments x where x.organization_id=a.organization_id and x.posting_id=a.id)p on true
where a.refund_amount>0;
revoke all on public.customer_refund_balances from public,anon,authenticated;
grant select on public.customer_refund_balances to authenticated;
create function private.customer_refund_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.customer_refund_balances%rowtype;j public.customer_refund_payments%rowtype;today date;day_value date;aid uuid;pid uuid;rid uuid;amt numeric;ref_value text;ev_value text;note_value text;period_key uuid;cash_ledger uuid;event_key uuid;voucher_key uuid;number_value bigint;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('customer_refund.propose','customer_refund.review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid refund command' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org and currency_code='COP' for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='customer_refund.propose' then
  if (p-array['posting_id','account_id','amount','business_date','external_reference','evidence_reference','payment_confirmed'])<>'{}'::jsonb or p->'payment_confirmed' is distinct from 'true'::jsonb then raise exception 'record actual refund only' using errcode='22023';end if;
  pid:=(p->>'posting_id')::uuid;aid:=(p->>'account_id')::uuid;amt:=private.treasury_amount(p->>'amount');day_value:=(p->>'business_date')::date;
  ref_value:=upper(private.catalog_text(p->>'external_reference',150,true));ev_value:=private.catalog_text(p->>'evidence_reference',300,true);
  select * into strict b from public.customer_refund_balances where organization_id=org and posting_id=pid;
  if day_value<b.business_date or day_value>today or amt>b.amount_due-b.pending_amount or length(ref_value)<3 or length(ev_value)<5 then raise exception 'invalid refund amount date or support' using errcode='22023';end if;
  if not exists(select 1 from public.cash_accounts where organization_id=org and id=aid and currency_code='COP' and active) then raise exception 'invalid refund cash account' using errcode='22023';end if;
  if exists(select 1 from public.treasury_events where organization_id=org and external_reference=ref_value) then raise exception 'refund payment reference already recorded' using errcode='23505';end if;
  insert into public.customer_refund_payments(organization_id,posting_id,account_id,business_date,amount,external_reference,evidence_reference,created_by) values(org,pid,aid,day_value,amt,ref_value,ev_value,actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid refund review' using errcode='22023';end if;
  select * into strict j from public.customer_refund_payments where organization_id=org and id=(p->>'id')::uuid and status='draft';rid:=j.id;
  if j.created_by=actor then raise exception 'independent refund review required' using errcode='42501';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'refund review note required' using errcode='22023';end if;
  if p->>'decision'='approved' then
   select * into strict b from public.customer_refund_balances where organization_id=org and posting_id=j.posting_id;
   if j.amount>b.amount_due then raise exception 'refund exceeds outstanding obligation' using errcode='22023';end if;
   if not exists(select 1 from public.cash_accounts a join public.cash_account_balances x on x.organization_id=a.organization_id and x.account_id=a.id where a.organization_id=org and a.id=j.account_id and a.active and a.currency_code='COP' and x.balance>=j.amount) then raise exception 'insufficient recorded cash for refund' using errcode='22023';end if;
   select id into strict period_key from public.ledger_periods where organization_id=org and month_start=date_trunc('month',j.business_date)::date and status='open';
   select m.account_id into strict cash_ledger from public.ledger_cash_maps m join public.ledger_accounts a on a.organization_id=m.organization_id and a.id=m.account_id and a.active and a.is_postable where m.organization_id=org and m.cash_account_id=j.account_id;
   insert into public.treasury_events(organization_id,kind,currency_code,amount,business_date,external_reference,notes,created_by) values(org,'customer_refund','COP',j.amount,j.business_date,j.external_reference,j.evidence_reference,j.created_by) returning id into event_key;
   insert into public.cash_movements(organization_id,event_id,account_id,direction,amount) values(org,event_key,j.account_id,'out',j.amount);
   insert into public.ledger_vouchers(organization_id,period_id,business_date,currency_code,description,source_kind,source_id,created_by) values(org,period_key,j.business_date,'COP','Devolución a cliente: '||j.external_reference,'treasury',event_key,j.created_by) returning id into voucher_key;
   perform private.ledger_add(org,voucher_key,private.ledger_rule(org,'customer_refund_ap'),j.amount,0,b.customer_id);
   perform private.ledger_add(org,voucher_key,cash_ledger,0,j.amount);
   select coalesce(max(voucher_no),0)+1 into number_value from public.ledger_vouchers where organization_id=org;
   update public.ledger_vouchers set status='posted',voucher_no=number_value,reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where organization_id=org and id=voucher_key;
  end if;
  update public.customer_refund_payments set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value,event_id=event_key,voucher_id=voucher_key where organization_id=org and id=rid;
 end if;
 answer:=jsonb_build_object('id',rid,'event_id',event_key,'voucher_id',voucher_key);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.customer_refund_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.customer_refund_command(uuid,uuid,text,jsonb) to authenticated;
create function public.customer_refund_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.customer_refund_command(org,req,act,p)$$;
revoke all on function public.customer_refund_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.customer_refund_command(uuid,uuid,text,jsonb) to authenticated;

-- Base-cost accounting is intentionally separate from mutable managerial cost estimates.
alter table public.ledger_rules drop constraint ledger_rules_purpose_check;
alter table public.ledger_rules add constraint ledger_rules_purpose_check check(purpose in ('opening_equity','customer_ar','direct_sales','consignment_clearing','purchase_clearing','producer_ap','producer_advance','transport_ap','transport_advance','transport_expense','inventory_asset','cost_of_sales','inventory_loss','commission_income'));
alter table public.ledger_vouchers drop constraint ledger_vouchers_source_kind_check;
alter table public.ledger_vouchers add constraint ledger_vouchers_source_kind_check check(source_kind in ('manual','treasury','receivable','producer','advance_application','transport','reversal','inventory_capital','inventory_sale','inventory_loss','commission_income'));
create table public.inventory_ledger_sources (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 lot_id uuid not null,settlement_id uuid not null,dispatch_item_id uuid,correction_id uuid,
 source_kind text not null check(source_kind in ('inventory_capital','inventory_sale','inventory_loss')),
 quantity numeric(14,3) not null check(quantity>0), amount numeric(24,2) not null check(amount>=0),
 business_date date not null,currency_code char(3) not null,voucher_id uuid,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,voucher_id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id),
 foreign key(organization_id,dispatch_item_id) references public.dispatch_items(organization_id,id),
 foreign key(organization_id,correction_id) references public.stock_corrections(organization_id,id),
 foreign key(organization_id,voucher_id) references public.ledger_vouchers(organization_id,id),
 check((source_kind='inventory_capital' and dispatch_item_id is null and correction_id is null) or (source_kind='inventory_sale' and dispatch_item_id is not null and correction_id is null) or (source_kind='inventory_loss' and correction_id is not null and dispatch_item_id is null))
);
create unique index inventory_capital_once on public.inventory_ledger_sources(organization_id,lot_id) where source_kind='inventory_capital';
create unique index inventory_sale_once on public.inventory_ledger_sources(organization_id,dispatch_item_id) where dispatch_item_id is not null;
create unique index inventory_loss_once on public.inventory_ledger_sources(organization_id,correction_id) where correction_id is not null;
create index inventory_ledger_lot_idx on public.inventory_ledger_sources(organization_id,lot_id,business_date);
create index inventory_ledger_settlement_idx on public.inventory_ledger_sources(organization_id,settlement_id);
create index inventory_ledger_actor_idx on public.inventory_ledger_sources(created_by);
alter table public.inventory_ledger_sources enable row level security;
revoke all on public.inventory_ledger_sources from public,anon,authenticated;
grant select on public.inventory_ledger_sources to authenticated;
create policy finance_read on public.inventory_ledger_sources for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger audit_change after insert or update or delete on public.inventory_ledger_sources for each row execute function private.audit_change();
-- Source candidates are restricted to approved operational documents, not browser-entered amounts.
create view public.inventory_accounting_candidates with(security_invoker=true) as
 with base as (
 select l.organization_id,l.id as lot_id,l.received_qty,s.id as settlement_id,s.business_date,s.currency_code,x.gross_amount,
 s.adjustments_amount, l.lot_code
 from public.stock_lots l join public.producer_settlement_lines x on x.organization_id=l.organization_id and x.lot_id=l.id and x.source_kind='receipt' and not x.released
 join public.producer_settlements s on s.organization_id=x.organization_id and s.id=x.settlement_id and s.status='approved' and s.modality='direct'
 where private.has_role(l.organization_id,array['owner','admin','accountant'])
 ), candidates as (
 select b.organization_id,b.lot_id,b.settlement_id,'inventory_capital'::text as source_kind,b.lot_id as source_id,b.received_qty as quantity,b.gross_amount as base_cost,b.business_date,b.currency_code,b.adjustments_amount,b.lot_code
 from base b
 union all
 select b.organization_id,b.lot_id,b.settlement_id,'inventory_sale',i.id,d.accepted_qty,b.gross_amount,greatest(b.business_date,(d.recorded_at at time zone o.timezone)::date),b.currency_code,b.adjustments_amount,b.lot_code
 from base b join public.dispatch_items i on i.organization_id=b.organization_id and i.lot_id=b.lot_id
 join public.delivery_results d on d.organization_id=i.organization_id and d.item_id=i.id
 join public.dispatches t on t.organization_id=i.organization_id and t.id=i.dispatch_id and t.status in ('delivered','delivered_with_exceptions')
 join public.organizations o on o.id=b.organization_id where d.accepted_qty>0
 union all
 select b.organization_id,b.lot_id,b.settlement_id,'inventory_loss',c.id,c.quantity,b.gross_amount,greatest(b.business_date,(c.reviewed_at at time zone o.timezone)::date),b.currency_code,b.adjustments_amount,b.lot_code
 from base b join public.stock_corrections c on c.organization_id=b.organization_id and c.lot_id=b.lot_id and c.status='approved' and c.kind in ('warehouse_loss','delivery_loss')
 join public.organizations o on o.id=b.organization_id
 )
 select c.*,case when c.adjustments_amount<>0 then 'settlement_adjustments' when c.source_kind='inventory_capital' and not exists(select 1 from public.ledger_vouchers v where v.organization_id=c.organization_id and v.source_kind='producer' and v.source_id=c.settlement_id and v.status='posted') and c.base_cost>0 then 'producer_not_posted'
 when c.source_kind<>'inventory_capital' and not exists(select 1 from public.inventory_ledger_sources x left join public.ledger_vouchers v on v.organization_id=x.organization_id and v.id=x.voucher_id where x.organization_id=c.organization_id and x.lot_id=c.lot_id and x.source_kind='inventory_capital' and (x.amount=0 or v.status='posted')) then 'capital_not_posted' else 'ready' end as readiness
 from candidates c where not exists(select 1 from public.inventory_ledger_sources x left join public.ledger_vouchers v on v.organization_id=x.organization_id and v.id=x.voucher_id where x.organization_id=c.organization_id and x.source_kind=c.source_kind and (case c.source_kind when 'inventory_capital' then x.lot_id when 'inventory_sale' then x.dispatch_item_id else x.correction_id end)=c.source_id and (x.amount=0 or v.status in ('draft','posted')));
revoke all on public.inventory_accounting_candidates from public,anon,authenticated;
grant select on public.inventory_accounting_candidates to authenticated;
create or replace function private.ledger_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; result jsonb; rid uuid; acct uuid; parent uuid; branch uuid; center uuid;
 currency char(3); tz text; today date; day date; period public.ledger_periods%rowtype; v public.ledger_vouchers%rowtype; account_row public.ledger_accounts%rowtype;
 source_kind_value text; source_key uuid; description_value text; purpose_value text; class_value text; line jsonb; dr numeric; cr numeric; total_d numeric; total_c numeric;
 party uuid; counterpart uuid; cash_ledger uuid; n bigint; note text; m record; source_row record; transfer_kind text; amount_value numeric; advance_value numeric; payment_kind text; mode_value text; source_currency char(3);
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
   class_value:=case purpose_value when 'opening_equity' then 'equity' when 'customer_ar' then 'asset' when 'direct_sales' then 'income' when 'consignment_clearing' then 'liability' when 'purchase_clearing' then 'asset' when 'producer_ap' then 'liability' when 'producer_advance' then 'asset' when 'transport_ap' then 'liability' when 'transport_advance' then 'asset' when 'transport_expense' then 'expense' when 'inventory_asset' then 'asset' when 'cost_of_sales' then 'cost' when 'inventory_loss' then 'expense' when 'commission_income' then 'income' end;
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
   if source_kind_value='treasury' then
    select e.business_date,e.currency_code,e.amount,e.kind,e.external_reference,e.producer_payment_id,e.transport_cash_id into strict source_row from public.treasury_events e where e.organization_id=org and e.id=source_key;
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.amount;transfer_kind:=source_row.kind;description_value:='Tesorería: '||source_row.external_reference;
   elsif source_kind_value='receivable' then
    select r.business_date,r.currency_code,r.gross_amount,r.customer_id,po.modality into strict source_row from public.customer_receivables r join public.dispatch_items di on di.organization_id=r.organization_id and di.id=r.dispatch_item_id join public.stock_lots l on l.organization_id=di.organization_id and l.id=di.lot_id join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where r.organization_id=org and r.id=source_key and r.status='approved';
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.gross_amount;party:=source_row.customer_id;mode_value:=source_row.modality;description_value:='Reconocimiento cartera: '||source_key::text;
   elsif source_kind_value='producer' then
    select s.business_date,s.currency_code,s.net_amount,s.supplier_id,s.modality into strict source_row from public.producer_settlements s where s.organization_id=org and s.id=source_key and s.status='approved';
    day:=source_row.business_date;source_currency:=source_row.currency_code;amount_value:=source_row.net_amount;party:=source_row.supplier_id;mode_value:=source_row.modality;description_value:='Liquidación productor: '||source_key::text;
   elsif source_kind_value='advance_application' then
    select (a.created_at at time zone tz)::date as day_value,s.currency_code,a.amount,s.supplier_id into strict source_row from public.advance_allocations a join public.producer_settlements s on s.organization_id=a.organization_id and s.id=a.settlement_id where a.organization_id=org and a.id=source_key;
    day:=source_row.day_value;source_currency:=source_row.currency_code;amount_value:=source_row.amount;party:=source_row.supplier_id;description_value:='Aplicación anticipo productor: '||source_key::text;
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
   if amount_value is null or amount_value<=0 then raise exception 'zero amount source not postable';end if;
  elsif act='ledger.reverse' then
   source_kind_value:='reversal';
   select * into strict v from public.ledger_vouchers where organization_id=org and id=(p->>'id')::uuid and status='posted' and source_kind='manual';
   if day<v.business_date then raise exception 'invalid reversal date';end if;
   if length(coalesce(description_value,''))<3 then raise exception 'reversal reason required';end if;
  end if;
  if day is null or day>today then raise exception 'invalid accounting date';end if;
  select * into strict period from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day)::date and status='open';
  insert into public.ledger_vouchers(organization_id,period_id,business_date,currency_code,description,source_kind,source_id,reverse_of,created_by)
  values(org,period.id,day,currency,description_value,source_kind_value,source_key,case when act='ledger.reverse' then v.id end,actor) returning id into rid;
  if act='ledger.manual' then
   if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 2 and 100 then raise exception '2 to 100 ledger lines required';end if;
   for line in select value from jsonb_array_elements(p->'lines') loop
    dr:=private.ledger_money(coalesce(line->>'debit','0'));cr:=private.ledger_money(coalesce(line->>'credit','0'));
    if (dr=0 and cr=0) or (dr>0 and cr>0) then raise exception 'one side per ledger line required';end if;
    acct:=(line->>'account_id')::uuid;
    if exists(select 1 from public.ledger_cash_maps where organization_id=org and account_id=acct) or exists(select 1 from public.ledger_rules where organization_id=org and account_id=acct and purpose in ('customer_ar','producer_ap','producer_advance','transport_ap','transport_advance','inventory_asset','cost_of_sales','inventory_loss','commission_income')) then raise exception 'manual posting to controlled account forbidden';end if;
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
  if exists(select 1 from public.unposted_financial_cash where organization_id=org and business_date<period.month_start+interval '1 month') then raise exception 'unposted treasury payments exist';end if;
  update public.ledger_periods set status='closed',closed_by=actor,closed_at=now(),close_note=note where organization_id=org and id=rid;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;


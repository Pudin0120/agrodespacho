-- Producer payable subledger. Commercial source values are immutable snapshots.
create table public.commercial_valuations (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 purchase_line_id uuid,sale_line_id uuid,
 unit_price numeric(18,4) not null check(unit_price>=0 and unit_price<1000000000000),
 reason text not null check(length(trim(reason)) between 3 and 500),
 status text not null default 'proposed' check(status in ('proposed','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_reason text,
 unique(organization_id,id),
 foreign key(organization_id,purchase_line_id) references public.purchase_lines(organization_id,id),
 foreign key(organization_id,sale_line_id) references public.sale_lines(organization_id,id),
 check(num_nonnulls(purchase_line_id,sale_line_id)=1),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='proposed' and reviewed_by is null and reviewed_at is null) or (status<>'proposed' and reviewed_by is not null and reviewed_at is not null))
);
create unique index valuation_purchase_active on public.commercial_valuations(organization_id,purchase_line_id) where status<>'rejected' and purchase_line_id is not null;
create unique index valuation_sale_active on public.commercial_valuations(organization_id,sale_line_id) where status<>'rejected' and sale_line_id is not null;
create index valuation_purchase_fk on public.commercial_valuations(organization_id,purchase_line_id);
create index valuation_sale_fk on public.commercial_valuations(organization_id,sale_line_id);
create index valuation_creator_idx on public.commercial_valuations(created_by);
create index valuation_reviewer_idx on public.commercial_valuations(reviewed_by);
create table public.producer_terms (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,purchase_id uuid not null,
 commission_kind text not null check(commission_kind in ('none','percent','per_unit')),
 commission_rate numeric(18,4) not null check(commission_rate>=0 and commission_rate<1000000000000),
 commission_unit text check(commission_unit in ('bag','crate','unit','kg','tonne')),
 reason text not null check(length(trim(reason)) between 3 and 500),
 status text not null default 'proposed' check(status in ('proposed','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_reason text,
 unique(organization_id,id),foreign key(organization_id,purchase_id) references public.purchase_orders(organization_id,id),
 check((commission_kind='none' and commission_rate=0 and commission_unit is null) or (commission_kind='percent' and commission_rate<=100 and commission_unit is null) or (commission_kind='per_unit' and commission_unit is not null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='proposed' and reviewed_by is null and reviewed_at is null) or (status<>'proposed' and reviewed_by is not null and reviewed_at is not null))
);
create unique index producer_terms_active on public.producer_terms(organization_id,purchase_id) where status<>'rejected';
create index producer_terms_purchase_fk on public.producer_terms(organization_id,purchase_id);
create index producer_terms_creator_idx on public.producer_terms(created_by);
create index producer_terms_reviewer_idx on public.producer_terms(reviewed_by);
create table public.producer_settlements (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,purchase_id uuid not null,
 supplier_id uuid not null,terms_id uuid,modality text not null check(modality in ('direct','consignment','commission')),
 currency_code char(3) not null,business_date date not null,reference text,
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 gross_amount numeric(24,2) not null default 0 check(gross_amount>=0),
 commission_amount numeric(24,2) not null default 0 check(commission_amount>=0),
 adjustments_amount numeric(24,2) not null default 0,
 net_amount numeric(24,2) generated always as (gross_amount-commission_amount+adjustments_amount) stored,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_reason text,
 unique(organization_id,id),
 foreign key(organization_id,purchase_id) references public.purchase_orders(organization_id,id),
 foreign key(organization_id,supplier_id) references public.parties(organization_id,id),
 foreign key(organization_id,terms_id) references public.producer_terms(organization_id,id),
 check((modality='direct')=(terms_id is null)),check(commission_amount<=gross_amount),
 check(gross_amount-commission_amount+adjustments_amount>=0),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create index producer_settlements_purchase_idx on public.producer_settlements(organization_id,purchase_id);
create index producer_settlements_supplier_idx on public.producer_settlements(organization_id,supplier_id);
create index producer_settlements_terms_idx on public.producer_settlements(organization_id,terms_id);
create index producer_settlements_creator_idx on public.producer_settlements(created_by);
create index producer_settlements_reviewer_idx on public.producer_settlements(reviewed_by);
create table public.producer_settlement_lines (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,settlement_id uuid not null,
 lot_id uuid not null,dispatch_item_id uuid,valuation_id uuid,
 source_kind text not null check(source_kind in ('receipt','accepted_delivery')),
 quantity numeric(14,3) not null check(quantity>0),unit text not null check(unit in ('bag','crate','unit','kg','tonne')),
 unit_price numeric(18,4) not null check(unit_price>=0 and unit_price<1000000000000),
 gross_amount numeric(24,2) generated always as (round(quantity*unit_price,2)) stored,
 commission_amount numeric(24,2) not null check(commission_amount>=0 and commission_amount<=round(quantity*unit_price,2)),
 released boolean not null default false,
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,dispatch_item_id) references public.dispatch_items(organization_id,id),
 foreign key(organization_id,valuation_id) references public.commercial_valuations(organization_id,id),
 check((source_kind='receipt')=(dispatch_item_id is null))
);
create unique index producer_receipt_once on public.producer_settlement_lines(organization_id,lot_id) where source_kind='receipt' and not released;
create unique index producer_delivery_once on public.producer_settlement_lines(organization_id,dispatch_item_id) where source_kind='accepted_delivery' and not released;
create index producer_lines_settlement_idx on public.producer_settlement_lines(organization_id,settlement_id);
create index producer_lines_lot_idx on public.producer_settlement_lines(organization_id,lot_id);
create index producer_lines_delivery_idx on public.producer_settlement_lines(organization_id,dispatch_item_id);
create index producer_lines_valuation_idx on public.producer_settlement_lines(organization_id,valuation_id);
create table public.producer_settlement_adjustments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,settlement_id uuid not null,
 concept text not null check(concept in ('agreed_expense','quality_discount','other_deduction','bonus','other_credit')),
 amount numeric(22,2) not null check(amount<>0 and abs(amount)<1000000000000000),
 reason text not null check(length(trim(reason)) between 3 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id),
 check((concept in ('bonus','other_credit') and amount>0) or (concept in ('agreed_expense','quality_discount','other_deduction') and amount<0))
);
create index producer_adjustments_settlement_idx on public.producer_settlement_adjustments(organization_id,settlement_id);
create index producer_adjustments_creator_idx on public.producer_settlement_adjustments(created_by);
create table public.producer_payments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,settlement_id uuid not null,
 amount numeric(22,2) not null check(amount>0 and amount<1000000000000000),
 method text not null check(method in ('cash','transfer','other')),
 external_reference text not null check(length(trim(external_reference)) between 3 and 150),
 business_date date not null,notes text,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,external_reference),
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id)
);
create index producer_payments_settlement_idx on public.producer_payments(organization_id,settlement_id);
create index producer_payments_actor_idx on public.producer_payments(created_by);
do $$ declare t text; begin
 foreach t in array array['commercial_valuations','producer_terms','producer_settlements','producer_settlement_lines','producer_settlement_adjustments','producer_payments'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy finance_read on public.%I for select to authenticated using (private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
  execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create view public.producer_balances with(security_invoker=true) as
 select s.organization_id,s.id as settlement_id,s.purchase_id,s.supplier_id,s.currency_code,s.status,s.net_amount,
 coalesce(p.paid,0) as paid,case when s.status='approved' then s.net_amount-coalesce(p.paid,0) end as amount_due
 from public.producer_settlements s left join lateral(select sum(amount) paid from public.producer_payments p where p.organization_id=s.organization_id and p.settlement_id=s.id) p on true;
revoke all on public.producer_balances from public,anon,authenticated;
grant select on public.producer_balances to authenticated;
create function private.producer_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; answer jsonb; rid uuid; purchase uuid; purchase_row public.purchase_orders%rowtype;
 terms public.producer_terms%rowtype; v public.commercial_valuations%rowtype; settlement public.producer_settlements%rowtype;
 lot public.stock_lots%rowtype; item public.dispatch_items%rowtype; pl public.purchase_lines%rowtype; sl public.sale_lines%rowtype;
 line_type text; line_id uuid; pricing text; order_status text; order_currency char(3); unit_value numeric; valuation uuid; src jsonb; adj jsonb;
 qty numeric; unit_name text; gross numeric; comm numeric; total_gross numeric:=0; total_comm numeric:=0; total_adj numeric:=0; amount numeric; paid numeric;
 commission_kind text; commission_unit text; commission_rate numeric; review_state text; reason text; today date;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>131072 then raise exception 'invalid command' using errcode='22023'; end if;
 if act not in ('valuation.propose','valuation.approve','valuation.reject','terms.propose','terms.approve','terms.reject','producer.create','producer.approve','producer.reject','producer.pay') then raise exception 'unsupported producer command' using errcode='22023'; end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return prior.result;
 end if;
 select (now() at time zone timezone)::date into today from public.organizations where id=org;
 if act='valuation.propose' then
  line_type:=p->>'line_type';line_id:=(p->>'line_id')::uuid;unit_value:=private.valid_price(p->>'unit_price');
  if line_type='purchase' then
   select o.pricing,o.status into strict pricing,order_status from public.purchase_lines l join public.purchase_orders o on o.organization_id=l.organization_id and o.id=l.purchase_id where l.organization_id=org and l.id=line_id and o.modality='direct';
  elsif line_type='sale' then
   select o.pricing,o.status into strict pricing,order_status from public.sale_lines l join public.sale_orders o on o.organization_id=l.organization_id and o.id=l.sale_id where l.organization_id=org and l.id=line_id;
  else raise exception 'invalid valuation source'; end if;
  if pricing<>'open' or order_status='cancelled' or unit_value is null then raise exception 'open noncancelled line and final price required'; end if;
  insert into public.commercial_valuations(organization_id,purchase_line_id,sale_line_id,unit_price,reason,created_by) values(org,case when line_type='purchase' then line_id end,case when line_type='sale' then line_id end,unit_value,trim(p->>'reason'),actor) returning id into rid;
 elsif act in ('valuation.approve','valuation.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict v from public.commercial_valuations where organization_id=org and id=rid for update;
  if v.status<>'proposed' then raise exception 'valuation not pending'; end if;
  if v.created_by=actor then raise exception 'independent review required' using errcode='42501'; end if;
  review_state:=case when act='valuation.approve' then 'approved' else 'rejected' end;
  reason:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' and length(coalesce(reason,''))<3 then raise exception 'rejection reason required'; end if;
  if review_state='approved' then
   if v.purchase_line_id is not null then select o.status into strict order_status from public.purchase_lines l join public.purchase_orders o on o.organization_id=l.organization_id and o.id=l.purchase_id where l.organization_id=org and l.id=v.purchase_line_id;
   else select o.status into strict order_status from public.sale_lines l join public.sale_orders o on o.organization_id=l.organization_id and o.id=l.sale_id where l.organization_id=org and l.id=v.sale_line_id;end if;
   if order_status='cancelled' then raise exception 'cancelled order'; end if;
  end if;
  update public.commercial_valuations set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=reason where organization_id=org and id=rid;
 elsif act='terms.propose' then
  purchase:=(p->>'purchase_id')::uuid;
  select * into strict purchase_row from public.purchase_orders where organization_id=org and id=purchase;
  if purchase_row.modality='direct' or purchase_row.status='cancelled' then raise exception 'consignment or commission purchase required'; end if;
  commission_kind:=p->>'commission_kind';commission_rate:=private.valid_price(p->>'commission_rate');commission_unit:=p->>'commission_unit';
  if commission_kind='per_unit' and exists(select 1 from public.purchase_lines l join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id where l.organization_id=org and l.purchase_id=purchase and ps.unit is distinct from commission_unit) then raise exception 'per-unit commission requires homogeneous presentation units'; end if;
  insert into public.producer_terms(organization_id,purchase_id,commission_kind,commission_rate,commission_unit,reason,created_by) values(org,purchase,commission_kind,commission_rate,commission_unit,trim(p->>'reason'),actor) returning id into rid;
 elsif act in ('terms.approve','terms.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict terms from public.producer_terms where organization_id=org and id=rid for update;
  if terms.status<>'proposed' then raise exception 'terms not pending'; end if;
  if terms.created_by=actor then raise exception 'independent review required' using errcode='42501'; end if;
  review_state:=case when act='terms.approve' then 'approved' else 'rejected' end;
  reason:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' and length(coalesce(reason,''))<3 then raise exception 'rejection reason required'; end if;
  if review_state='approved' and exists(select 1 from public.purchase_orders where organization_id=org and id=terms.purchase_id and status='cancelled') then raise exception 'cancelled order'; end if;
  update public.producer_terms set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=reason where organization_id=org and id=rid;
 elsif act='producer.create' then
  purchase:=(p->>'purchase_id')::uuid;
  select * into strict purchase_row from public.purchase_orders where organization_id=org and id=purchase;
  if purchase_row.status='cancelled' then raise exception 'cancelled order'; end if;
  if (p->>'business_date')::date>today or (p->>'business_date')::date<purchase_row.business_date then raise exception 'invalid settlement date'; end if;
  if jsonb_typeof(p->'sources') is distinct from 'array' or jsonb_array_length(p->'sources') not between 1 and 200 then raise exception '1 to 200 settlement sources required'; end if;
  if purchase_row.modality<>'direct' then select * into strict terms from public.producer_terms where organization_id=org and purchase_id=purchase and status='approved'; end if;
  insert into public.producer_settlements(organization_id,purchase_id,supplier_id,terms_id,modality,currency_code,business_date,reference,created_by)
  values(org,purchase,purchase_row.supplier_id,terms.id,purchase_row.modality,purchase_row.currency_code,(p->>'business_date')::date,nullif(trim(p->>'reference'),''),actor) returning id into rid;
  for src in select value from jsonb_array_elements(p->'sources') loop
   valuation:=null;unit_value:=null;comm:=0;
   if purchase_row.modality='direct' then
    if src->>'dispatch_item_id' is not null then raise exception 'direct purchase requires receipt lot'; end if;
    select * into strict lot from public.stock_lots where organization_id=org and id=(src->>'lot_id')::uuid;
    select * into strict pl from public.purchase_lines where organization_id=org and id=lot.purchase_line_id and purchase_id=purchase;
    qty:=lot.received_qty;
    if purchase_row.pricing='fixed' then unit_value:=pl.unit_price;else select id,unit_price into strict valuation,unit_value from public.commercial_valuations where organization_id=org and purchase_line_id=pl.id and status='approved';end if;
    select unit into strict unit_name from public.presentations where organization_id=org and id=lot.presentation_id;
    item.id:=null;
   else
    if src->>'lot_id' is not null then raise exception 'consignment requires accepted delivery'; end if;
    select * into strict item from public.dispatch_items where organization_id=org and id=(src->>'dispatch_item_id')::uuid;
    select * into strict lot from public.stock_lots where organization_id=org and id=item.lot_id;
    select * into strict pl from public.purchase_lines where organization_id=org and id=lot.purchase_line_id and purchase_id=purchase;
    select dr.accepted_qty into strict qty from public.delivery_results dr join public.dispatches d on d.organization_id=dr.organization_id and d.id=dr.dispatch_id where dr.organization_id=org and dr.item_id=item.id and d.status in ('delivered','delivered_with_exceptions');
    if qty<=0 then raise exception 'no accepted quantity to settle';end if;
    select * into strict sl from public.sale_lines where organization_id=org and id=item.sale_line_id;
    select so.pricing,so.currency_code into strict pricing,order_currency from public.sale_orders so where so.organization_id=org and so.id=sl.sale_id;
    if order_currency<>purchase_row.currency_code then raise exception 'currency mismatch'; end if;
    if pricing='fixed' then unit_value:=sl.unit_price;else select id,unit_price into strict valuation,unit_value from public.commercial_valuations where organization_id=org and sale_line_id=sl.id and status='approved';end if;
    select unit into strict unit_name from public.presentations where organization_id=org and id=item.presentation_id;
   end if;
   if unit_value is null then raise exception 'approved valuation required'; end if;
   gross:=round(qty*unit_value,2);
   if purchase_row.modality<>'direct' then
    if terms.commission_kind='percent' then comm:=round(gross*terms.commission_rate/100,2);
    elsif terms.commission_kind='per_unit' then
     if unit_name is distinct from terms.commission_unit then raise exception 'commission unit mismatch';end if;
     comm:=round(qty*terms.commission_rate,2);
    end if;
   end if;
   if comm>gross then raise exception 'commission exceeds gross amount';end if;
   insert into public.producer_settlement_lines(organization_id,settlement_id,lot_id,dispatch_item_id,valuation_id,source_kind,quantity,unit,unit_price,commission_amount)
   values(org,rid,lot.id,item.id,valuation,case when purchase_row.modality='direct' then 'receipt' else 'accepted_delivery' end,qty,unit_name,unit_value,comm);
   total_gross:=total_gross+gross;total_comm:=total_comm+comm;
  end loop;
  if jsonb_typeof(coalesce(p->'adjustments','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'adjustments','[]'::jsonb))>50 then raise exception 'invalid adjustments';end if;
  for adj in select value from jsonb_array_elements(coalesce(p->'adjustments','[]'::jsonb)) loop
   if (adj->>'amount') is null or (adj->>'amount') !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid adjustment amount'; end if;
   amount:=(adj->>'amount')::numeric;
   insert into public.producer_settlement_adjustments(organization_id,settlement_id,concept,amount,reason,created_by) values(org,rid,adj->>'concept',amount,trim(adj->>'reason'),actor);
   total_adj:=total_adj+amount;
  end loop;
  if total_gross-total_comm+total_adj<0 then raise exception 'negative producer settlement'; end if;
  update public.producer_settlements set gross_amount=total_gross,commission_amount=total_comm,adjustments_amount=total_adj where organization_id=org and id=rid;
 elsif act in ('producer.approve','producer.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict settlement from public.producer_settlements where organization_id=org and id=rid for update;
  if settlement.status<>'draft' then raise exception 'settlement not pending';end if;
  if settlement.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  review_state:=case when act='producer.approve' then 'approved' else 'rejected' end;
  reason:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' then
   if length(coalesce(reason,''))<3 then raise exception 'rejection reason required';end if;
   update public.producer_settlement_lines set released=true where organization_id=org and settlement_id=rid;
  end if;
  update public.producer_settlements set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=reason where organization_id=org and id=rid;
 else
  rid:=(p->>'id')::uuid;
  select * into strict settlement from public.producer_settlements where organization_id=org and id=rid for update;
  if settlement.status<>'approved' then raise exception 'approved settlement required';end if;
  if (p->>'amount') is null or (p->>'amount') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid payment amount';end if;
  amount:=(p->>'amount')::numeric;
  select coalesce(sum(e.amount),0) into paid from public.producer_payments e where e.organization_id=org and e.settlement_id=rid;
  if amount<=0 or amount+paid>settlement.net_amount then raise exception 'payment exceeds approved balance';end if;
  if (p->>'business_date')::date>today or (p->>'business_date')::date<settlement.business_date then raise exception 'invalid payment date';end if;
  insert into public.producer_payments(organization_id,settlement_id,amount,method,external_reference,business_date,notes,created_by) values(org,rid,amount,p->>'method',upper(trim(p->>'external_reference')),(p->>'business_date')::date,nullif(trim(p->>'notes'),''),actor);
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.producer_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.producer_command(uuid,uuid,text,jsonb) to authenticated;
create function public.producer_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.producer_command(org,req,act,p) $$;
revoke all on function public.producer_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.producer_command(uuid,uuid,text,jsonb) to authenticated;

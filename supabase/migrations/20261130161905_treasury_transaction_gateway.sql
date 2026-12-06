-- Atomic treasury gateway. No direct client DML, external references and command IDs are unique.
create function private.treasury_amount(v text) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if v is null or v !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or v::numeric<=0 then raise exception 'invalid treasury amount' using errcode='22023';end if;
 return v::numeric;
end $$;
revoke all on function private.treasury_amount(text) from public,anon,authenticated;
create function private.treasury_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; result jsonb; rid uuid; eid uuid; aid uuid; target uuid; src uuid; purchase uuid;
 account public.cash_accounts%rowtype; other_account public.cash_accounts%rowtype; rec public.customer_receivables%rowtype;
 advance public.producer_advances%rowtype; settlement public.producer_settlements%rowtype; payment public.producer_payments%rowtype;
 transport public.transport_cash_entries%rowtype; bankline public.bank_statement_lines%rowtype; mov public.cash_movements%rowtype;
 day date; today date; currency char(3); amt numeric; available numeric; due numeric; total numeric:=0; rate numeric; qty numeric;
 item public.dispatch_items%rowtype; sale public.sale_orders%rowtype; line public.sale_lines%rowtype;
 valuation uuid; ref text; event_kind text; flow text; allocation jsonb; customer uuid; supplier uuid; branch uuid; note text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>65536 then raise exception 'invalid command' using errcode='22023';end if;
 if act not in ('cash.create','cash.opening','cash.transfer','cash.link_producer','cash.link_transport','receivable.create','receivable.approve','receivable.reject','customer.receive','advance.create','advance.apply','advance.refund','bank.add','bank.match') then raise exception 'unsupported treasury command' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into currency,today from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='cash.create' then
  branch:=(p->>'branch_id')::uuid;
  if branch is not null and not exists(select 1 from public.branches where organization_id=org and id=branch and active) then raise exception 'invalid branch';end if;
  insert into public.cash_accounts(organization_id,branch_id,name,account_kind,currency_code,created_by) values(org,branch,trim(p->>'name'),p->>'account_kind',currency,actor) returning id into rid;
 elsif act='receivable.create' then
  src:=(p->>'dispatch_item_id')::uuid;day:=(p->>'business_date')::date;
  select * into strict item from public.dispatch_items where organization_id=org and id=src;
  select dr.accepted_qty into strict qty from public.delivery_results dr join public.dispatches d on d.organization_id=dr.organization_id and d.id=dr.dispatch_id where dr.organization_id=org and dr.item_id=src and d.status in ('delivered','delivered_with_exceptions');
  if qty<=0 then raise exception 'no accepted quantity to collect';end if;
  select * into strict line from public.sale_lines where organization_id=org and id=item.sale_line_id;
  select * into strict sale from public.sale_orders where organization_id=org and id=line.sale_id;
  if sale.status='cancelled' or day>today or day<sale.business_date or sale.currency_code<>currency then raise exception 'invalid receivable source or date';end if;
  if sale.pricing='fixed' then rate:=line.unit_price;else select id,unit_price into strict valuation,rate from public.commercial_valuations where organization_id=org and sale_line_id=line.id and status='approved';end if;
  if rate is null then raise exception 'approved valuation required';end if;
  insert into public.customer_receivables(organization_id,customer_id,sale_id,dispatch_item_id,valuation_id,quantity,unit_price,currency_code,business_date,due_date,created_by)
  values(org,sale.customer_id,sale.id,src,valuation,qty,rate,currency,day,(p->>'due_date')::date,actor) returning id into rid;
 elsif act in ('receivable.approve','receivable.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict rec from public.customer_receivables where organization_id=org and id=rid for update;
  if rec.status<>'draft' then raise exception 'receivable not pending';end if;
  if rec.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='receivable.reject' and length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
  update public.customer_receivables set status=case when act='receivable.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
 elsif act='advance.apply' then
  aid:=(p->>'advance_id')::uuid;target:=(p->>'settlement_id')::uuid;amt:=private.treasury_amount(p->>'amount');
  select * into strict advance from public.producer_advances where organization_id=org and id=aid;
  select * into strict settlement from public.producer_settlements where organization_id=org and id=target and status='approved' for update;
  if advance.purchase_id<>settlement.purchase_id or advance.supplier_id<>settlement.supplier_id then raise exception 'advance and settlement do not match';end if;
  select b.available into strict available from public.producer_advance_balances b where b.organization_id=org and b.advance_id=aid;
  select b.amount_due into strict due from public.producer_balances b where b.organization_id=org and b.settlement_id=target;
  if amt>available or amt>due then raise exception 'advance exceeds available or payable balance';end if;
  insert into public.advance_allocations(organization_id,advance_id,settlement_id,amount,created_by) values(org,aid,target,amt,actor) returning id into rid;
 elsif act='bank.add' then
  aid:=(p->>'account_id')::uuid;day:=(p->>'business_date')::date;
  select * into strict account from public.cash_accounts where organization_id=org and id=aid and account_kind='bank';
  amt:=private.treasury_amount(p->>'amount');
  if day>today or p->>'direction' is null or p->>'direction' not in ('in','out') then raise exception 'invalid bank statement';end if;
  insert into public.bank_statement_lines(organization_id,account_id,external_id,business_date,signed_amount,description,created_by)
  values(org,aid,upper(trim(p->>'external_id')),day,case when p->>'direction'='in' then amt else -amt end,trim(p->>'description'),actor) returning id into rid;
 elsif act='bank.match' then
  select * into strict bankline from public.bank_statement_lines where organization_id=org and id=(p->>'statement_id')::uuid;
  select * into strict mov from public.cash_movements where organization_id=org and id=(p->>'movement_id')::uuid;
  if bankline.account_id<>mov.account_id or bankline.signed_amount<>(case when mov.direction='in' then mov.amount else -mov.amount end) then raise exception 'bank statement and movement do not match';end if;
  if not exists(select 1 from public.treasury_events e where e.organization_id=org and e.id=mov.event_id and abs(e.business_date-bankline.business_date)<=7 and e.kind<>'opening') then raise exception 'bank date outside matching window';end if;
  insert into public.bank_matches(organization_id,statement_id,movement_id,created_by) values(org,bankline.id,mov.id,actor) returning id into rid;
 else
  aid:=(p->>'account_id')::uuid;
  select * into strict account from public.cash_accounts where organization_id=org and id=aid and active;
  if account.currency_code<>currency then raise exception 'account currency mismatch';end if;
  day:=(p->>'business_date')::date;ref:=upper(trim(p->>'external_reference'));note:=nullif(trim(p->>'notes'),'');
  if act='cash.link_producer' then
   select * into strict payment from public.producer_payments where organization_id=org and id=(p->>'payment_id')::uuid;
   select * into strict settlement from public.producer_settlements where organization_id=org and id=payment.settlement_id;
   if settlement.currency_code<>currency or (payment.method='cash' and account.account_kind<>'cash') or (payment.method='transfer' and account.account_kind<>'bank') then raise exception 'payment account mismatch';end if;
   amt:=payment.amount;day:=payment.business_date;ref:=payment.external_reference;event_kind:='producer_payment';flow:='out';
  elsif act='cash.link_transport' then
   select * into strict transport from public.transport_cash_entries where organization_id=org and id=(p->>'transport_cash_id')::uuid;
   if not exists(select 1 from public.transport_contracts where organization_id=org and id=transport.contract_id and currency_code=currency) or (transport.method='cash' and account.account_kind<>'cash') or (transport.method='transfer' and account.account_kind<>'bank') then raise exception 'payment account mismatch';end if;
   amt:=transport.amount;day:=transport.business_date;ref:=transport.external_reference;event_kind:='transport_cash';flow:=case when transport.kind='refund' then 'in' else 'out' end;
  else
   amt:=private.treasury_amount(p->>'amount');
   event_kind:=case act when 'cash.opening' then 'opening' when 'cash.transfer' then 'transfer' when 'customer.receive' then 'customer_receipt' when 'advance.create' then 'producer_advance' when 'advance.refund' then 'advance_refund' end;
   flow:=case when act in ('cash.transfer','advance.create') then 'out' else 'in' end;
  end if;
  if day is null or day>today then raise exception 'invalid treasury date';end if;
  if act='cash.opening' then
   if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
   if exists(select 1 from public.cash_movements where organization_id=org and account_id=aid) or length(coalesce(note,''))<3 then raise exception 'opening requires unused account and documented balance';end if;
  elsif act='cash.transfer' then
   select * into strict other_account from public.cash_accounts where organization_id=org and id=(p->>'target_account_id')::uuid and active;
   if other_account.id=aid or other_account.currency_code<>currency then raise exception 'invalid transfer destination';end if;
  elsif act='customer.receive' then
   customer:=(p->>'customer_id')::uuid;
   if jsonb_typeof(p->'allocations') is distinct from 'array' or jsonb_array_length(p->'allocations') not between 1 and 100 then raise exception '1 to 100 receipt allocations required';end if;
  elsif act='advance.create' then
   purchase:=(p->>'purchase_id')::uuid;
   select supplier_id into strict supplier from public.purchase_orders where organization_id=org and id=purchase and status<>'cancelled' and currency_code=currency;
   if not exists(select 1 from public.purchase_orders where organization_id=org and id=purchase and business_date<=day) then raise exception 'invalid advance date';end if;
   if length(coalesce(note,''))<3 then raise exception 'advance justification required';end if;
  elsif act='advance.refund' then
   select * into strict advance from public.producer_advances where organization_id=org and id=(p->>'advance_id')::uuid;
   select b.available into strict available from public.producer_advance_balances b where b.organization_id=org and b.advance_id=advance.id;
   if amt>available then raise exception 'refund exceeds unused advance';end if;
   if day<(select business_date from public.treasury_events where organization_id=org and id=advance.event_id) then raise exception 'invalid refund date';end if;
  end if;
  if flow='out' then
   select b.balance into strict available from public.cash_account_balances b where b.organization_id=org and b.account_id=aid;
   if amt>available then raise exception 'insufficient cash account balance';end if;
  end if;
  insert into public.treasury_events(organization_id,kind,currency_code,amount,business_date,external_reference,notes,created_by,producer_payment_id,transport_cash_id)
  values(org,event_kind,currency,amt,day,ref,note,actor,payment.id,transport.id) returning id into eid;
  insert into public.cash_movements(organization_id,event_id,account_id,direction,amount) values(org,eid,aid,flow,amt);
  if act='cash.transfer' then
   insert into public.cash_movements(organization_id,event_id,account_id,direction,amount) values(org,eid,other_account.id,'in',amt);
  elsif act='customer.receive' then
   for allocation in select value from jsonb_array_elements(p->'allocations') loop
    target:=(allocation->>'receivable_id')::uuid;
    qty:=private.treasury_amount(allocation->>'amount');
    select * into strict rec from public.customer_receivables where organization_id=org and id=target and status='approved' and customer_id=customer and currency_code=currency;
    if day<rec.business_date then raise exception 'invalid collection date';end if;
    select b.amount_due into strict due from public.customer_balances b where b.organization_id=org and b.receivable_id=target;
    if qty>due then raise exception 'collection exceeds receivable balance';end if;
    insert into public.receipt_allocations(organization_id,event_id,receivable_id,amount) values(org,eid,target,qty);
    total:=total+qty;
   end loop;
   if total<>amt then raise exception 'receipt allocations must equal received amount';end if;
  elsif act='advance.create' then
   insert into public.producer_advances(organization_id,purchase_id,event_id,supplier_id,amount) values(org,purchase,eid,supplier,amt) returning id into rid;
  elsif act='advance.refund' then
   insert into public.advance_allocations(organization_id,advance_id,refund_event_id,amount,created_by) values(org,advance.id,eid,amt,actor);
  end if;
  rid:=coalesce(rid,eid);
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.treasury_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.treasury_command(uuid,uuid,text,jsonb) to authenticated;
create function public.treasury_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.treasury_command(org,req,act,p)$$;
revoke all on function public.treasury_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.treasury_command(uuid,uuid,text,jsonb) to authenticated;

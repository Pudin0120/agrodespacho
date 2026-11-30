-- Financial subledger: transport agreements, approved settlements, actual payment records.
create table public.transport_contracts (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 dispatch_id uuid not null, stop_id uuid, beneficiary_id uuid not null,
 kind text not null check(kind in ('freight','unloading')),
 currency_code char(3) not null,
 rate_unit text not null check(rate_unit in ('trip','bag','crate','unit','kg','tonne')),
 quantity_basis text not null check(quantity_basis in ('shipped','accepted','presented')),
 unit_rate numeric(18,4) not null check(unit_rate>=0 and unit_rate<1000000000000),
 estimated_quantity numeric(18,6) not null check(estimated_quantity>0),
 estimated_amount numeric(22,2) generated always as (round(unit_rate*estimated_quantity,2)) stored,
 status text not null default 'draft' check(status in ('draft','authorized','settlement_draft','settled','cancelled')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 authorized_by uuid references auth.users(id),authorized_at timestamptz,
 final_quantity numeric(18,6) check(final_quantity>=0),
 base_amount numeric(22,2) check(base_amount>=0),
 adjustment_total numeric(22,2),
 final_amount numeric(22,2) check(final_amount>=0),
 calculated_by uuid references auth.users(id),calculated_at timestamptz,
 approved_by uuid references auth.users(id),approved_at timestamptz,
 cancelled_by uuid references auth.users(id),cancelled_at timestamptz,cancel_reason text,
 unique(organization_id,id),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 foreign key(organization_id,dispatch_id,stop_id) references public.dispatch_stops(organization_id,dispatch_id,id),
 foreign key(organization_id,beneficiary_id) references public.parties(organization_id,id),
 check((kind='freight' and stop_id is null and quantity_basis='shipped') or (kind='unloading' and stop_id is not null)),
 check(quantity_basis='shipped' or rate_unit not in ('kg','tonne','trip')),
 check(authorized_by is null or authorized_by<>created_by),
 check(approved_by is null or approved_by<>calculated_by),
 check(final_amount is null or final_amount=base_amount+adjustment_total)
);
create unique index transport_freight_scope on public.transport_contracts(organization_id,dispatch_id) where kind='freight' and status<>'cancelled';
create unique index transport_unloading_scope on public.transport_contracts(organization_id,stop_id) where kind='unloading' and status<>'cancelled';
create index transport_dispatch_idx on public.transport_contracts(organization_id,dispatch_id,stop_id);
create index transport_beneficiary_idx on public.transport_contracts(organization_id,beneficiary_id);
create index transport_creator_idx on public.transport_contracts(created_by);
create index transport_authorizer_idx on public.transport_contracts(authorized_by);
create index transport_calculator_idx on public.transport_contracts(calculated_by);
create index transport_approver_idx on public.transport_contracts(approved_by);
create index transport_canceller_idx on public.transport_contracts(cancelled_by);
create table public.transport_adjustments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,contract_id uuid not null,
 concept text not null check(concept in ('loading','toll','waiting','extra_service','discount','damage','other')),
 amount numeric(22,2) not null check(amount<>0 and abs(amount)<1000000000000000),
 reason text not null check(length(trim(reason)) between 3 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 foreign key(organization_id,contract_id) references public.transport_contracts(organization_id,id)
);
create index transport_adjustments_contract_idx on public.transport_adjustments(organization_id,contract_id);
create index transport_adjustments_actor_idx on public.transport_adjustments(created_by);
create table public.transport_cash_entries (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,contract_id uuid not null,
 kind text not null check(kind in ('advance','payment','refund')),
 amount numeric(22,2) not null check(amount>0 and amount<1000000000000000),
 method text not null check(method in ('cash','transfer','other')),
 external_reference text not null check(length(trim(external_reference)) between 3 and 150),
 business_date date not null,notes text,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,external_reference),
 foreign key(organization_id,contract_id) references public.transport_contracts(organization_id,id)
);
create index transport_cash_contract_idx on public.transport_cash_entries(organization_id,contract_id);
create index transport_cash_actor_idx on public.transport_cash_entries(created_by);
do $$ declare t text; begin
 foreach t in array array['transport_contracts','transport_adjustments','transport_cash_entries'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy finance_read on public.%I for select to authenticated using (private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
  execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create view public.transport_balances with (security_invoker=true) as
select c.organization_id,c.id as contract_id,c.dispatch_id,c.beneficiary_id,c.currency_code,c.status,c.estimated_amount,c.final_amount,
 coalesce(x.advances,0) as advances,coalesce(x.payments,0) as payments,coalesce(x.refunds,0) as refunds,
 coalesce(x.advances,0)+coalesce(x.payments,0)-coalesce(x.refunds,0) as net_paid,
 case when c.status='settled' then greatest(c.final_amount-coalesce(x.advances,0)-coalesce(x.payments,0)+coalesce(x.refunds,0),0) end as amount_due,
 case when c.status in ('settled','cancelled') then greatest(coalesce(x.advances,0)+coalesce(x.payments,0)-coalesce(x.refunds,0)-case when c.status='cancelled' then 0 else c.final_amount end,0) end as amount_recoverable
from public.transport_contracts c left join lateral(
 select sum(amount) filter(where kind='advance') advances,sum(amount) filter(where kind='payment') payments,sum(amount) filter(where kind='refund') refunds
 from public.transport_cash_entries e where e.organization_id=c.organization_id and e.contract_id=c.id
) x on true;
revoke all on public.transport_balances from public,anon,authenticated;
grant select on public.transport_balances to authenticated;
create function private.transport_quantity(org uuid,trip uuid,stop uuid,u text,basis text,final boolean) returns numeric
 language plpgsql stable set search_path='' as $$
declare q numeric; n integer; begin
 if u not in ('trip','bag','crate','unit','kg','tonne') or basis not in ('shipped','accepted','presented') then raise exception 'unsupported rate basis' using errcode='22023'; end if;
 if basis<>'shipped' and u in ('kg','tonne','trip') then raise exception 'actual unloaded weight not captured'; end if;
 if u='trip' then return 1; end if;
 if u in ('kg','tonne') then
  select sum(weight_kg) into q from public.dispatch_items where organization_id=org and dispatch_id=trip and (stop is null or stop_id=stop);
  return coalesce(q,0)/case when u='tonne' then 1000 else 1 end;
 end if;
 select count(*) into n from public.dispatch_items i join public.presentations p on p.organization_id=i.organization_id and p.id=i.presentation_id where i.organization_id=org and i.dispatch_id=trip and (stop is null or i.stop_id=stop) and p.unit<>u;
 if n>0 then raise exception 'mixed presentation units require a weight or trip rate'; end if;
 select sum(case when not final or basis='shipped' then i.quantity when basis='accepted' then d.accepted_qty else d.accepted_qty+d.rejected_qty end)
 into q from public.dispatch_items i left join public.delivery_results d on d.organization_id=i.organization_id and d.item_id=i.id
 where i.organization_id=org and i.dispatch_id=trip and (stop is null or i.stop_id=stop);
 return coalesce(q,0);
end $$;
revoke all on function private.transport_quantity(uuid,uuid,uuid,text,text,boolean) from public,anon,authenticated;
create function private.finance_command(org uuid,req uuid,act text,p jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; c public.transport_contracts%rowtype;
 d public.dispatches%rowtype; s public.dispatch_stops%rowtype; cid uuid; trip uuid; stop uuid; party uuid; kind text; u text; basis text; rate numeric; qty numeric; currency char(3);
 adj jsonb; adjustment numeric; total_adj numeric:=0; base numeric; net numeric; amt numeric; result jsonb; cash_kind text; dispatch_status text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>65536 then raise exception 'invalid command' using errcode='22023'; end if;
 if act not in ('transport.create','transport.authorize','transport.calculate','transport.approve','transport.cancel','transport.advance','transport.pay','transport.refund') then raise exception 'unsupported finance command' using errcode='22023'; end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return prior.result;
 end if;
 if act='transport.create' then
  trip:=(p->>'dispatch_id')::uuid; stop:=(p->>'stop_id')::uuid; party:=(p->>'beneficiary_id')::uuid; kind:=p->>'kind'; basis:=p->>'quantity_basis';
  select * into strict d from public.dispatches where organization_id=org and id=trip;
  if d.status='cancelled' then raise exception 'cancelled dispatch'; end if;
  if not exists(select 1 from public.parties where organization_id=org and id=party and active) then raise exception 'invalid beneficiary'; end if;
  if kind='freight' then
   if stop is not null or basis is distinct from 'shipped' then raise exception 'invalid freight scope'; end if;
   if party<>d.driver_id and not exists(select 1 from public.party_roles where organization_id=org and party_id=party and role='carrier') and not exists(select 1 from public.vehicles where organization_id=org and id=d.vehicle_id and owner_party_id=party) then raise exception 'invalid freight beneficiary'; end if;
   u:=p->>'rate_unit';rate:=private.valid_price(p->>'unit_rate');
  elsif kind='unloading' then
   select * into strict s from public.dispatch_stops where organization_id=org and dispatch_id=trip and id=stop;
   if not exists(select 1 from public.party_roles where organization_id=org and party_id=party and role='unloader') then raise exception 'invalid unloading beneficiary'; end if;
   u:=s.unloading_unit;rate:=s.unloading_rate;
  else raise exception 'invalid transport kind'; end if;
  if u is null or rate is null or basis is null then raise exception 'agreed rate and basis required'; end if;
  qty:=private.transport_quantity(org,trip,stop,u,basis,false);
  if qty<=0 then raise exception 'no billable quantities'; end if;
  select currency_code into strict currency from public.organizations where id=org;
  insert into public.transport_contracts(organization_id,dispatch_id,stop_id,beneficiary_id,kind,currency_code,rate_unit,quantity_basis,unit_rate,estimated_quantity,created_by)
  values(org,trip,stop,party,kind,currency,u,basis,rate,qty,actor) returning id into cid;
  result:=jsonb_build_object('id',cid);
 else
  cid:=(p->>'id')::uuid;
  select * into strict c from public.transport_contracts where organization_id=org and id=cid for update;
  select status into strict dispatch_status from public.dispatches where organization_id=org and id=c.dispatch_id;
  select coalesce(sum(case when e.kind='refund' then -e.amount else e.amount end),0) into net from public.transport_cash_entries e where organization_id=org and contract_id=cid;
  if act='transport.authorize' then
   if c.status<>'draft' or dispatch_status='cancelled' then raise exception 'contract cannot be authorized'; end if;
   if c.created_by=actor then raise exception 'independent authorization required' using errcode='42501'; end if;
   update public.transport_contracts set status='authorized',authorized_by=actor,authorized_at=now() where organization_id=org and id=cid;
  elsif act='transport.calculate' then
   if c.status<>'authorized' or dispatch_status not in ('delivered','delivered_with_exceptions') then raise exception 'completed dispatch and authorized contract required'; end if;
   if jsonb_typeof(coalesce(p->'adjustments','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'adjustments','[]'::jsonb))>50 then raise exception 'invalid adjustments'; end if;
   qty:=private.transport_quantity(org,c.dispatch_id,c.stop_id,c.rate_unit,c.quantity_basis,true);
   base:=round(qty*c.unit_rate,2);
   for adj in select value from jsonb_array_elements(coalesce(p->'adjustments','[]'::jsonb)) loop
    if (adj->>'amount') is null or (adj->>'amount') !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid adjustment amount'; end if;
    adjustment:=(adj->>'amount')::numeric;
    if ((adj->>'concept') in ('discount','damage') and adjustment>=0) or ((adj->>'concept') in ('loading','toll','waiting','extra_service') and adjustment<=0) then raise exception 'invalid adjustment direction'; end if;
    insert into public.transport_adjustments(organization_id,contract_id,concept,amount,reason,created_by) values(org,cid,adj->>'concept',adjustment,trim(adj->>'reason'),actor);
    total_adj:=total_adj+adjustment;
   end loop;
   if base+total_adj<0 then raise exception 'negative settlement'; end if;
   update public.transport_contracts set status='settlement_draft',final_quantity=qty,base_amount=base,adjustment_total=total_adj,final_amount=base+total_adj,calculated_by=actor,calculated_at=now() where organization_id=org and id=cid;
  elsif act='transport.approve' then
   if c.status<>'settlement_draft' then raise exception 'settlement draft required'; end if;
   if c.calculated_by=actor then raise exception 'independent approval required' using errcode='42501'; end if;
   update public.transport_contracts set status='settled',approved_by=actor,approved_at=now() where organization_id=org and id=cid;
  elsif act='transport.cancel' then
   if c.status not in ('draft','authorized') or net<>0 or (c.status='authorized' and dispatch_status<>'cancelled') or length(trim(coalesce(p->>'reason','')))<3 then raise exception 'cancellation requires draft or cancelled dispatch, no outstanding advance, and reason'; end if;
   update public.transport_contracts set status='cancelled',cancelled_by=actor,cancelled_at=now(),cancel_reason=trim(p->>'reason') where organization_id=org and id=cid;
  else
   if (p->>'amount') is null or (p->>'amount') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid payment amount'; end if;
   amt:=(p->>'amount')::numeric;
   if amt<=0 then raise exception 'invalid payment amount'; end if;
   if act='transport.advance' then
    if c.status<>'authorized' or dispatch_status='cancelled' or net+amt>c.estimated_amount then raise exception 'advance exceeds authorized balance'; end if;
    cash_kind:='advance';
   elsif act='transport.pay' then
    if c.status<>'settled' or net+amt>c.final_amount then raise exception 'payment exceeds approved balance'; end if;
    cash_kind:='payment';
   else
    if (c.status='settled' and amt<=net-c.final_amount) or (c.status='authorized' and dispatch_status='cancelled' and amt<=net) then cash_kind:='refund';
    else raise exception 'refund exceeds recoverable amount'; end if;
   end if;
   if (p->>'business_date')::date>(now() at time zone (select timezone from public.organizations where id=org))::date then raise exception 'payment date cannot be in the future'; end if;
   insert into public.transport_cash_entries(organization_id,contract_id,kind,amount,method,external_reference,business_date,notes,created_by)
   values(org,cid,cash_kind,amt,p->>'method',upper(trim(p->>'external_reference')),(p->>'business_date')::date,nullif(trim(p->>'notes'),''),actor);
  end if;
  result:=jsonb_build_object('id',cid);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.finance_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.finance_command(uuid,uuid,text,jsonb) to authenticated;
create function public.finance_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.finance_command(org,req,act,p) $$;
revoke all on function public.finance_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.finance_command(uuid,uuid,text,jsonb) to authenticated;

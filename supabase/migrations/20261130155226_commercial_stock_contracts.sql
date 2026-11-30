-- Commercial contracts and stock journal. All writes use the command gateway.
create table public.purchase_orders (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 branch_id uuid not null, supplier_id uuid not null,
 modality text not null check(modality in ('direct','consignment','commission')),
 pricing text not null check(pricing in ('fixed','open')),
 currency_code char(3) not null, business_date date not null, reference text,
 status text not null default 'open' check(status in ('open','closed','cancelled')),
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,id,branch_id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,supplier_id) references public.parties(organization_id,id)
);
create table public.purchase_lines (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, purchase_id uuid not null,
 product_id uuid not null,presentation_id uuid not null,
 ordered_qty numeric(14,3) not null check(ordered_qty>0 and ordered_qty<1000000000),
 received_qty numeric(14,3) not null default 0 check(received_qty>=0 and received_qty<=ordered_qty),
 unit_price numeric(18,4) check(unit_price>=0 and unit_price<1000000000000),
 unique(organization_id,id),unique(organization_id,id,product_id,presentation_id),
 foreign key(organization_id,purchase_id) references public.purchase_orders(organization_id,id),
 foreign key(organization_id,product_id,presentation_id) references public.presentations(organization_id,product_id,id)
);
create table public.stock_lots (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 branch_id uuid not null, purchase_line_id uuid not null, product_id uuid not null,presentation_id uuid not null,
 lot_code text not null check(length(trim(lot_code)) between 1 and 100),
 received_qty numeric(14,3) not null check(received_qty>0 and received_qty<1000000000),
 received_kg numeric(14,3) not null check(received_kg>0 and received_kg<1000000000),
 on_hand_qty numeric(14,3) not null check(on_hand_qty>=0 and on_hand_qty<=received_qty),
 reserved_qty numeric(14,3) not null default 0 check(reserved_qty>=0 and reserved_qty<=on_hand_qty),
 on_hand_kg numeric(14,3) not null check(on_hand_kg>=0 and on_hand_kg<=received_kg),
 reserved_kg numeric(14,3) not null default 0 check(reserved_kg>=0 and reserved_kg<=on_hand_kg),
 origin text, harvested_on date, quality_notes text,
 received_at timestamptz not null default now(), unique(organization_id,id),unique(organization_id,lot_code),
 unique(organization_id,id,product_id,presentation_id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,purchase_line_id,product_id,presentation_id) references public.purchase_lines(organization_id,id,product_id,presentation_id)
);
create table public.sale_orders (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 customer_id uuid not null, pricing text not null check(pricing in ('fixed','open')),
 currency_code char(3) not null,business_date date not null,reference text,
 status text not null default 'open' check(status in ('open','closed','cancelled')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,id,customer_id),
 foreign key(organization_id,customer_id) references public.parties(organization_id,id)
);
create table public.sale_lines (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,sale_id uuid not null,product_id uuid not null,presentation_id uuid not null,
 ordered_qty numeric(14,3) not null check(ordered_qty>0 and ordered_qty<1000000000),
 reserved_qty numeric(14,3) not null default 0 check(reserved_qty>=0),
 shipped_qty numeric(14,3) not null default 0 check(shipped_qty>=0),
 unit_price numeric(18,4) check(unit_price>=0 and unit_price<1000000000000),
 check(reserved_qty+shipped_qty<=ordered_qty),
 unique(organization_id,id),unique(organization_id,id,product_id,presentation_id),
 foreign key(organization_id,sale_id) references public.sale_orders(organization_id,id),
 foreign key(organization_id,product_id,presentation_id) references public.presentations(organization_id,product_id,id)
);
create table public.stock_movements (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, lot_id uuid not null,
 kind text not null check(kind in ('receipt','reserve','release','ship')),
 quantity numeric(14,3) not null check(quantity>0 and quantity<1000000000),
 weight_kg numeric(14,3) not null check(weight_kg>0 and weight_kg<1000000000),
 reference_id uuid not null, actor_id uuid not null references auth.users(id), occurred_at timestamptz not null default now(),
 unique(organization_id,kind,reference_id),foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id)
);
create table private.command_requests (
 organization_id uuid not null references public.organizations(id), request_id uuid not null,
 actor_id uuid not null references auth.users(id), action text not null, payload jsonb not null,
 result jsonb,created_at timestamptz not null default now(), primary key(organization_id,request_id)
);
revoke all on private.command_requests from public,anon,authenticated;
alter table private.command_requests enable row level security;
create index purchase_orders_supplier_idx on public.purchase_orders(organization_id,supplier_id);
create index purchase_orders_branch_idx on public.purchase_orders(organization_id,branch_id);
create index purchase_orders_actor_idx on public.purchase_orders(created_by);
create index purchase_lines_order_idx on public.purchase_lines(organization_id,purchase_id);
create index purchase_lines_product_idx on public.purchase_lines(organization_id,product_id,presentation_id);
create index stock_lots_purchase_idx on public.stock_lots(organization_id,purchase_line_id,product_id,presentation_id);
create index stock_lots_branch_idx on public.stock_lots(organization_id,branch_id,product_id,presentation_id);
create index sale_orders_customer_idx on public.sale_orders(organization_id,customer_id);
create index sale_orders_actor_idx on public.sale_orders(created_by);
create index sale_lines_order_idx on public.sale_lines(organization_id,sale_id);
create index sale_lines_product_idx on public.sale_lines(organization_id,product_id,presentation_id);
create index stock_movements_lot_idx on public.stock_movements(organization_id,lot_id,occurred_at);
create index stock_movements_actor_idx on public.stock_movements(actor_id);
create index command_requests_actor_idx on private.command_requests(actor_id);
do $$ declare t text; roles text; begin
 foreach t in array array['purchase_orders','purchase_lines','stock_lots','sale_orders','sale_lines','stock_movements'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  if t in ('stock_lots','stock_movements') then roles:='ARRAY[''owner'',''admin'',''commercial'',''logistics'',''accountant'']';
  else roles:='ARRAY[''owner'',''admin'',''commercial'',''accountant'']'; end if;
  execute format('create policy tenant_read on public.%I for select to authenticated using (private.has_role(organization_id,%s))',t,roles);
  execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create function private.valid_qty(v text, whole boolean default false) returns numeric language plpgsql immutable set search_path='' as $$
declare q numeric; begin
 if v is null or v !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid quantity' using errcode='22023'; end if;
 q:=v::numeric;
 if q<=0 or (whole and q<>trunc(q)) then raise exception 'invalid quantity' using errcode='22023'; end if;
 return q; end $$;
create function private.valid_price(v text) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if v is null then return null; end if;
 if v !~ '^[0-9]{1,12}(\.[0-9]{1,4})?$' then raise exception 'invalid price' using errcode='22023'; end if;
 return v::numeric; end $$;
create function private.commercial_command(org uuid, act text, p jsonb) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare actor uuid:=auth.uid(); row_id uuid; line jsonb; pr uuid; pres uuid; unit_type text; qty numeric; kg numeric; price numeric;
 order_mode text; currency char(3); branch uuid; supplier uuid; customer uuid; purchase public.purchase_orders%rowtype; pl public.purchase_lines%rowtype; ids jsonb:='[]';
begin
 if actor is null then raise exception 'authentication required' using errcode='42501'; end if;
 if act in ('purchase.create','sale.create','purchase.close','sale.close','purchase.cancel','sale.cancel') then
  if not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501'; end if;
 elsif act='stock.receive' then
  if not private.has_role(org,array['owner','admin','commercial','logistics']) then raise exception 'not authorized' using errcode='42501'; end if;
 else raise exception 'unsupported commercial command' using errcode='22023'; end if;
 if act in ('purchase.create','sale.create') then
  order_mode:=p->>'pricing';
  if order_mode is null or order_mode not in ('fixed','open') then raise exception 'invalid pricing' using errcode='22023'; end if;
  if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 1 and 100 then raise exception '1 to 100 lines required' using errcode='22023'; end if;
  select currency_code into strict currency from public.organizations where id=org;
  if act='purchase.create' then
   branch:=(p->>'branch_id')::uuid; supplier:=(p->>'supplier_id')::uuid;
   if not exists(select 1 from public.branches where organization_id=org and id=branch and active) then raise exception 'invalid branch'; end if;
   if not exists(select 1 from public.parties t join public.party_roles r on r.organization_id=t.organization_id and r.party_id=t.id where t.organization_id=org and t.id=supplier and t.active and r.role in ('producer','supplier')) then raise exception 'invalid supplier'; end if;
   insert into public.purchase_orders(organization_id,branch_id,supplier_id,modality,pricing,currency_code,business_date,reference,created_by)
   values(org,branch,supplier,p->>'modality',order_mode,currency,(p->>'business_date')::date,nullif(trim(p->>'reference'),''),actor) returning id into row_id;
  else
   customer:=(p->>'customer_id')::uuid;
   if not exists(select 1 from public.parties t join public.party_roles r on r.organization_id=t.organization_id and r.party_id=t.id where t.organization_id=org and t.id=customer and t.active and r.role='customer') then raise exception 'invalid customer'; end if;
   insert into public.sale_orders(organization_id,customer_id,pricing,currency_code,business_date,reference,created_by)
   values(org,customer,order_mode,currency,(p->>'business_date')::date,nullif(trim(p->>'reference'),''),actor) returning id into row_id;
  end if;
  for line in select value from jsonb_array_elements(p->'lines') loop
   pr:=(line->>'product_id')::uuid; pres:=(line->>'presentation_id')::uuid;
   select a.unit into strict unit_type from public.presentations a join public.products b on b.organization_id=a.organization_id and b.id=a.product_id
   where a.organization_id=org and a.product_id=pr and a.id=pres and a.active and b.active;
   qty:=private.valid_qty(line->>'quantity',unit_type in ('bag','crate','unit')); price:=private.valid_price(line->>'unit_price');
   if (order_mode='fixed' and price is null) or (order_mode='open' and price is not null) then raise exception 'price inconsistent with pricing mode'; end if;
   if act='purchase.create' then
    insert into public.purchase_lines(organization_id,purchase_id,product_id,presentation_id,ordered_qty,unit_price) values(org,row_id,pr,pres,qty,price) returning id into pr;
   else
    insert into public.sale_lines(organization_id,sale_id,product_id,presentation_id,ordered_qty,unit_price) values(org,row_id,pr,pres,qty,price) returning id into pr;
   end if;
   ids:=ids||jsonb_build_array(pr);
  end loop;
  return jsonb_build_object('id',row_id,'line_ids',ids);
 elsif act='stock.receive' then
  select * into strict pl from public.purchase_lines where organization_id=org and id=(p->>'purchase_line_id')::uuid for update;
  select * into strict purchase from public.purchase_orders where organization_id=org and id=pl.purchase_id;
  if purchase.status<>'open' then raise exception 'purchase is not open'; end if;
  select unit into strict unit_type from public.presentations where organization_id=org and id=pl.presentation_id;
  qty:=private.valid_qty(p->>'quantity',unit_type in ('bag','crate','unit')); kg:=private.valid_qty(p->>'weight_kg');
  if pl.received_qty+qty>pl.ordered_qty then raise exception 'receipt exceeds purchase'; end if;
  if unit_type='kg' and qty<>kg then raise exception 'kg quantity must equal actual weight'; end if;
  if unit_type='tonne' and qty*1000<>kg then raise exception 'tonne quantity must equal actual weight'; end if;
  insert into public.stock_lots(organization_id,branch_id,purchase_line_id,product_id,presentation_id,lot_code,received_qty,received_kg,on_hand_qty,on_hand_kg,origin,harvested_on,quality_notes)
  values(org,purchase.branch_id,pl.id,pl.product_id,pl.presentation_id,trim(p->>'lot_code'),qty,kg,qty,kg,nullif(trim(p->>'origin'),''),(p->>'harvested_on')::date,nullif(trim(p->>'quality_notes'),''))
  returning id into row_id;
  update public.purchase_lines set received_qty=received_qty+qty where organization_id=org and id=pl.id;
  insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id) values(org,row_id,'receipt',qty,kg,row_id,actor);
  return jsonb_build_object('id',row_id);
 elsif act in ('purchase.close','purchase.cancel') then
  row_id:=(p->>'id')::uuid;
  select * into strict purchase from public.purchase_orders where organization_id=org and id=row_id for update;
  if purchase.status<>'open' then raise exception 'purchase is not open'; end if;
  if act='purchase.close' and exists(select 1 from public.purchase_lines where organization_id=org and purchase_id=row_id and received_qty<>ordered_qty) then raise exception 'purchase has pending quantities'; end if;
  if act='purchase.cancel' and exists(select 1 from public.purchase_lines where organization_id=org and purchase_id=row_id and received_qty>0) then raise exception 'purchase already received'; end if;
  update public.purchase_orders set status=case when act='purchase.close' then 'closed' else 'cancelled' end where organization_id=org and id=row_id;
  return jsonb_build_object('id',row_id);
 else
  row_id:=(p->>'id')::uuid;
  if not exists(select 1 from public.sale_orders where organization_id=org and id=row_id and status='open') then raise exception 'sale is not open'; end if;
  if act='sale.close' and exists(select 1 from public.sale_lines where organization_id=org and sale_id=row_id and (shipped_qty<>ordered_qty or reserved_qty<>0)) then raise exception 'sale has pending quantities'; end if;
  if act='sale.cancel' and exists(select 1 from public.sale_lines where organization_id=org and sale_id=row_id and (shipped_qty>0 or reserved_qty>0)) then raise exception 'sale has allocations'; end if;
  update public.sale_orders set status=case when act='sale.close' then 'closed' else 'cancelled' end where organization_id=org and id=row_id;
  return jsonb_build_object('id',row_id);
 end if;
end $$;
revoke all on function private.valid_qty(text,boolean),private.valid_price(text),private.commercial_command(uuid,text,jsonb) from public,anon,authenticated;
create function private.execute_operation(org uuid, req uuid, act text, p jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); existing private.command_requests%rowtype; answer jsonb; begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>262144 then raise exception 'invalid command' using errcode='22023'; end if;
 -- Serialize mutations per organization; a later ADR may replace with ordered aggregate locks.
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 select * into existing from private.command_requests where organization_id=org and request_id=req;
 if found then
  if existing.actor_id<>actor or existing.action<>act or existing.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return existing.result;
 end if;
 answer:=private.commercial_command(org,act,p);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.execute_operation(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.execute_operation(uuid,uuid,text,jsonb) to authenticated;
create function public.execute_operation(org uuid, req uuid, act text, p jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select private.execute_operation(org,req,act,p) $$;
revoke all on function public.execute_operation(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.execute_operation(uuid,uuid,text,jsonb) to authenticated;

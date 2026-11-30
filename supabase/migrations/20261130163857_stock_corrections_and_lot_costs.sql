-- Operational stock corrections and managerial lot costing.
alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check(kind in ('receipt','reserve','release','ship','loss','return'));
create table public.stock_corrections (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),lot_id uuid not null,dispatch_item_id uuid,
 kind text not null check(kind in ('warehouse_loss','delivery_return','delivery_loss')),
 quantity numeric(14,3) not null check(quantity>0),weight_kg numeric(14,3),
 reason text not null check(length(trim(reason)) between 3 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,dispatch_item_id) references public.dispatch_items(organization_id,id),
 check((kind='warehouse_loss')=(dispatch_item_id is null)),
 check((kind='delivery_loss' and weight_kg is null) or (kind<>'delivery_loss' and weight_kg>0 and weight_kg is not null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create index stock_corrections_lot_idx on public.stock_corrections(organization_id,lot_id);
create index stock_corrections_item_idx on public.stock_corrections(organization_id,dispatch_item_id);
create index stock_corrections_actor_idx on public.stock_corrections(created_by);
create index stock_corrections_reviewer_idx on public.stock_corrections(reviewed_by);
create table public.lot_cost_additions (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),lot_id uuid not null,
 concept text not null check(concept in ('inbound_freight','handling','packaging','other_acquisition')),
 amount numeric(22,2) not null check(amount>0),currency_code char(3) not null,
 external_reference text not null check(length(trim(external_reference)) between 3 and 150),
 reason text not null check(length(trim(reason)) between 3 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index lot_cost_reference_once on public.lot_cost_additions(organization_id,external_reference) where status<>'rejected';
create index lot_cost_additions_lot_idx on public.lot_cost_additions(organization_id,lot_id);
create index lot_cost_additions_actor_idx on public.lot_cost_additions(created_by);
create index lot_cost_additions_reviewer_idx on public.lot_cost_additions(reviewed_by);
do $$ declare t text;begin
 foreach t in array array['stock_corrections','lot_cost_additions'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create policy corrections_read on public.stock_corrections for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant','logistics']));
create policy cost_read on public.lot_cost_additions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create function private.stock_cost_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; answer jsonb; rid uuid; lot public.stock_lots%rowtype; item public.dispatch_items%rowtype;
 correction public.stock_corrections%rowtype; addition public.lot_cost_additions%rowtype; kind_value text; unit_value text; qty numeric; kg numeric; returned numeric; losses numeric; rejected numeric; missing numeric; used_weight numeric; note text; amount_value numeric; curr char(3); mode_value text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if act not in ('correction.create','correction.approve','correction.reject','cost.create','cost.approve','cost.reject') or act is null or req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16384 then raise exception 'invalid command' using errcode='22023';end if;
 if act like 'cost.%' and not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if act like 'correction.%' and act<>'correction.create' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if act='correction.create' and not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select currency_code into curr from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='cost.create' then
  select l.* into strict lot from public.stock_lots l join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where l.organization_id=org and l.id=(p->>'lot_id')::uuid and po.modality='direct' and po.currency_code=curr;
  amount_value:=private.treasury_amount(p->>'amount');
  insert into public.lot_cost_additions(organization_id,lot_id,concept,amount,currency_code,external_reference,reason,created_by)
  values(org,lot.id,p->>'concept',amount_value,curr,upper(trim(p->>'external_reference')),trim(p->>'reason'),actor) returning id into rid;
 elsif act in ('cost.approve','cost.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict addition from public.lot_cost_additions where organization_id=org and id=rid and status='draft';
  if addition.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='cost.reject' and length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
  update public.lot_cost_additions set status=case when act='cost.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
 else
  if act='correction.create' then
   kind_value:=p->>'kind';
   if kind_value='warehouse_loss' then
    select * into strict lot from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid;
   elsif kind_value in ('delivery_return','delivery_loss') then
    select * into strict item from public.dispatch_items where organization_id=org and id=(p->>'dispatch_item_id')::uuid;
    select * into strict lot from public.stock_lots where organization_id=org and id=item.lot_id;
   else raise exception 'invalid stock correction kind';end if;
   select unit into strict unit_value from public.presentations where organization_id=org and id=lot.presentation_id;
   qty:=private.valid_qty(p->>'quantity',unit_value in ('bag','crate','unit'));
   kg:=case when kind_value<>'delivery_loss' then private.valid_qty(p->>'weight_kg') end;
   insert into public.stock_corrections(organization_id,lot_id,dispatch_item_id,kind,quantity,weight_kg,reason,created_by) values(org,lot.id,item.id,kind_value,qty,kg,trim(p->>'reason'),actor) returning id into rid;
  else
   rid:=(p->>'id')::uuid;
   select * into strict correction from public.stock_corrections where organization_id=org and id=rid and status='draft';
   if correction.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   note:=nullif(trim(p->>'reason'),'');
   if act='correction.reject' then
    if length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
    update public.stock_corrections set status='rejected',reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
   end if;
   kind_value:=correction.kind;qty:=correction.quantity;kg:=correction.weight_kg;
   select * into strict lot from public.stock_lots where organization_id=org and id=correction.lot_id for update;
   if correction.dispatch_item_id is not null then select * into strict item from public.dispatch_items where organization_id=org and id=correction.dispatch_item_id;end if;
  end if;
  if act<>'correction.reject' then
   select unit into strict unit_value from public.presentations where organization_id=org and id=lot.presentation_id;
   if kg is not null and ((unit_value='kg' and qty<>kg) or (unit_value='tonne' and qty*1000<>kg)) then raise exception 'weight inconsistent with presentation';end if;
   if kind_value='warehouse_loss' then
    if qty>lot.on_hand_qty-lot.reserved_qty or kg>lot.on_hand_kg-lot.reserved_kg then raise exception 'loss exceeds available stock';end if;
    if (qty=lot.on_hand_qty-lot.reserved_qty) is distinct from (kg=lot.on_hand_kg-lot.reserved_kg) then raise exception 'correction would strand quantity or weight';end if;
   else
    select dr.rejected_qty,dr.missing_qty into strict rejected,missing from public.delivery_results dr join public.dispatches d on d.organization_id=dr.organization_id and d.id=dr.dispatch_id where dr.organization_id=org and dr.item_id=item.id and d.status in ('delivered','delivered_with_exceptions');
    select coalesce(sum(quantity) filter(where kind='delivery_return'),0),coalesce(sum(quantity) filter(where kind='delivery_loss'),0),coalesce(sum(weight_kg) filter(where kind='delivery_return'),0) into returned,losses,used_weight from public.stock_corrections where organization_id=org and dispatch_item_id=item.id and status='approved';
    if kind_value='delivery_return' and (returned+qty>rejected or used_weight+kg>item.weight_kg or lot.on_hand_qty+qty>lot.received_qty or lot.on_hand_kg+kg>lot.received_kg) then raise exception 'return exceeds rejected quantity or lot capacity';end if;
    if returned+losses+qty>rejected+missing then raise exception 'correction exceeds delivery differences';end if;
   end if;
   if act='correction.approve' then
    if kind_value='warehouse_loss' then
     update public.stock_lots set on_hand_qty=on_hand_qty-qty,on_hand_kg=on_hand_kg-kg where organization_id=org and id=lot.id;
     insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id) values(org,lot.id,'loss',qty,kg,rid,actor);
    elsif kind_value='delivery_return' then
     update public.stock_lots set on_hand_qty=on_hand_qty+qty,on_hand_kg=on_hand_kg+kg where organization_id=org and id=lot.id;
     insert into public.stock_movements(organization_id,lot_id,kind,quantity,weight_kg,reference_id,actor_id) values(org,lot.id,'return',qty,kg,rid,actor);
    end if;
    update public.stock_corrections set status='approved',reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
   end if;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.stock_cost_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.stock_cost_command(uuid,uuid,text,jsonb) to authenticated;
create function public.stock_cost_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.stock_cost_command(org,req,act,p)$$;
revoke all on function public.stock_cost_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.stock_cost_command(uuid,uuid,text,jsonb) to authenticated;

create or replace function private.stock_cost_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
    if kind_value='delivery_return' and (returned+qty>rejected or used_weight+kg>item.weight_kg or (returned+qty<item.quantity and used_weight+kg>=item.weight_kg) or lot.on_hand_qty+qty>lot.received_qty or lot.on_hand_kg+kg>lot.received_kg) then raise exception 'return exceeds rejected quantity or lot capacity';end if;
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
create or replace view public.delivery_difference_balances with(security_invoker=true) as
 select i.organization_id,i.id as dispatch_item_id,i.dispatch_id,i.lot_id,i.quantity as shipped_qty,i.weight_kg as shipped_kg,d.accepted_qty,d.rejected_qty,d.missing_qty,
 coalesce(c.returned,0) as returned_qty,coalesce(c.losses,0) as loss_qty,
 d.rejected_qty+d.missing_qty-coalesce(c.returned,0)-coalesce(c.losses,0) as unresolved_qty
 from public.dispatch_items i join public.delivery_results d on d.organization_id=i.organization_id and d.item_id=i.id
 left join lateral(select sum(quantity) filter(where kind='delivery_return') returned,sum(quantity) filter(where kind='delivery_loss') losses from public.stock_corrections c where c.organization_id=i.organization_id and c.dispatch_item_id=i.id and c.status='approved') c on true
 where exists(select 1 from public.dispatches t where t.organization_id=i.organization_id and t.id=i.dispatch_id and t.status in ('delivered','delivered_with_exceptions')) and private.has_role(i.organization_id,array['owner','admin','accountant','logistics']);

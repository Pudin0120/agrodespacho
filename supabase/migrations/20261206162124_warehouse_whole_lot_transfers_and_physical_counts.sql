create table public.warehouse_transfers(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,lot_id uuid not null,from_branch_id uuid not null,to_branch_id uuid not null,
 quantity numeric(12,3) not null check(quantity>0),weight_kg numeric(12,3) not null check(weight_kg>0),
 status text not null default 'pending' check(status in ('pending','received','cancelled')),revision int not null default 1 check(revision>0),
 reason text not null check(length(reason) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 resolved_by uuid references auth.users(id),resolved_at timestamptz,resolution_note text,
 unique(organization_id,id),foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,from_branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,to_branch_id) references public.branches(organization_id,id),
 check(from_branch_id<>to_branch_id),
 check((status='pending' and resolved_by is null and resolved_at is null and resolution_note is null) or (status<>'pending' and resolved_by is not null and resolved_at is not null and length(resolution_note) between 5 and 500)),
 check(status<>'received' or resolved_by<>created_by)
);
create unique index warehouse_transfer_pending_lot_idx on public.warehouse_transfers(organization_id,lot_id) where status='pending';
create index warehouse_transfer_lot_idx on public.warehouse_transfers(organization_id,lot_id);
create index warehouse_transfer_from_idx on public.warehouse_transfers(organization_id,from_branch_id);
create index warehouse_transfer_to_idx on public.warehouse_transfers(organization_id,to_branch_id);
create index warehouse_transfer_creator_idx on public.warehouse_transfers(created_by);
create index warehouse_transfer_resolver_idx on public.warehouse_transfers(resolved_by);
create table public.warehouse_counts(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,lot_id uuid not null,branch_id uuid not null,
 expected_qty numeric(12,3) not null check(expected_qty>=0),expected_kg numeric(12,3) not null check(expected_kg>=0),
 counted_qty numeric(12,3) not null check(counted_qty>=0),counted_kg numeric(12,3) not null check(counted_kg>=0),
 status text not null default 'pending' check(status in ('pending','matched','discrepancy','loss_applied','rejected')),
 revision int not null default 1 check(revision>0),
 note text not null check(length(note) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,correction_id uuid,
 unique(organization_id,id),foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,correction_id) references public.stock_corrections(organization_id,id),
 check((counted_qty=0)=(counted_kg=0)),
 check((status='pending' and reviewed_by is null and reviewed_at is null and review_note is null) or (status<>'pending' and reviewed_by is not null and reviewed_by<>created_by and reviewed_at is not null and length(review_note) between 5 and 500)),
 check((status='loss_applied')=(correction_id is not null))
);
create unique index warehouse_count_pending_lot_idx on public.warehouse_counts(organization_id,lot_id) where status='pending';
create index warehouse_count_lot_idx on public.warehouse_counts(organization_id,lot_id);
create index warehouse_count_branch_idx on public.warehouse_counts(organization_id,branch_id);
create index warehouse_count_creator_idx on public.warehouse_counts(created_by);
create index warehouse_count_reviewer_idx on public.warehouse_counts(reviewed_by);
create unique index warehouse_count_correction_idx on public.warehouse_counts(organization_id,correction_id) where correction_id is not null;
alter table public.warehouse_transfers enable row level security;
alter table public.warehouse_counts enable row level security;
revoke all on public.warehouse_transfers,public.warehouse_counts from public,anon,authenticated;
grant select on public.warehouse_transfers,public.warehouse_counts to authenticated;
create policy warehouse_transfer_read on public.warehouse_transfers for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create policy warehouse_count_read on public.warehouse_counts for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create trigger warehouse_transfers_audit after insert or update on public.warehouse_transfers for each row execute function private.audit_change();
create trigger warehouse_counts_audit after insert or update on public.warehouse_counts for each row execute function private.audit_change();

create function private.guard_warehouse_transfer_movement() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.warehouse_transfers t where t.organization_id=new.organization_id and t.lot_id=new.lot_id and t.status='pending') then raise exception 'lot has pending warehouse transfer' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_warehouse_transfer_movement() from public,anon,authenticated;
create trigger guard_warehouse_transfer_movement before insert on public.stock_movements for each row execute function private.guard_warehouse_transfer_movement();

create function private.warehouse_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;l public.stock_lots%rowtype;t public.warehouse_transfers%rowtype;c public.warehouse_counts%rowtype;
 rid uuid;dest uuid;expected int;note_value text;unit_value text;qty numeric;kg numeric;loss_qty numeric;loss_kg numeric;answer jsonb;outcome text;correction_key uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('warehouse.transfer_start','warehouse.transfer_receive','warehouse.transfer_cancel','warehouse.count_record','warehouse.count_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid warehouse request' using errcode='22023';end if;
 if act='warehouse.count_review' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act='warehouse.count_review' then array['owner','admin'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'warehouse note required' using errcode='22023';end if;
 if act in ('warehouse.transfer_receive','warehouse.transfer_cancel','warehouse.count_review') then
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid warehouse revision' using errcode='22023';end if;expected:=(p->>'revision')::int;
 end if;
 if act='warehouse.transfer_start' then
  if (p-array['lot_id','to_branch_id','note'])<>'{}'::jsonb then raise exception 'invalid warehouse request' using errcode='22023';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid for update;
  dest:=(p->>'to_branch_id')::uuid;
  if dest=l.branch_id or not exists(select 1 from public.branches where organization_id=org and id=dest and active) then raise exception 'invalid transfer destination' using errcode='22023';end if;
  if not private.opening_lot_operable(org,l.id) or l.on_hand_qty<=0 or l.on_hand_kg<=0 or l.reserved_qty<>0 or l.reserved_kg<>0 then raise exception 'transfer requires unreserved operable stock' using errcode='22023';end if;
  -- Preserve the delivery-return origin: do not relocate lots with unresolved or live commercial deliveries.
  if exists(select 1 from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id where i.organization_id=org and i.lot_id=l.id and d.status in ('reserved','in_transit','delivered_with_exceptions')) then raise exception 'lot has unresolved dispatch history' using errcode='22023';end if;
  if exists(select 1 from public.stock_corrections where organization_id=org and lot_id=l.id and status='draft') or exists(select 1 from public.warehouse_counts where organization_id=org and lot_id=l.id and status='pending') then raise exception 'lot has pending reconciliation' using errcode='22023';end if;
  insert into public.warehouse_transfers(organization_id,lot_id,from_branch_id,to_branch_id,quantity,weight_kg,reason,created_by)
  values(org,l.id,l.branch_id,dest,l.on_hand_qty,l.on_hand_kg,note_value,actor) returning id into rid;
 elsif act in ('warehouse.transfer_receive','warehouse.transfer_cancel') then
  if (p-array['id','revision','note'])<>'{}'::jsonb then raise exception 'invalid warehouse request' using errcode='22023';end if;
  select * into strict t from public.warehouse_transfers where organization_id=org and id=(p->>'id')::uuid for update;
  if t.status<>'pending' or t.revision<>expected then raise exception 'warehouse revision changed' using errcode='22023';end if;
  if act='warehouse.transfer_receive' then
   if actor=t.created_by then raise exception 'independent transfer receipt required' using errcode='42501';end if;
   select * into strict l from public.stock_lots where organization_id=org and id=t.lot_id for update;
   if l.branch_id<>t.from_branch_id or l.on_hand_qty<>t.quantity or l.on_hand_kg<>t.weight_kg or l.reserved_qty<>0 or l.reserved_kg<>0 then raise exception 'transfer stock changed' using errcode='22023';end if;
   if not exists(select 1 from public.branches where organization_id=org and id=t.to_branch_id and active) then raise exception 'invalid transfer destination' using errcode='22023';end if;
   update public.stock_lots set branch_id=t.to_branch_id where organization_id=org and id=l.id;
  end if;
  update public.warehouse_transfers set status=case when act='warehouse.transfer_receive' then 'received' else 'cancelled' end,revision=revision+1,resolved_by=actor,resolved_at=clock_timestamp(),resolution_note=note_value where id=t.id returning id into rid;
 elsif act='warehouse.count_record' then
  if (p-array['lot_id','counted_qty','counted_kg','note'])<>'{}'::jsonb or coalesce(p->>'counted_qty','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' or coalesce(p->>'counted_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid warehouse count' using errcode='22023';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=(p->>'lot_id')::uuid for update;
  if exists(select 1 from public.warehouse_transfers where organization_id=org and lot_id=l.id and status='pending') then raise exception 'lot has pending warehouse transfer' using errcode='22023';end if;
  qty:=(p->>'counted_qty')::numeric;kg:=(p->>'counted_kg')::numeric;
  select unit into strict unit_value from public.presentations where organization_id=org and id=l.presentation_id;
  if (qty=0)<>(kg=0) or (unit_value in ('bag','crate','unit') and trunc(qty)<>qty) or (unit_value='kg' and qty<>kg) or (unit_value='tonne' and qty*1000<>kg) then raise exception 'invalid warehouse count' using errcode='22023';end if;
  insert into public.warehouse_counts(organization_id,lot_id,branch_id,expected_qty,expected_kg,counted_qty,counted_kg,note,created_by)
  values(org,l.id,l.branch_id,l.on_hand_qty,l.on_hand_kg,qty,kg,note_value,actor) returning id into rid;
 else
  if (p-array['id','revision','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('reconcile','apply_loss','reject') then raise exception 'invalid warehouse review' using errcode='22023';end if;
  select * into strict c from public.warehouse_counts where organization_id=org and id=(p->>'id')::uuid for update;
  if c.status<>'pending' or c.revision<>expected then raise exception 'warehouse revision changed' using errcode='22023';end if;
  if c.created_by=actor then raise exception 'independent count review required' using errcode='42501';end if;
  select * into strict l from public.stock_lots where organization_id=org and id=c.lot_id for update;
  if p->>'decision'<>'reject' and (l.branch_id<>c.branch_id or l.on_hand_qty<>c.expected_qty or l.on_hand_kg<>c.expected_kg or exists(select 1 from public.stock_movements m where m.organization_id=org and m.lot_id=l.id and m.created_at>c.created_at) or exists(select 1 from public.warehouse_transfers t where t.organization_id=org and t.lot_id=l.id and t.created_at>c.created_at)) then raise exception 'count snapshot changed; recount required' using errcode='22023';end if;
  if p->>'decision'='reject' then outcome:='rejected';
  elsif p->>'decision'='reconcile' then outcome:=case when c.counted_qty=c.expected_qty and c.counted_kg=c.expected_kg then 'matched' else 'discrepancy' end;
  else
   loss_qty:=c.expected_qty-c.counted_qty;loss_kg:=c.expected_kg-c.counted_kg;
   if loss_qty<=0 or loss_kg<=0 then raise exception 'count loss must reduce quantity and weight' using errcode='22023';end if;
   -- Preserve the original count operator as preparer of the existing correction, not the reviewer.
   select unit into strict unit_value from public.presentations where organization_id=org and id=l.presentation_id;
   perform private.valid_qty(loss_qty::text,unit_value in ('bag','crate','unit'));perform private.valid_qty(loss_kg::text);
   insert into public.stock_corrections(organization_id,lot_id,kind,quantity,weight_kg,reason,created_by)
   values(org,l.id,'warehouse_loss',loss_qty,loss_kg,'Conteo físico '||c.id::text,c.created_by) returning id into correction_key;
   perform private.stock_cost_command(org,gen_random_uuid(),'correction.approve',jsonb_build_object('id',correction_key,'reason',note_value));
   outcome:='loss_applied';
  end if;
  update public.warehouse_counts set status=outcome,revision=revision+1,reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value,correction_id=correction_key where id=c.id returning id into rid;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.warehouse_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.warehouse_command(uuid,uuid,text,jsonb) to authenticated;
create function public.warehouse_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.warehouse_command(org,req,act,p)$$;
revoke all on function public.warehouse_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.warehouse_command(uuid,uuid,text,jsonb) to authenticated;
create function private.warehouse_lot_available(org uuid,lot uuid) returns boolean language sql stable security definer set search_path='' as $$
select private.has_role(org,array['owner','admin','commercial','logistics','accountant']) and not exists(select 1 from public.warehouse_transfers where organization_id=org and lot_id=lot and status='pending')
$$;
revoke all on function private.warehouse_lot_available(uuid,uuid) from public,anon,authenticated;
grant execute on function private.warehouse_lot_available(uuid,uuid) to authenticated;
create or replace view public.stock_lot_operability with(security_invoker=true) as
select l.id,l.organization_id,l.branch_id,l.product_id,l.presentation_id,l.lot_code,l.on_hand_qty,l.reserved_qty,l.on_hand_kg,l.reserved_kg,l.received_at,l.opening_batch_id is not null as is_opening,(private.opening_lot_operable(l.organization_id,l.id) and private.warehouse_lot_available(l.organization_id,l.id)) as operable
from public.stock_lots l;
create view public.warehouse_lot_status with(security_invoker=true) as
select l.organization_id,l.id lot_id,l.lot_code,l.branch_id,l.product_id,l.presentation_id,l.on_hand_qty,l.on_hand_kg,l.reserved_qty,l.reserved_kg,
 private.opening_lot_operable(l.organization_id,l.id) and private.warehouse_lot_available(l.organization_id,l.id) operable,
 t.id pending_transfer_id,c.id pending_count_id
from public.stock_lots l
left join public.warehouse_transfers t on t.organization_id=l.organization_id and t.lot_id=l.id and t.status='pending'
left join public.warehouse_counts c on c.organization_id=l.organization_id and c.lot_id=l.id and c.status='pending'
where private.has_role(l.organization_id,array['owner','admin','logistics','accountant']);
revoke all on public.warehouse_lot_status from public,anon,authenticated;
grant select on public.warehouse_lot_status to authenticated;

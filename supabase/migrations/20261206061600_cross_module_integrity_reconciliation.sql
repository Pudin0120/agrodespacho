create view public.integrity_findings with(security_invoker=true) as
with movements as (
 select organization_id,lot_id,
 sum(case when kind='receipt' then quantity else 0 end) received_qty,
 sum(case when kind='receipt' then weight_kg else 0 end) received_kg,
 sum(case when kind in ('receipt','return') then quantity when kind in ('ship','loss') then -quantity else 0 end) on_hand_qty,
 sum(case when kind in ('receipt','return') then weight_kg when kind in ('ship','loss') then -weight_kg else 0 end) on_hand_kg,
 sum(case when kind='reserve' then quantity when kind in ('release','ship') then -quantity else 0 end) reserved_qty,
 sum(case when kind='reserve' then weight_kg when kind in ('release','ship') then -weight_kg else 0 end) reserved_kg
 from public.stock_movements group by organization_id,lot_id
), reservations as (
 select i.organization_id,i.lot_id,sum(i.quantity) qty,sum(i.weight_kg) kg from public.dispatch_items i
 join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id
 where d.status='reserved' group by i.organization_id,i.lot_id
), purchases as (
 select organization_id,purchase_line_id,sum(received_qty) qty from public.stock_lots group by organization_id,purchase_line_id
), sales as (
 select i.organization_id,i.sale_line_id,
 sum(case when d.status='reserved' then i.quantity else 0 end) reserved_qty,
 sum(case when d.status in ('in_transit','delivered','delivered_with_exceptions') then i.quantity else 0 end) shipped_qty
 from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id
 group by i.organization_id,i.sale_line_id
), vouchers as (
 select organization_id,voucher_id,count(*) line_count,sum(debit) debit,sum(credit) credit from public.ledger_lines group by organization_id,voucher_id
), findings as (
 select l.organization_id,'lot_movement_mismatch'::text check_kind,l.id source_id,l.lot_code label,
 jsonb_build_object('received_qty',l.received_qty,'received_kg',l.received_kg,'on_hand_qty',l.on_hand_qty,'on_hand_kg',l.on_hand_kg,'reserved_qty',l.reserved_qty,'reserved_kg',l.reserved_kg) recorded,
 jsonb_build_object('received_qty',coalesce(m.received_qty,0),'received_kg',coalesce(m.received_kg,0),'on_hand_qty',coalesce(m.on_hand_qty,0),'on_hand_kg',coalesce(m.on_hand_kg,0),'reserved_qty',coalesce(m.reserved_qty,0),'reserved_kg',coalesce(m.reserved_kg,0)) expected
 from public.stock_lots l left join movements m on m.organization_id=l.organization_id and m.lot_id=l.id
 where (l.received_qty,l.received_kg,l.on_hand_qty,l.on_hand_kg,l.reserved_qty,l.reserved_kg) is distinct from (coalesce(m.received_qty,0),coalesce(m.received_kg,0),coalesce(m.on_hand_qty,0),coalesce(m.on_hand_kg,0),coalesce(m.reserved_qty,0),coalesce(m.reserved_kg,0))
 union all
 select l.organization_id,'lot_reservation_mismatch',l.id,l.lot_code,jsonb_build_object('qty',l.reserved_qty,'kg',l.reserved_kg),jsonb_build_object('qty',coalesce(r.qty,0),'kg',coalesce(r.kg,0))
 from public.stock_lots l left join reservations r on r.organization_id=l.organization_id and r.lot_id=l.id
 where (l.reserved_qty,l.reserved_kg) is distinct from (coalesce(r.qty,0),coalesce(r.kg,0))
 union all
 select l.organization_id,'purchase_receipt_mismatch',l.id,l.purchase_id::text,jsonb_build_object('qty',l.received_qty),jsonb_build_object('qty',coalesce(p.qty,0))
 from public.purchase_lines l left join purchases p on p.organization_id=l.organization_id and p.purchase_line_id=l.id where l.received_qty<>coalesce(p.qty,0)
 union all
 select l.organization_id,'sale_allocation_mismatch',l.id,l.sale_id::text,jsonb_build_object('reserved_qty',l.reserved_qty,'shipped_qty',l.shipped_qty),jsonb_build_object('reserved_qty',coalesce(s.reserved_qty,0),'shipped_qty',coalesce(s.shipped_qty,0))
 from public.sale_lines l left join sales s on s.organization_id=l.organization_id and s.sale_line_id=l.id
 where (l.reserved_qty,l.shipped_qty) is distinct from (coalesce(s.reserved_qty,0),coalesce(s.shipped_qty,0))
 union all
 select i.organization_id,'delivery_quantity_mismatch',i.id,coalesce(d.reference,d.id::text),
 jsonb_build_object('qty',coalesce(r.accepted_qty+r.rejected_qty+r.missing_qty,0),'delivery_record',r.id is not null),
 jsonb_build_object('qty',i.quantity,'delivery_record',true)
 from public.dispatch_items i join public.dispatches d on d.organization_id=i.organization_id and d.id=i.dispatch_id
 left join public.delivery_results r on r.organization_id=i.organization_id and r.item_id=i.id
 where d.status in ('delivered','delivered_with_exceptions') and (r.id is null or r.accepted_qty+r.rejected_qty+r.missing_qty<>i.quantity)
 union all
 select v.organization_id,'posted_voucher_unbalanced',v.id,coalesce(v.voucher_no::text,v.id::text),jsonb_build_object('line_count',coalesce(l.line_count,0),'debit',coalesce(l.debit,0),'credit',coalesce(l.credit,0)),
 jsonb_build_object('minimum_lines',2,'equal_positive_totals',true)
 from public.ledger_vouchers v left join vouchers l on l.organization_id=v.organization_id and l.voucher_id=v.id
 where v.status='posted' and (coalesce(l.line_count,0)<2 or coalesce(l.debit,0)<=0 or l.debit is distinct from l.credit)
 union all
 select q.organization_id,'document_payload_mismatch',q.id,q.document_id::text,jsonb_build_object('hash_matches',false),jsonb_build_object('hash_matches',true)
 from public.document_dispatch_queue q where q.payload_sha256 is distinct from encode(sha256(convert_to(q.payload::text,'UTF8')),'hex')
)
select f.* from findings f where private.has_role(f.organization_id,array['owner','admin','accountant']);
revoke all on public.integrity_findings from public,anon,authenticated;
grant select on public.integrity_findings to authenticated;

create table public.integrity_reviews(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 check_kind text not null check(check_kind in ('lot_movement_mismatch','lot_reservation_mismatch','purchase_receipt_mismatch','sale_allocation_mismatch','delivery_quantity_mismatch','posted_voucher_unbalanced','document_payload_mismatch')),
 source_id uuid not null,label text not null,recorded jsonb not null,expected jsonb not null,
 status text not null default 'open' check(status in ('open','resolved')),revision int not null default 1 check(revision>0),
 opened_by uuid not null references auth.users(id),opened_at timestamptz not null default clock_timestamp(),
 resolved_by uuid references auth.users(id),resolved_at timestamptz,
 unique(organization_id,id),
 check((status='resolved')=(resolved_by is not null and resolved_at is not null))
);
create unique index integrity_reviews_active_idx on public.integrity_reviews(organization_id,check_kind,source_id) where status='open';
create index integrity_reviews_org_time_idx on public.integrity_reviews(organization_id,opened_at desc);
create index integrity_reviews_opener_idx on public.integrity_reviews(opened_by);
create index integrity_reviews_resolver_idx on public.integrity_reviews(resolved_by);
create table public.integrity_review_events(
 id bigint generated always as identity primary key,organization_id uuid not null,review_id uuid not null,
 event_kind text not null check(event_kind in ('opened','noted','resolved')),actor_id uuid not null references auth.users(id),
 note text not null check(length(note) between 5 and 1000),occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,review_id) references public.integrity_reviews(organization_id,id)
);
create index integrity_review_events_history_idx on public.integrity_review_events(organization_id,review_id,id);
create index integrity_review_events_actor_idx on public.integrity_review_events(actor_id);
alter table public.integrity_reviews enable row level security;
alter table public.integrity_review_events enable row level security;
revoke all on public.integrity_reviews,public.integrity_review_events from public,anon,authenticated;
grant select on public.integrity_reviews,public.integrity_review_events to authenticated;
create policy integrity_reviews_read on public.integrity_reviews for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy integrity_review_events_read on public.integrity_review_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger integrity_reviews_audit after insert or update on public.integrity_reviews for each row execute function private.audit_change();
create function private.integrity_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;r public.integrity_reviews%rowtype;f public.integrity_findings%rowtype;note_value text;ev text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('integrity.open','integrity.note','integrity.resolve') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid integrity request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 note_value:=private.catalog_text(p->>'note',1000,true);if length(note_value)<5 then raise exception 'integrity note required' using errcode='22023';end if;
 if act='integrity.open' then
  if (p-array['check_kind','source_id','note'])<>'{}'::jsonb then raise exception 'invalid integrity request' using errcode='22023';end if;
  select * into f from public.integrity_findings where organization_id=org and check_kind=p->>'check_kind' and source_id=(p->>'source_id')::uuid;
  if not found then raise exception 'integrity finding unavailable' using errcode='22023';end if;
  insert into public.integrity_reviews(organization_id,check_kind,source_id,label,recorded,expected,opened_by)
  values(org,f.check_kind,f.source_id,f.label,f.recorded,f.expected,actor) returning * into r;ev:='opened';
 else
  if (p-array['id','revision','note'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid integrity request' using errcode='22023';end if;
  select * into strict r from public.integrity_reviews where organization_id=org and id=(p->>'id')::uuid for update;
  if r.status<>'open' or r.revision<>(p->>'revision')::int then raise exception 'integrity revision changed' using errcode='22023';end if;
  if act='integrity.resolve' then
   if not private.has_role(org,array['owner','admin']) or r.opened_by=actor then raise exception 'independent integrity reviewer required' using errcode='42501';end if;
   if exists(select 1 from public.integrity_findings x where x.organization_id=org and x.check_kind=r.check_kind and x.source_id=r.source_id) then raise exception 'integrity finding persists' using errcode='22023';end if;
   update public.integrity_reviews set status='resolved',resolved_by=actor,resolved_at=clock_timestamp(),revision=revision+1 where id=r.id returning * into r;ev:='resolved';
  else
   update public.integrity_reviews set revision=revision+1 where id=r.id returning * into r;ev:='noted';
  end if;
 end if;
 insert into public.integrity_review_events(organization_id,review_id,event_kind,actor_id,note) values(org,r.id,ev,actor,note_value);
 answer:=jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.integrity_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.integrity_command(uuid,uuid,text,jsonb) to authenticated;
create function public.integrity_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.integrity_command(org,req,act,p)$$;
revoke all on function public.integrity_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.integrity_command(uuid,uuid,text,jsonb) to authenticated;
create view public.integrity_review_status with(security_invoker=true) as
select r.*,exists(select 1 from public.integrity_findings f where f.organization_id=r.organization_id and f.check_kind=r.check_kind and f.source_id=r.source_id) as finding_present
from public.integrity_reviews r;
revoke all on public.integrity_review_status from public,anon,authenticated;
grant select on public.integrity_review_status to authenticated;

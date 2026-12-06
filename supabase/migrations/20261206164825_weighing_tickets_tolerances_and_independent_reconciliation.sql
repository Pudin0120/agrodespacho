alter table public.delivery_results add constraint delivery_results_org_id_unique unique(organization_id,id);
create table public.weighing_policies(
 organization_id uuid primary key references public.organizations(id), tolerance_kg numeric(12,3) not null check(tolerance_kg between 0 and 10000),
 revision int not null default 1 check(revision>0),updated_by uuid not null references auth.users(id),updated_at timestamptz not null default clock_timestamp());
create index weighing_policy_actor_idx on public.weighing_policies(updated_by);
create table public.weighing_tickets(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 source_kind text not null check(source_kind in ('receipt','count','dispatch','delivery')),source_id uuid not null,
 receipt_lot_id uuid,count_id uuid,dispatch_id uuid,delivery_id uuid,previous_id uuid,sequence_no bigint generated always as identity unique,
 measured_on date not null,scale_name text not null check(length(scale_name) between 2 and 180),ticket_reference text not null check(length(ticket_reference) between 1 and 120),
 gross_kg numeric(14,3) not null check(gross_kg>0),tare_kg numeric(14,3) not null check(tare_kg>=0 and tare_kg<=gross_kg),
 net_kg numeric(14,3) generated always as (gross_kg-tare_kg) stored,expected_kg numeric(14,3) not null check(expected_kg>=0),
 tolerance_kg numeric(12,3) not null check(tolerance_kg between 0 and 10000),policy_revision int not null check(policy_revision>=0),
 evidence_id uuid,note text not null check(length(note) between 5 and 500),created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,source_kind,source_id,id),
 foreign key(organization_id,receipt_lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,count_id) references public.warehouse_counts(organization_id,id),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 foreign key(organization_id,delivery_id) references public.delivery_results(organization_id,id),
 foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 foreign key(organization_id,source_kind,source_id,previous_id) references public.weighing_tickets(organization_id,source_kind,source_id,id),
 check(num_nonnulls(receipt_lot_id,count_id,dispatch_id,delivery_id)=1),
 check(source_id=case source_kind when 'receipt' then receipt_lot_id when 'count' then count_id when 'dispatch' then dispatch_id else delivery_id end));
create unique index weighing_ticket_successor_idx on public.weighing_tickets(organization_id,previous_id) where previous_id is not null;
create unique index weighing_ticket_first_idx on public.weighing_tickets(organization_id,source_kind,source_id) where previous_id is null;
create index weighing_ticket_latest_idx on public.weighing_tickets(organization_id,source_kind,source_id,sequence_no desc);
create index weighing_ticket_receipt_idx on public.weighing_tickets(organization_id,receipt_lot_id);
create index weighing_ticket_count_idx on public.weighing_tickets(organization_id,count_id);
create index weighing_ticket_dispatch_idx on public.weighing_tickets(organization_id,dispatch_id);
create index weighing_ticket_delivery_idx on public.weighing_tickets(organization_id,delivery_id);
create index weighing_ticket_evidence_idx on public.weighing_tickets(organization_id,evidence_id);
create index weighing_ticket_actor_idx on public.weighing_tickets(created_by);
create table public.weighing_reviews(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,ticket_id uuid not null,
 decision text not null check(decision in ('matched','exception','rejected')),note text not null check(length(note) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,ticket_id),foreign key(organization_id,ticket_id) references public.weighing_tickets(organization_id,id));
create index weighing_review_actor_idx on public.weighing_reviews(created_by);
alter table public.weighing_policies enable row level security;
alter table public.weighing_tickets enable row level security;
alter table public.weighing_reviews enable row level security;
revoke all on public.weighing_policies,public.weighing_tickets,public.weighing_reviews from public,anon,authenticated;
grant select on public.weighing_policies,public.weighing_tickets,public.weighing_reviews to authenticated;
create policy weighing_policy_read on public.weighing_policies for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create policy weighing_ticket_read on public.weighing_tickets for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create policy weighing_review_read on public.weighing_reviews for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create trigger weighing_tickets_audit after insert on public.weighing_tickets for each row execute function private.audit_change();
create trigger weighing_reviews_audit after insert on public.weighing_reviews for each row execute function private.audit_change();
create view public.weighing_sources with(security_invoker=true) as
select l.organization_id,'receipt'::text source_kind,l.id source_id,l.lot_code label,l.received_kg expected_kg,l.id evidence_lot_id,null::uuid evidence_dispatch_id,l.branch_id,'lot_receipt'::text evidence_category
from public.stock_lots l where l.purchase_line_id is not null
union all
select c.organization_id,'count',c.id,l.lot_code||' · Conteo '||c.id::text,c.counted_kg,l.id,null::uuid,c.branch_id,'lot_receipt'
from public.warehouse_counts c join public.stock_lots l on l.organization_id=c.organization_id and l.id=c.lot_id
union all
select d.organization_id,'dispatch',d.id,coalesce(d.reference,d.id::text),sum(i.weight_kg),null::uuid,d.id,d.branch_id,'dispatch_photo'
from public.dispatches d join public.dispatch_items i on i.organization_id=d.organization_id and i.dispatch_id=d.id where d.status<>'cancelled' group by d.organization_id,d.id
union all
select r.organization_id,'delivery',r.id,coalesce(d.reference,d.id::text)||' · '||l.lot_code,i.weight_kg,null::uuid,d.id,d.branch_id,'delivery_proof'
from public.delivery_results r join public.dispatch_items i on i.organization_id=r.organization_id and i.id=r.item_id
join public.dispatches d on d.organization_id=r.organization_id and d.id=r.dispatch_id
join public.stock_lots l on l.organization_id=i.organization_id and l.id=i.lot_id;
revoke all on public.weighing_sources from public,anon,authenticated;
grant select on public.weighing_sources to authenticated;
create view public.weighing_ticket_status with(security_invoker=true) as
select t.*,t.net_kg-t.expected_kg difference_kg,abs(t.net_kg-t.expected_kg)<=t.tolerance_kg within_tolerance,
 coalesce(r.decision,'pending') review_status,r.id review_id,r.note review_note,r.created_by reviewed_by,r.created_at reviewed_at,
 not exists(select 1 from public.weighing_tickets n where n.organization_id=t.organization_id and n.previous_id=t.id) current_ticket
from public.weighing_tickets t left join public.weighing_reviews r on r.organization_id=t.organization_id and r.ticket_id=t.id;
revoke all on public.weighing_ticket_status from public,anon,authenticated;
grant select on public.weighing_ticket_status to authenticated;
create function private.weighing_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;pol public.weighing_policies%rowtype;t public.weighing_tickets%rowtype;s record;
 today date;day_value date;source_key uuid;kind_value text;gross numeric;tare numeric;tol numeric;expected int;note_value text;decision_value text;proof uuid;rid uuid;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('weighing.configure','weighing.record','weighing.review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid weighing request' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,case when act='weighing.record' then array['owner','admin','logistics'] else array['owner','admin'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 select * into pol from public.weighing_policies where organization_id=org;
 if act='weighing.configure' then
  if (p-array['revision','tolerance_kg'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' or coalesce(p->>'tolerance_kg','')!~'^[0-9]{1,5}(\.[0-9]{1,3})?$' then raise exception 'invalid weighing policy' using errcode='22023';end if;
  expected:=(p->>'revision')::int;tol:=(p->>'tolerance_kg')::numeric;
  if tol>10000 then raise exception 'invalid weighing policy' using errcode='22023';end if;
  if expected<>coalesce(pol.revision,0) then raise exception 'weighing policy changed' using errcode='22023';end if;
  insert into public.weighing_policies(organization_id,tolerance_kg,updated_by) values(org,tol,actor)
  on conflict(organization_id) do update set tolerance_kg=excluded.tolerance_kg,revision=weighing_policies.revision+1,updated_by=actor,updated_at=clock_timestamp();rid:=org;
 else
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'weighing note required' using errcode='22023';end if;
  if act='weighing.record' then
   if (p-array['source_kind','source_id','previous_id','measured_on','scale_name','ticket_reference','gross_kg','tare_kg','evidence_id','note'])<>'{}'::jsonb or coalesce(p->>'source_kind','') not in ('receipt','count','dispatch','delivery') or coalesce(p->>'measured_on','')!~'^\d{4}-\d{2}-\d{2}$' or coalesce(p->>'gross_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' or coalesce(p->>'tare_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid weighing request' using errcode='22023';end if;
   kind_value:=p->>'source_kind';source_key:=(p->>'source_id')::uuid;day_value:=(p->>'measured_on')::date;gross:=(p->>'gross_kg')::numeric;tare:=(p->>'tare_kg')::numeric;
   if day_value<date '2000-01-01' or day_value>today or gross<=0 or tare>gross then raise exception 'invalid weighing measurement' using errcode='22023';end if;
   select * into strict s from public.weighing_sources where organization_id=org and source_kind=kind_value and source_id=source_key;
   select * into t from public.weighing_tickets where organization_id=org and source_kind=kind_value and source_id=source_key order by sequence_no desc limit 1;
   if t.id is distinct from nullif(p->>'previous_id','')::uuid then raise exception 'weighing ticket changed' using errcode='22023';end if;
   if t.id is not null and not exists(select 1 from public.weighing_reviews where organization_id=org and ticket_id=t.id) then raise exception 'weighing review pending' using errcode='22023';end if;
   proof:=nullif(p->>'evidence_id','')::uuid;
   if proof is not null and not exists(select 1 from public.evidence_current e where e.organization_id=org and e.id=proof and e.category=s.evidence_category and e.lot_id is not distinct from s.evidence_lot_id and e.dispatch_id is not distinct from s.evidence_dispatch_id) then raise exception 'weighing evidence not approved or mismatched' using errcode='22023';end if;
   insert into public.weighing_tickets(organization_id,source_kind,source_id,receipt_lot_id,count_id,dispatch_id,delivery_id,previous_id,measured_on,scale_name,ticket_reference,gross_kg,tare_kg,expected_kg,tolerance_kg,policy_revision,evidence_id,note,created_by)
   values(org,kind_value,source_key,case when kind_value='receipt' then source_key end,case when kind_value='count' then source_key end,case when kind_value='dispatch' then source_key end,case when kind_value='delivery' then source_key end,t.id,day_value,private.catalog_text(p->>'scale_name',180,true),private.catalog_text(p->>'ticket_reference',120,true),gross,tare,s.expected_kg,coalesce(pol.tolerance_kg,0),coalesce(pol.revision,0),proof,note_value,actor) returning id into rid;
  else
   if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('matched','exception','rejected') then raise exception 'invalid weighing review' using errcode='22023';end if;
   select * into strict t from public.weighing_tickets where organization_id=org and id=(p->>'id')::uuid;
   if t.created_by=actor then raise exception 'independent weighing review required' using errcode='42501';end if;
   if exists(select 1 from public.weighing_reviews where organization_id=org and ticket_id=t.id) or exists(select 1 from public.weighing_tickets where organization_id=org and previous_id=t.id) then raise exception 'weighing ticket changed' using errcode='22023';end if;
   decision_value:=p->>'decision';
   if decision_value='matched' and abs(t.net_kg-t.expected_kg)>t.tolerance_kg then raise exception 'weighing difference exceeds tolerance' using errcode='22023';end if;
   if decision_value='exception' and abs(t.net_kg-t.expected_kg)<=t.tolerance_kg then raise exception 'weighing difference within tolerance' using errcode='22023';end if;
   insert into public.weighing_reviews(organization_id,ticket_id,decision,note,created_by) values(org,t.id,decision_value,note_value,actor) returning id into rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.weighing_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.weighing_command(uuid,uuid,text,jsonb) to authenticated;
create function public.weighing_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.weighing_command(org,req,act,p)$$;
revoke all on function public.weighing_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.weighing_command(uuid,uuid,text,jsonb) to authenticated;

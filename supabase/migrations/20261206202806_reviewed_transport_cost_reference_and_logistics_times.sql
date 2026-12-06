create table public.transport_cost_reviews (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, packet_id uuid not null, dispatch_id uuid not null,
 phase text not null check(phase in ('planned','actual')), status text not null default 'draft' check(status in ('draft','approved','rejected','superseded')),
 packet_hash text not null check(packet_hash~'^[0-9a-f]{64}$'), schedule_revision integer not null,
 consulted_on date not null, source_reference text not null check(length(trim(source_reference)) between 5 and 300),
 evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 efficient_cost numeric(18,2) not null check(efficient_cost>0 and efficient_cost<1000000000000),
 freight_amount numeric(18,2) not null check(freight_amount>=0 and freight_amount<1000000000000),
 vehicle_payment numeric(18,2) not null check(vehicle_payment>=0 and vehicle_payment<1000000000000),
 loading_minutes integer not null check(loading_minutes between 0 and 10080),
 unloading_minutes integer not null check(unloading_minutes between 0 and 10080),
 loading_wait_minutes integer not null check(loading_wait_minutes between 0 and loading_minutes),
 unloading_wait_minutes integer not null check(unloading_wait_minutes between 0 and unloading_minutes),
 contract_id uuid, contract_basis text check(contract_basis in ('freight','vehicle_payment')),
 contract_amount_snapshot numeric(22,2),
 note text not null check(length(trim(note)) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 superseded_by uuid references auth.users(id),superseded_at timestamptz,supersede_note text,
 unique(organization_id,id),
 foreign key(organization_id,packet_id) references public.transport_compliance_packets(organization_id,id),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 foreign key(organization_id,contract_id) references public.transport_contracts(organization_id,id),
 check((contract_id is null and contract_basis is null and contract_amount_snapshot is null) or (contract_id is not null and contract_basis is not null and contract_amount_snapshot is not null)),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='superseded')=(superseded_by is not null and superseded_at is not null and supersede_note is not null)),
 check(status not in ('approved','superseded') or (freight_amount>=efficient_cost and vehicle_payment>=efficient_cost))
);
create unique index transport_cost_active on public.transport_cost_reviews(organization_id,dispatch_id,phase) where status in ('draft','approved');
create index transport_cost_packet_idx on public.transport_cost_reviews(organization_id,packet_id);
create index transport_cost_contract_idx on public.transport_cost_reviews(organization_id,contract_id);
create index transport_cost_creator_idx on public.transport_cost_reviews(created_by);
create index transport_cost_reviewer_idx on public.transport_cost_reviews(reviewed_by);
create index transport_cost_superseder_idx on public.transport_cost_reviews(superseded_by);
alter table public.transport_cost_reviews enable row level security;
revoke all on public.transport_cost_reviews from public,anon,authenticated;
grant select on public.transport_cost_reviews to authenticated;
create policy transport_cost_read on public.transport_cost_reviews for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger transport_cost_audit after insert or update on public.transport_cost_reviews for each row execute function private.audit_change();
create function private.transport_cost_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; j public.transport_compliance_packets%rowtype; d public.dispatches%rowtype; c public.transport_contracts%rowtype; r public.transport_cost_reviews%rowtype; rid uuid; cid uuid; phase_value text; basis_value text; today date; day_value date; amount_value numeric; answer jsonb; k text; note_value text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('transport_cost.prepare','transport_cost.review','transport_cost.supersede') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid transport cost command' using errcode='22023';end if;
 select (clock_timestamp() at time zone o.timezone)::date into today from public.organizations o where o.id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 note_value:=private.catalog_text(p->>'note',500,true);
 if act='transport_cost.prepare' then
  if (p-array['packet_id','phase','consulted_on','source_reference','evidence_reference','efficient_cost','freight_amount','vehicle_payment','loading_minutes','unloading_minutes','loading_wait_minutes','unloading_wait_minutes','contract_id','contract_basis','note'])<>'{}'::jsonb then raise exception 'invalid cost fields' using errcode='22023';end if;
  phase_value:=p->>'phase';
  if coalesce(phase_value,'') not in ('planned','actual') then raise exception 'invalid cost phase' using errcode='22023';end if;
  select * into strict j from public.transport_compliance_packets where organization_id=org and id=(p->>'packet_id')::uuid and status='approved' and mode='public_intermunicipal';
  select * into strict d from public.dispatches where organization_id=org and id=j.dispatch_id;
  if (phase_value='planned' and d.status<>'reserved') or (phase_value='actual' and d.status not in ('delivered','delivered_with_exceptions')) then raise exception 'invalid dispatch phase for costs' using errcode='22023';end if;
  if jsonb_array_length(j.payload->'stops') is distinct from 1 then raise exception 'multi-stop official cost requires separate route review' using errcode='22023';end if;
  if phase_value='planned' and private.transport_compliance_payload(org,d.id,j.inputs) is distinct from j.payload then raise exception 'transport packet changed' using errcode='22023';end if;
  if coalesce(p->>'consulted_on','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid consultation date' using errcode='22023';end if;
  day_value:=(p->>'consulted_on')::date;
  if day_value>today or day_value<date '2000-01-01' then raise exception 'invalid consultation date' using errcode='22023';end if;
  foreach k in array array['efficient_cost','freight_amount','vehicle_payment'] loop
   if coalesce(p->>k,'')!~'^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid transport cost amount' using errcode='22023';end if;
  end loop;
  foreach k in array array['loading_minutes','unloading_minutes','loading_wait_minutes','unloading_wait_minutes'] loop
   if coalesce(p->>k,'')!~'^[0-9]{1,5}$' then raise exception 'invalid logistics minutes' using errcode='22023';end if;
  end loop;
  cid:=nullif(p->>'contract_id','')::uuid;basis_value:=nullif(p->>'contract_basis','');
  if cid is not null then
   if coalesce(basis_value,'') not in ('freight','vehicle_payment') then raise exception 'explicit contract economic basis required' using errcode='22023';end if;
   select * into strict c from public.transport_contracts where organization_id=org and id=cid and dispatch_id=d.id and kind='freight' and currency_code='COP' and status not in ('cancelled','draft');
   if phase_value='actual' and c.status<>'settled' then raise exception 'settled contract required for actual comparison' using errcode='22023';end if;
   amount_value:=case when phase_value='actual' then c.final_amount else c.estimated_amount end;
   if amount_value is null then raise exception 'contract amount unavailable' using errcode='22023';end if;
  elsif basis_value is not null then raise exception 'contract required for economic basis' using errcode='22023';end if;
  insert into public.transport_cost_reviews(organization_id,packet_id,dispatch_id,phase,packet_hash,schedule_revision,consulted_on,source_reference,evidence_reference,efficient_cost,freight_amount,vehicle_payment,loading_minutes,unloading_minutes,loading_wait_minutes,unloading_wait_minutes,contract_id,contract_basis,contract_amount_snapshot,note,created_by)
  values(org,j.id,d.id,phase_value,j.payload_sha256,d.schedule_revision,day_value,private.catalog_text(p->>'source_reference',300,true),private.catalog_text(p->>'evidence_reference',300,true),(p->>'efficient_cost')::numeric,(p->>'freight_amount')::numeric,(p->>'vehicle_payment')::numeric,(p->>'loading_minutes')::int,(p->>'unloading_minutes')::int,(p->>'loading_wait_minutes')::int,(p->>'unloading_wait_minutes')::int,cid,basis_value,amount_value,note_value,actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid review fields' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;
  select * into strict r from public.transport_cost_reviews where organization_id=org and id=rid;
  if act='transport_cost.supersede' then
   if r.status<>'approved' or p?'decision' then raise exception 'approved cost review required' using errcode='22023';end if;
   update public.transport_cost_reviews set status='superseded',superseded_by=actor,superseded_at=clock_timestamp(),supersede_note=note_value where id=rid;
  else
   if r.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid cost review decision' using errcode='22023';end if;
   if r.created_by=actor then raise exception 'independent cost review required' using errcode='42501';end if;
   if p->>'decision'='approved' then
    select * into strict j from public.transport_compliance_packets where organization_id=org and id=r.packet_id and status='approved';
    select * into strict d from public.dispatches where organization_id=org and id=r.dispatch_id;
    if j.payload_sha256<>r.packet_hash or d.schedule_revision<>r.schedule_revision or (r.phase='planned' and (d.status<>'reserved' or private.transport_compliance_payload(org,d.id,j.inputs) is distinct from j.payload)) or (r.phase='actual' and d.status not in ('delivered','delivered_with_exceptions')) then raise exception 'cost source changed' using errcode='22023';end if;
    if r.freight_amount<r.efficient_cost or r.vehicle_payment<r.efficient_cost then raise exception 'amount below reviewed efficient cost' using errcode='22023';end if;
    if r.contract_id is not null then
     select * into strict c from public.transport_contracts where organization_id=org and id=r.contract_id and status not in ('cancelled','draft');
     if (r.phase='actual' and c.status<>'settled') or (case when r.phase='actual' then c.final_amount else c.estimated_amount end) is distinct from r.contract_amount_snapshot then raise exception 'cost contract changed' using errcode='22023';end if;
     if r.contract_amount_snapshot is distinct from (case when r.contract_basis='freight' then r.freight_amount else r.vehicle_payment end) then raise exception 'cost contract amount differs from reviewed value' using errcode='22023';end if;
    end if;
   end if;
   update public.transport_cost_reviews set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.transport_cost_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.transport_cost_command(uuid,uuid,text,jsonb) to authenticated;
create function public.transport_cost_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.transport_cost_command(org,req,act,p)$$;
revoke all on function public.transport_cost_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.transport_cost_command(uuid,uuid,text,jsonb) to authenticated;
create view public.transport_cost_status with(security_invoker=true) as
select r.*,d.reference,d.status dispatch_status,d.scheduled_date,
 r.freight_amount-r.efficient_cost freight_margin,r.vehicle_payment-r.efficient_cost vehicle_margin,
 r.loading_minutes+r.unloading_minutes logistics_minutes,
 r.loading_wait_minutes+r.unloading_wait_minutes waiting_minutes,
 case when r.contract_id is null then 'not_linked' when c.id is null or c.status='cancelled' then 'changed'
 when (case when r.phase='actual' then c.final_amount else c.estimated_amount end) is distinct from r.contract_amount_snapshot then 'changed'
 when r.contract_amount_snapshot is distinct from (case when r.contract_basis='freight' then r.freight_amount else r.vehicle_payment end) then 'difference' else 'matched' end contract_comparison,
 case when j.status is distinct from 'approved' or j.payload_sha256 is distinct from r.packet_hash or d.schedule_revision<>r.schedule_revision or d.status='cancelled' then 'changed' else 'recorded' end source_status
from public.transport_cost_reviews r join public.dispatches d on d.organization_id=r.organization_id and d.id=r.dispatch_id
left join public.transport_compliance_packets j on j.organization_id=r.organization_id and j.id=r.packet_id
left join public.transport_contracts c on c.organization_id=r.organization_id and c.id=r.contract_id;
revoke all on public.transport_cost_status from public,anon,authenticated;
grant select on public.transport_cost_status to authenticated;

create table public.transport_compliance_policies(
 organization_id uuid primary key references public.organizations(id),
 require_review boolean not null default false,revision int not null default 1 check(revision>0),
 changed_by uuid not null references auth.users(id),changed_at timestamptz not null default clock_timestamp(),reason text not null
);
create table public.transport_compliance_packets(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,dispatch_id uuid not null,
 mode text not null check(mode in ('private_own_goods','public_intermunicipal')),
 status text not null default 'draft' check(status in ('draft','approved','rejected','superseded')),
 inputs jsonb not null check(jsonb_typeof(inputs)='object'),
 payload jsonb not null check(jsonb_typeof(payload)='object' and payload->'official_document'='false'::jsonb),
 payload_sha256 text not null check(payload_sha256~'^[0-9a-f]{64}$'),
 carrier_nit text,manifest_reference text,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 superseded_by uuid references auth.users(id),superseded_at timestamptz,supersede_reason text,
 unique(organization_id,id),foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 check((mode='public_intermunicipal')=(carrier_nit is not null and manifest_reference is not null)),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='superseded')=(superseded_by is not null and superseded_at is not null and supersede_reason is not null))
);
create unique index transport_packet_active on public.transport_compliance_packets(organization_id,dispatch_id) where status in ('draft','approved');
create unique index transport_manifest_active on public.transport_compliance_packets(organization_id,carrier_nit,manifest_reference) where status in ('draft','approved') and mode='public_intermunicipal';
create index transport_packet_actor on public.transport_compliance_packets(created_by);
create index transport_packet_reviewer on public.transport_compliance_packets(reviewed_by);
create index transport_packet_superseder on public.transport_compliance_packets(superseded_by);
create table public.transport_compliance_closures(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,packet_id uuid not null,
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 inputs jsonb not null,payload jsonb not null check(payload->'official_document'='false'::jsonb),
 payload_sha256 text not null check(payload_sha256~'^[0-9a-f]{64}$'),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,packet_id) references public.transport_compliance_packets(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create unique index transport_closure_active on public.transport_compliance_closures(organization_id,packet_id) where status in ('draft','approved');
create index transport_closure_actor on public.transport_compliance_closures(created_by);
create index transport_closure_reviewer on public.transport_compliance_closures(reviewed_by);
alter table public.transport_compliance_policies enable row level security;
alter table public.transport_compliance_packets enable row level security;
alter table public.transport_compliance_closures enable row level security;
revoke all on public.transport_compliance_policies,public.transport_compliance_packets,public.transport_compliance_closures from public,anon,authenticated;
grant select on public.transport_compliance_policies,public.transport_compliance_packets,public.transport_compliance_closures to authenticated;
create policy transport_policy_read on public.transport_compliance_policies for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create policy transport_packet_read on public.transport_compliance_packets for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create policy transport_closure_read on public.transport_compliance_closures for select to authenticated using(private.has_role(organization_id,array['owner','admin','logistics','accountant']));
create trigger transport_packet_audit after insert or update on public.transport_compliance_packets for each row execute function private.audit_change();
create trigger transport_closure_audit after insert or update on public.transport_compliance_closures for each row execute function private.audit_change();

create function private.transport_dispatch_snapshot(org uuid,trip uuid) returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object('dispatch_id',d.id,'scheduled_date',d.scheduled_date,'schedule_revision',d.schedule_revision,'branch_id',d.branch_id,'branch_name',b.name,'branch_address',b.address,'branch_municipality',b.municipality,'driver_id',d.driver_id,'driver_name',d.driver_name_snapshot,'driver_document',p.document_number,'driver_document_type',p.document_type,'license_category',dp.license_category,'license_expires_on',dp.license_expires_on,'vehicle_id',d.vehicle_id,'plate',d.vehicle_plate_snapshot,'vehicle_type',v.vehicle_type,'vehicle_owner',v.owner_party_id,'capacity_kg',d.capacity_kg_snapshot,'stops',
 (select jsonb_agg(jsonb_build_object('stop_id',s.id,'sequence',s.sequence_no,'customer_id',s.customer_id,'customer_name',c.display_name,'customer_document',c.document_number,'destination',s.destination,'items',(select jsonb_agg(jsonb_build_object('item_id',i.id,'product_id',i.product_id,'product',pr.name,'lot_id',i.lot_id,'quantity',i.quantity::text,'unit',pe.unit,'weight_kg',i.weight_kg::text) order by i.id) from public.dispatch_items i join public.products pr on pr.organization_id=i.organization_id and pr.id=i.product_id join public.presentations pe on pe.organization_id=i.organization_id and pe.id=i.presentation_id where i.organization_id=s.organization_id and i.stop_id=s.id)) order by s.sequence_no) from public.dispatch_stops s join public.parties c on c.organization_id=s.organization_id and c.id=s.customer_id where s.organization_id=d.organization_id and s.dispatch_id=d.id))
from public.dispatches d join public.branches b on b.organization_id=d.organization_id and b.id=d.branch_id join public.parties p on p.organization_id=d.organization_id and p.id=d.driver_id join public.driver_profiles dp on dp.organization_id=d.organization_id and dp.party_id=d.driver_id join public.vehicles v on v.organization_id=d.organization_id and v.id=d.vehicle_id where d.organization_id=org and d.id=trip;
$$;
revoke all on function private.transport_dispatch_snapshot(uuid,uuid) from public,anon,authenticated;
create function private.transport_compliance_payload(org uuid,trip uuid,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare snap jsonb;mode_value text;stop jsonb;m jsonb;rows_value jsonb;origin_code text;dest_code text;carrier text;manifest text;ref_value text;day_value date;n int;doc text;
begin
 snap:=private.transport_dispatch_snapshot(org,trip);
 if snap is null or nullif(trim(snap->>'branch_address'),'') is null or nullif(trim(snap->>'driver_document'),'') is null or snap->>'license_expires_on' is null or (snap->>'license_expires_on')::date<(snap->>'scheduled_date')::date then raise exception 'transport identity or origin incomplete' using errcode='22023';end if;
 if (p-array['mode','origin_code','carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence','ownership_evidence','vehicle_possession_evidence','stops'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 mode_value:=p->>'mode';origin_code:=p->>'origin_code';
 if coalesce(mode_value,'') not in ('private_own_goods','public_intermunicipal') or coalesce(origin_code,'')!~'^[0-9]{5}$' or jsonb_array_length(p->'stops')<>jsonb_array_length(snap->'stops') or jsonb_array_length(p->'stops') not between 1 and 20 then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 if mode_value='public_intermunicipal' then
  if p?'ownership_evidence' or p?'vehicle_possession_evidence' or coalesce(p->>'carrier_nit','')!~'^[0-9]{5,15}$' or coalesce(p->>'manifest_reference','')!~'^[A-Z0-9-]{3,80}$' then raise exception 'invalid external manifest reference' using errcode='22023';end if;
  perform private.catalog_text(p->>'carrier_name',160,true);perform private.catalog_text(p->>'carrier_authorization',200,true);perform private.catalog_text(p->>'manifest_evidence',300,true);
 else
  if p ?| array['carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence'] then raise exception 'private transport cannot claim official manifest' using errcode='22023';end if;
  perform private.catalog_text(p->>'ownership_evidence',300,true);perform private.catalog_text(p->>'vehicle_possession_evidence',300,true);
  if exists(select 1 from public.dispatch_items i join public.stock_lots l on l.organization_id=i.organization_id and l.id=i.lot_id left join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where i.organization_id=org and i.dispatch_id=trip and po.modality='consignment') then raise exception 'private goods ownership requires separate review' using errcode='22023';end if;
 end if;
 rows_value:='[]'::jsonb;
 for stop in select value from jsonb_array_elements(snap->'stops') loop
  select count(*) into n from jsonb_array_elements(p->'stops') x where x->>'stop_id'=stop->>'stop_id';
  if n<>1 then raise exception 'exact stop mapping required' using errcode='22023';end if;
  select value into m from jsonb_array_elements(p->'stops') where value->>'stop_id'=stop->>'stop_id';
  dest_code:=m->>'destination_code';ref_value:=m->>'document_reference';
  if (m-array['stop_id','destination_code','document_reference','evidence_reference'])<>'{}'::jsonb or coalesce(dest_code,'')!~'^[0-9]{5}$' or nullif(trim(stop->>'customer_document'),'') is null then raise exception 'invalid destination or customer identity' using errcode='22023';end if;
  if mode_value='public_intermunicipal' and dest_code=origin_code then raise exception 'municipal transport requires separate regulatory workflow' using errcode='22023';end if;
  perform private.catalog_text(ref_value,100,true);perform private.catalog_text(m->>'evidence_reference',300,true);
  rows_value:=rows_value||jsonb_build_array(m);
 end loop;
 if mode_value='public_intermunicipal' and (select count(distinct x->>'document_reference') from jsonb_array_elements(rows_value)x)<>jsonb_array_length(rows_value) then raise exception 'duplicate external remesa reference' using errcode='22023';end if;
 return jsonb_build_object('version',1,'official_document',false,'purpose','internal_transport_compliance_evidence','snapshot',snap,'mapping',p-'stops','stops',rows_value);
end $$;
revoke all on function private.transport_compliance_payload(uuid,uuid,jsonb) from public,anon,authenticated;
create function private.transport_closure_payload(org uuid,packet_key uuid,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare j public.transport_compliance_packets%rowtype;d public.dispatches%rowtype;s jsonb;m jsonb;items jsonb;rows_value jsonb:='[]';n int;
begin
 select * into strict j from public.transport_compliance_packets where organization_id=org and id=packet_key and status='approved';
 select * into strict d from public.dispatches where organization_id=org and id=j.dispatch_id and status in ('delivered','delivered_with_exceptions');
 if (p-array['closure_reference','evidence_reference','stops'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' or jsonb_array_length(p->'stops')<>jsonb_array_length(j.payload->'stops') then raise exception 'invalid transport closure mapping' using errcode='22023';end if;
 perform private.catalog_text(p->>'closure_reference',100,true);perform private.catalog_text(p->>'evidence_reference',300,true);
 for s in select value from jsonb_array_elements(j.payload->'stops') loop
  select count(*) into n from jsonb_array_elements(p->'stops') x where x->>'stop_id'=s->>'stop_id';
  if n<>1 then raise exception 'exact closure stop mapping required' using errcode='22023';end if;
  select value into m from jsonb_array_elements(p->'stops') where value->>'stop_id'=s->>'stop_id';
  if (m-array['stop_id','completion_reference','evidence_reference'])<>'{}'::jsonb then raise exception 'invalid stop completion mapping' using errcode='22023';end if;
  perform private.catalog_text(m->>'completion_reference',100,true);perform private.catalog_text(m->>'evidence_reference',300,true);
  if exists(select 1 from public.dispatch_items i where i.organization_id=org and i.stop_id=(s->>'stop_id')::uuid and not exists(select 1 from public.delivery_results r where r.organization_id=org and r.item_id=i.id)) then raise exception 'delivery results incomplete' using errcode='22023';end if;
  select jsonb_agg(jsonb_build_object('item_id',i.id,'shipped_qty',i.quantity::text,'accepted_qty',r.accepted_qty::text,'rejected_qty',r.rejected_qty::text,'missing_qty',r.missing_qty::text,'recorded_at',r.recorded_at) order by i.id) into items from public.dispatch_items i join public.delivery_results r on r.organization_id=i.organization_id and r.item_id=i.id where i.organization_id=org and i.stop_id=(s->>'stop_id')::uuid;
  rows_value:=rows_value||jsonb_build_array(jsonb_build_object('mapping',m,'results',items));
 end loop;
 return jsonb_build_object('version',1,'official_document',false,'purpose','internal_transport_completion_evidence','packet_id',j.id,'packet_sha256',j.payload_sha256,'dispatch_id',d.id,'departed_at',d.departed_at,'completed_at',d.completed_at,'dispatch_status',d.status,'closure',p-'stops','stops',rows_value);
end $$;
revoke all on function private.transport_closure_payload(uuid,uuid,jsonb) from public,anon,authenticated;
create function private.transport_compliance_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;j public.transport_compliance_packets%rowtype;k public.transport_compliance_closures%rowtype;policy public.transport_compliance_policies%rowtype;trip uuid;rid uuid;payload_value jsonb;note_value text;answer jsonb;expected int;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('rndc.configure','rndc.prepare','rndc.review','rndc.supersede','rndc.close_prepare','rndc.close_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>32768 then raise exception 'invalid transport compliance command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if act in ('rndc.configure','rndc.review','rndc.supersede','rndc.close_review') and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='rndc.configure' then
  if (p-array['revision','require_review','reason'])<>'{}'::jsonb or jsonb_typeof(p->'require_review') is distinct from 'boolean' or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' then raise exception 'invalid transport compliance policy' using errcode='22023';end if;
  expected:=(p->>'revision')::int;note_value:=private.catalog_text(p->>'reason',500,true);
  select * into policy from public.transport_compliance_policies where organization_id=org;
  if coalesce(policy.revision,0)<>expected then raise exception 'transport compliance policy changed' using errcode='22023';end if;
  insert into public.transport_compliance_policies(organization_id,require_review,changed_by,reason) values(org,(p->>'require_review')::boolean,actor,note_value)
  on conflict(organization_id) do update set require_review=excluded.require_review,revision=transport_compliance_policies.revision+1,changed_by=actor,changed_at=clock_timestamp(),reason=note_value;
  rid:=org;
 elsif act='rndc.prepare' then
  if (p-array['dispatch_id','mapping'])<>'{}'::jsonb or jsonb_typeof(p->'mapping') is distinct from 'object' then raise exception 'invalid transport preparation' using errcode='22023';end if;
  trip:=(p->>'dispatch_id')::uuid;
  if not exists(select 1 from public.dispatches where organization_id=org and id=trip and status='reserved') then raise exception 'reserved dispatch required' using errcode='22023';end if;
  payload_value:=private.transport_compliance_payload(org,trip,p->'mapping');
  insert into public.transport_compliance_packets(organization_id,dispatch_id,mode,inputs,payload,payload_sha256,carrier_nit,manifest_reference,created_by) values(org,trip,p->'mapping'->>'mode',p->'mapping',payload_value,encode(sha256(convert_to(payload_value::text,'UTF8')),'hex'),p->'mapping'->>'carrier_nit',p->'mapping'->>'manifest_reference',actor) returning id into rid;
 elsif act='rndc.close_prepare' then
  if (p-array['packet_id','mapping'])<>'{}'::jsonb or jsonb_typeof(p->'mapping') is distinct from 'object' then raise exception 'invalid transport closure' using errcode='22023';end if;
  rid:=(p->>'packet_id')::uuid;payload_value:=private.transport_closure_payload(org,rid,p->'mapping');
  insert into public.transport_compliance_closures(organization_id,packet_id,inputs,payload,payload_sha256,created_by) values(org,rid,p->'mapping',payload_value,encode(sha256(convert_to(payload_value::text,'UTF8')),'hex'),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid transport compliance review' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;note_value:=private.catalog_text(p->>'note',500,true);
  if act='rndc.close_review' then
   select * into strict k from public.transport_compliance_closures where organization_id=org and id=rid and status='draft';
   if k.created_by=actor then raise exception 'independent transport review required' using errcode='42501';end if;
   if coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid transport review' using errcode='22023';end if;
   if p->>'decision'='approved' and private.transport_closure_payload(org,k.packet_id,k.inputs) is distinct from k.payload then raise exception 'transport closure changed' using errcode='22023';end if;
   update public.transport_compliance_closures set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   select * into strict j from public.transport_compliance_packets where organization_id=org and id=rid;
   if not exists(select 1 from public.dispatches where organization_id=org and id=j.dispatch_id and status='reserved') then raise exception 'reserved dispatch required' using errcode='22023';end if;
   if act='rndc.supersede' then
    if j.status<>'approved' or p?'decision' then raise exception 'approved packet required' using errcode='22023';end if;
    update public.transport_compliance_packets set status='superseded',superseded_by=actor,superseded_at=clock_timestamp(),supersede_reason=note_value where id=rid;
   else
    if j.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid transport review' using errcode='22023';end if;
    if j.created_by=actor then raise exception 'independent transport review required' using errcode='42501';end if;
    if p->>'decision'='approved' and private.transport_compliance_payload(org,j.dispatch_id,j.inputs) is distinct from j.payload then raise exception 'transport packet changed' using errcode='22023';end if;
    update public.transport_compliance_packets set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
   end if;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.transport_compliance_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.transport_compliance_command(uuid,uuid,text,jsonb) to authenticated;
create function public.transport_compliance_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.transport_compliance_command(org,req,act,p)$$;
revoke all on function public.transport_compliance_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.transport_compliance_command(uuid,uuid,text,jsonb) to authenticated;
create function private.guard_transport_compliance_departure() returns trigger language plpgsql security invoker set search_path='' as $$
declare j public.transport_compliance_packets%rowtype;
begin
 if old.status='reserved' and new.status='in_transit' then
  select * into j from public.transport_compliance_packets where organization_id=new.organization_id and dispatch_id=new.id and status='approved';
  if found then
   if private.transport_compliance_payload(new.organization_id,new.id,j.inputs) is distinct from j.payload then raise exception 'transport packet changed' using errcode='22023';end if;
  elsif exists(select 1 from public.transport_compliance_policies where organization_id=new.organization_id and require_review) then raise exception 'reviewed transport packet required' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_transport_compliance_departure() from public,anon,authenticated;
create trigger guard_transport_compliance_departure before update of status on public.dispatches for each row execute function private.guard_transport_compliance_departure();
create view public.transport_compliance_status with(security_invoker=true) as
select d.organization_id,d.id dispatch_id,d.reference,d.scheduled_date,d.status dispatch_status,d.driver_name_snapshot,d.vehicle_plate_snapshot,
coalesce(p.require_review,false) require_review,j.id packet_id,j.status packet_status,j.mode,j.created_by packet_creator,j.payload_sha256,j.manifest_reference,
k.id closure_id,k.status closure_status,k.created_by closure_creator,
case when d.status='cancelled' then 'cancelled' when d.status='reserved' and j.status='approved' then 'reviewed_check_at_departure'
when d.status='reserved' then 'preparation_pending' when d.status='in_transit' then 'in_transit'
when j.id is null then 'no_reviewed_packet' when k.status='approved' then 'completion_reviewed' else 'completion_pending' end readiness
from public.dispatches d left join public.transport_compliance_policies p on p.organization_id=d.organization_id
left join public.transport_compliance_packets j on j.organization_id=d.organization_id and j.dispatch_id=d.id and j.status in ('draft','approved')
left join public.transport_compliance_closures k on k.organization_id=j.organization_id and k.packet_id=j.id and k.status in ('draft','approved')
where private.has_role(d.organization_id,array['owner','admin','logistics','accountant']);
revoke all on public.transport_compliance_status from public,anon,authenticated;
grant select on public.transport_compliance_status to authenticated;

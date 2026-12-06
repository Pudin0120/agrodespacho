create table public.rndc_contingencies(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 started_at timestamptz not null,source_reference text not null check(length(trim(source_reference)) between 5 and 300),
 evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 cause text not null check(cause='ministry_infrastructure'),portal_unavailable boolean not null check(portal_unavailable),webservice_unavailable boolean not null check(webservice_unavailable),
 status text not null default 'draft' check(status in ('draft','active','rejected','restored')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 restored_at timestamptz,restored_by uuid references auth.users(id),restoration_evidence text,
 unique(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='restored')=(restored_at is not null and restored_by is not null and restoration_evidence is not null)),
 check(restored_at is null or restored_at>=started_at)
);
create unique index rndc_active_contingency on public.rndc_contingencies(organization_id) where status in ('draft','active');
create index rndc_contingency_creator on public.rndc_contingencies(created_by);
create index rndc_contingency_reviewer on public.rndc_contingencies(reviewed_by);
create index rndc_contingency_restorer on public.rndc_contingencies(restored_by);
alter table public.transport_compliance_packets add column contingency_id uuid;
alter table public.transport_compliance_packets add constraint transport_packet_contingency_fk foreign key(organization_id,contingency_id) references public.rndc_contingencies(organization_id,id);
alter table public.transport_compliance_packets add constraint transport_packet_contingency_mode check(contingency_id is null or mode in ('public_municipal','public_intermunicipal'));
create index transport_packet_contingency_idx on public.transport_compliance_packets(organization_id,contingency_id);
create table public.rndc_regularizations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,packet_id uuid not null,
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 official_manifest_reference text not null check(official_manifest_reference~'^[A-Z0-9-]{3,80}$'),
 carrier_nit text not null check(carrier_nit~'^[0-9]{5,15}$'),
 official_stops jsonb not null check(jsonb_typeof(official_stops)='array'),
 submitted_at timestamptz not null,deadline_at timestamptz not null,
 evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),
 foreign key(organization_id,packet_id) references public.transport_compliance_packets(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by)
);
create unique index rndc_regularization_active on public.rndc_regularizations(organization_id,packet_id) where status in ('draft','approved');
create unique index rndc_regularization_manifest on public.rndc_regularizations(organization_id,carrier_nit,official_manifest_reference) where status in ('draft','approved');
create index rndc_regularization_creator on public.rndc_regularizations(created_by);
create index rndc_regularization_reviewer on public.rndc_regularizations(reviewed_by);
do $$declare t text;begin
 foreach t in array array['rndc_contingencies','rndc_regularizations'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy rndc_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''logistics'',''accountant'']))',t);
 execute format('create trigger rndc_audit after insert or update on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
-- Extend the existing deterministic snapshot without changing historical ordinary payloads.
create or replace function private.transport_compliance_payload(org uuid,trip uuid,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare snap jsonb;mode_value text;stop jsonb;m jsonb;rows_value jsonb;origin_code text;dest_code text;carrier text;manifest text;ref_value text;day_value date;n int;doc text;
begin
 snap:=private.transport_dispatch_snapshot(org,trip);
 if snap is null or nullif(trim(snap->>'branch_address'),'') is null or nullif(trim(snap->>'driver_document'),'') is null or snap->>'license_expires_on' is null or (snap->>'license_expires_on')::date<(snap->>'scheduled_date')::date then raise exception 'transport identity or origin incomplete' using errcode='22023';end if;
 if (p-array['mode','origin_code','carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence','ownership_evidence','vehicle_possession_evidence','stops','contingency_id'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 mode_value:=p->>'mode';origin_code:=p->>'origin_code';
 if coalesce(mode_value,'') not in ('private_own_goods','public_intermunicipal','public_municipal') or coalesce(origin_code,'')!~'^[0-9]{5}$' or jsonb_array_length(p->'stops')<>jsonb_array_length(snap->'stops') or jsonb_array_length(p->'stops') not between 1 and 20 then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 if mode_value in ('public_intermunicipal','public_municipal') then
  if p?'ownership_evidence' or p?'vehicle_possession_evidence' or coalesce(p->>'carrier_nit','')!~'^[0-9]{5,15}$' or coalesce(p->>'manifest_reference','')!~'^[A-Z0-9-]{3,80}$' then raise exception 'invalid external manifest reference' using errcode='22023';end if;
  perform private.catalog_text(p->>'carrier_name',160,true);perform private.catalog_text(p->>'carrier_authorization',200,true);perform private.catalog_text(p->>'manifest_evidence',300,true);
 else
  if p ?| array['carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence'] then raise exception 'private transport cannot claim official manifest' using errcode='22023';end if;
  perform private.catalog_text(p->>'ownership_evidence',300,true);perform private.catalog_text(p->>'vehicle_possession_evidence',300,true);
  if exists(select 1 from public.dispatch_items i join public.stock_lots l on l.organization_id=i.organization_id and l.id=i.lot_id left join public.purchase_lines pl on pl.organization_id=l.organization_id and pl.id=l.purchase_line_id left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id where i.organization_id=org and i.dispatch_id=trip and po.modality='consignment') then raise exception 'private goods ownership requires separate review' using errcode='22023';end if;
 end if;
 if p?'contingency_id' then
  if mode_value='private_own_goods' or not exists(select 1 from public.rndc_contingencies c where c.organization_id=org and c.id=(p->>'contingency_id')::uuid and c.status in ('active','restored')) then raise exception 'reviewed ministry contingency required' using errcode='22023';end if;
 end if;
 rows_value:='[]'::jsonb;
 for stop in select value from jsonb_array_elements(snap->'stops') loop
  select count(*) into n from jsonb_array_elements(p->'stops') x where x->>'stop_id'=stop->>'stop_id';
  if n<>1 then raise exception 'exact stop mapping required' using errcode='22023';end if;
  select value into m from jsonb_array_elements(p->'stops') where value->>'stop_id'=stop->>'stop_id';
  dest_code:=m->>'destination_code';ref_value:=m->>'document_reference';
  if (m-array['stop_id','destination_code','document_reference','evidence_reference'])<>'{}'::jsonb or coalesce(dest_code,'')!~'^[0-9]{5}$' or nullif(trim(stop->>'customer_document'),'') is null then raise exception 'invalid destination or customer identity' using errcode='22023';end if;
  if mode_value='public_intermunicipal' and dest_code=origin_code then raise exception 'municipal transport requires separate regulatory workflow' using errcode='22023';end if;
  if mode_value='public_municipal' and dest_code<>origin_code then raise exception 'municipal destination outside origin' using errcode='22023';end if;
  perform private.catalog_text(ref_value,100,true);perform private.catalog_text(m->>'evidence_reference',300,true);
  rows_value:=rows_value||jsonb_build_array(m);
 end loop;
 if mode_value in ('public_intermunicipal','public_municipal') and (select count(distinct x->>'document_reference') from jsonb_array_elements(rows_value)x)<>jsonb_array_length(rows_value) then raise exception 'duplicate external remesa reference' using errcode='22023';end if;
 return jsonb_build_object('version',1,'official_document',false,'purpose','internal_transport_compliance_evidence','snapshot',snap,'mapping',p-'stops','stops',rows_value);
end $$;
revoke all on function private.transport_compliance_payload(uuid,uuid,jsonb) from public,anon,authenticated;

create function private.guard_rndc_contingency_packet() returns trigger language plpgsql security invoker set search_path='' as $$
declare c public.rndc_contingencies%rowtype;
begin
 new.contingency_id:=nullif(new.inputs->>'contingency_id','')::uuid;
 if new.contingency_id is not null and new.status in ('draft','approved') then
  select * into strict c from public.rndc_contingencies where organization_id=new.organization_id and id=new.contingency_id;
  if c.status<>'active' or c.started_at>clock_timestamp() then raise exception 'active ministry contingency required' using errcode='22023';end if;
 end if;
 if new.contingency_id is null and new.mode in ('public_municipal','public_intermunicipal') and new.status in ('draft','approved') and exists(
  select 1 from public.rndc_regularizations r cross join lateral jsonb_array_elements(r.official_stops) x cross join lateral jsonb_array_elements(new.payload->'stops') y
  where r.organization_id=new.organization_id and r.carrier_nit=new.carrier_nit and r.status in ('draft','approved')
  and (r.official_manifest_reference=new.manifest_reference or upper(trim(x->>'official_reference'))=upper(trim(y->>'document_reference')))
 ) then raise exception 'official transport reference already regularized' using errcode='23505';end if;
 return new;
end $$;
revoke all on function private.guard_rndc_contingency_packet() from public,anon,authenticated;
create trigger guard_rndc_contingency_packet before insert or update of status on public.transport_compliance_packets for each row execute function private.guard_rndc_contingency_packet();
create function private.guard_rndc_contingency_departure() returns trigger language plpgsql security invoker set search_path='' as $$
declare j public.transport_compliance_packets%rowtype;
begin
 if old.status='reserved' and new.status='in_transit' then
  select * into j from public.transport_compliance_packets where organization_id=new.organization_id and dispatch_id=new.id and status='approved';
  if found and j.contingency_id is not null and not exists(select 1 from public.rndc_contingencies where organization_id=new.organization_id and id=j.contingency_id and status='active') and not exists(select 1 from public.rndc_regularizations where organization_id=new.organization_id and packet_id=j.id and status='approved') then raise exception 'contingency restored; regularize before departure' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_rndc_contingency_departure() from public,anon,authenticated;
create trigger guard_rndc_contingency_departure before update of status on public.dispatches for each row execute function private.guard_rndc_contingency_departure();
create function private.guard_rndc_contingency_closure() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status in ('draft','approved') and exists(select 1 from public.transport_compliance_packets where organization_id=new.organization_id and id=new.packet_id and contingency_id is not null) and not exists(select 1 from public.rndc_regularizations where organization_id=new.organization_id and packet_id=new.packet_id and status='approved') then raise exception 'regularization required before official closure review' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_rndc_contingency_closure() from public,anon,authenticated;
create trigger guard_rndc_contingency_closure before insert or update of status on public.transport_compliance_closures for each row execute function private.guard_rndc_contingency_closure();

create function private.rndc_contingency_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;c public.rndc_contingencies%rowtype;j public.transport_compliance_packets%rowtype;r public.rndc_regularizations%rowtype;rid uuid;moment timestamptz;note_value text;decision_value text;refs jsonb;stop jsonb;m jsonb;manifest text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('rndc_contingency.open','rndc_contingency.review','rndc_contingency.restore','rndc_contingency.report','rndc_contingency.report_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>24000 then raise exception 'invalid contingency command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if act in ('rndc_contingency.review','rndc_contingency.restore','rndc_contingency.report_review') and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='rndc_contingency.open' then
  if (p-array['started_at','cause','source_reference','evidence_reference','portal_unavailable','webservice_unavailable'])<>'{}'::jsonb or p->>'cause' is distinct from 'ministry_infrastructure' or p->'portal_unavailable' is distinct from 'true'::jsonb or p->'webservice_unavailable' is distinct from 'true'::jsonb then raise exception 'ministry outage and both unavailable channels required' using errcode='22023';end if;
  if coalesce(p->>'started_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'explicit timestamp offset required' using errcode='22023';end if;
  moment:=(p->>'started_at')::timestamptz;
  if moment>clock_timestamp() or moment<'2000-01-01'::timestamptz then raise exception 'invalid contingency time' using errcode='22023';end if;
  insert into public.rndc_contingencies(organization_id,started_at,source_reference,evidence_reference,cause,portal_unavailable,webservice_unavailable,created_by) values(org,moment,private.catalog_text(p->>'source_reference',300,true),private.catalog_text(p->>'evidence_reference',300,true),'ministry_infrastructure',true,true,actor) returning id into rid;
 elsif act='rndc_contingency.review' then
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('active','rejected') then raise exception 'invalid contingency decision' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict c from public.rndc_contingencies where organization_id=org and id=rid and status='draft';
  if c.created_by=actor then raise exception 'independent contingency review required' using errcode='42501';end if;
  update public.rndc_contingencies set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
 elsif act='rndc_contingency.restore' then
  if (p-array['id','restored_at','evidence_reference'])<>'{}'::jsonb or coalesce(p->>'restored_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'invalid restoration evidence or timestamp' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict c from public.rndc_contingencies where organization_id=org and id=rid and status='active';
  moment:=(p->>'restored_at')::timestamptz;
  if moment<c.started_at or moment>clock_timestamp() then raise exception 'invalid restoration time' using errcode='22023';end if;
  update public.rndc_contingencies set status='restored',restored_at=moment,restored_by=actor,restoration_evidence=private.catalog_text(p->>'evidence_reference',300,true) where id=rid;
 elsif act='rndc_contingency.report' then
  if (p-array['packet_id','submitted_at','official_manifest_reference','official_stops','evidence_reference'])<>'{}'::jsonb or jsonb_typeof(p->'official_stops') is distinct from 'array' or coalesce(p->>'official_manifest_reference','')!~'^[A-Z0-9-]{3,80}$' or coalesce(p->>'submitted_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'invalid regularization mapping' using errcode='22023';end if;
  select * into strict j from public.transport_compliance_packets where organization_id=org and id=(p->>'packet_id')::uuid and status='approved' and contingency_id is not null;
  select * into strict c from public.rndc_contingencies where organization_id=org and id=j.contingency_id and status='restored';
  moment:=(p->>'submitted_at')::timestamptz;
  if moment<c.restored_at or moment>clock_timestamp() then raise exception 'invalid submission time' using errcode='22023';end if;
  if jsonb_array_length(p->'official_stops')<>jsonb_array_length(j.payload->'stops') then raise exception 'exact regularization stop mapping required' using errcode='22023';end if;
  refs:='[]'::jsonb;manifest:=p->>'official_manifest_reference';
  for stop in select value from jsonb_array_elements(j.payload->'stops') loop
   if (select count(*) from jsonb_array_elements(p->'official_stops') x where x->>'stop_id'=stop->>'stop_id')<>1 then raise exception 'exact regularization stop mapping required' using errcode='22023';end if;
   select value into m from jsonb_array_elements(p->'official_stops') where value->>'stop_id'=stop->>'stop_id';
   if (m-array['stop_id','official_reference','evidence_reference'])<>'{}'::jsonb or coalesce(m->>'official_reference','')!~'^[A-Z0-9-]{3,100}$' then raise exception 'invalid official remesa reference' using errcode='22023';end if;
   perform private.catalog_text(m->>'evidence_reference',300,true);refs:=refs||jsonb_build_array(m);
  end loop;
  if (select count(distinct x->>'official_reference') from jsonb_array_elements(refs)x)<>jsonb_array_length(refs) then raise exception 'duplicate official remesa reference' using errcode='23505';end if;
  if exists(select 1 from public.transport_compliance_packets k where k.organization_id=org and k.carrier_nit=j.carrier_nit and k.contingency_id is null and k.status in ('draft','approved') and (k.manifest_reference=manifest or exists(select 1 from jsonb_array_elements(k.payload->'stops') a cross join jsonb_array_elements(refs) b where upper(trim(a->>'document_reference'))=b->>'official_reference'))) or exists(select 1 from public.rndc_regularizations rr cross join lateral jsonb_array_elements(rr.official_stops) a cross join lateral jsonb_array_elements(refs) b where rr.organization_id=org and rr.carrier_nit=j.carrier_nit and rr.status in ('draft','approved') and a->>'official_reference'=b->>'official_reference') then raise exception 'official transport reference already registered' using errcode='23505';end if;
  insert into public.rndc_regularizations(organization_id,packet_id,official_manifest_reference,carrier_nit,official_stops,submitted_at,deadline_at,evidence_reference,created_by) values(org,j.id,manifest,j.carrier_nit,refs,moment,c.restored_at+interval '48 hours',private.catalog_text(p->>'evidence_reference',300,true),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid regularization decision' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict r from public.rndc_regularizations where organization_id=org and id=rid and status='draft';
  if r.created_by=actor then raise exception 'independent regularization review required' using errcode='42501';end if;
  if p->>'decision'='approved' and not exists(select 1 from public.transport_compliance_packets where organization_id=org and id=r.packet_id and status='approved') then raise exception 'contingency packet changed' using errcode='22023';end if;
  update public.rndc_regularizations set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.rndc_contingency_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.rndc_contingency_command(uuid,uuid,text,jsonb) to authenticated;
create function public.rndc_contingency_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.rndc_contingency_command(org,req,act,p)$$;
revoke all on function public.rndc_contingency_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.rndc_contingency_command(uuid,uuid,text,jsonb) to authenticated;
create view public.rndc_contingency_worklist with(security_invoker=true) as
select j.organization_id,j.id packet_id,j.dispatch_id,j.mode,j.manifest_reference provisional_manifest,j.carrier_nit,j.status packet_status,
 c.id contingency_id,c.status contingency_status,c.restored_at,c.restored_at+interval '48 hours' deadline_at,d.reference,d.status dispatch_status,
 r.id regularization_id,r.status regularization_status,r.official_manifest_reference,r.submitted_at,r.created_by regularization_creator,
 case when r.status='approved' then case when r.submitted_at<=r.deadline_at then 'reported_on_time' else 'reported_late' end
 when r.status='draft' then 'review_pending' when c.status='active' then 'outage_active'
 when c.status='restored' and clock_timestamp()>c.restored_at+interval '48 hours' then 'overdue' when c.status='restored' then 'awaiting_report' else 'not_active' end readiness
from public.transport_compliance_packets j join public.rndc_contingencies c on c.organization_id=j.organization_id and c.id=j.contingency_id
join public.dispatches d on d.organization_id=j.organization_id and d.id=j.dispatch_id
left join public.rndc_regularizations r on r.organization_id=j.organization_id and r.packet_id=j.id and r.status in ('draft','approved')
where j.status='approved';
revoke all on public.rndc_contingency_worklist from public,anon,authenticated;
grant select on public.rndc_contingency_worklist to authenticated;

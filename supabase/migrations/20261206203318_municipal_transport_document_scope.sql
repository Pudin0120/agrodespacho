alter table public.transport_compliance_packets drop constraint transport_compliance_packets_mode_check;
alter table public.transport_compliance_packets add constraint transport_compliance_packets_mode_check check(mode in ('private_own_goods','public_intermunicipal','public_municipal'));
alter table public.transport_compliance_packets drop constraint transport_compliance_packets_check;
alter table public.transport_compliance_packets add constraint transport_compliance_packets_carrier_check check((mode in ('public_intermunicipal','public_municipal') and carrier_nit is not null and manifest_reference is not null) or (mode='private_own_goods' and carrier_nit is null and manifest_reference is null));
drop index public.transport_manifest_active;
create unique index transport_manifest_active on public.transport_compliance_packets(organization_id,carrier_nit,manifest_reference) where status in ('draft','approved') and mode in ('public_intermunicipal','public_municipal');
create or replace function private.transport_compliance_payload(org uuid,trip uuid,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare snap jsonb;mode_value text;stop jsonb;m jsonb;rows_value jsonb;origin_code text;dest_code text;carrier text;manifest text;ref_value text;day_value date;n int;doc text;
begin
 snap:=private.transport_dispatch_snapshot(org,trip);
 if snap is null or nullif(trim(snap->>'branch_address'),'') is null or nullif(trim(snap->>'driver_document'),'') is null or snap->>'license_expires_on' is null or (snap->>'license_expires_on')::date<(snap->>'scheduled_date')::date then raise exception 'transport identity or origin incomplete' using errcode='22023';end if;
 if (p-array['mode','origin_code','carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence','ownership_evidence','vehicle_possession_evidence','stops'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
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
create or replace function private.guard_transport_remesa_reuse() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.mode in ('public_intermunicipal','public_municipal') and new.status in ('draft','approved') then
  -- All packet mutations are serialized by the organization lock in the command.
  if exists(select 1 from public.transport_compliance_packets j cross join lateral jsonb_array_elements(j.payload->'stops') a cross join lateral jsonb_array_elements(new.payload->'stops') b where j.organization_id=new.organization_id and j.id<>new.id and j.dispatch_id<>new.dispatch_id and j.mode in ('public_intermunicipal','public_municipal') and j.status in ('draft','approved') and j.carrier_nit=new.carrier_nit and upper(trim(a->>'document_reference'))=upper(trim(b->>'document_reference'))) then raise exception 'external remesa already assigned to another dispatch' using errcode='23505';end if;
  if (select count(distinct upper(trim(x->>'document_reference'))) from jsonb_array_elements(new.payload->'stops') x)<>jsonb_array_length(new.payload->'stops') then raise exception 'duplicate external remesa reference' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_transport_remesa_reuse() from public,anon,authenticated;

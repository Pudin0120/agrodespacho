alter table public.transport_compliance_packets drop constraint transport_compliance_packets_mode_check;
alter table public.transport_compliance_packets add constraint transport_compliance_packets_mode_check check(mode in ('private_own_goods','public_intermunicipal','public_municipal','direct_agro'));
alter table public.transport_compliance_packets drop constraint transport_compliance_packets_carrier_check;
alter table public.transport_compliance_packets add constraint transport_compliance_packets_carrier_check check((mode in ('public_intermunicipal','public_municipal') and carrier_nit is not null and manifest_reference is not null) or (mode in ('private_own_goods','direct_agro') and carrier_nit is null and manifest_reference is null));
alter table public.transport_compliance_packets add column direct_reference text generated always as (inputs->'direct'->>'reference') stored;
alter table public.transport_compliance_packets add constraint transport_direct_reference_check check((mode='direct_agro')=(direct_reference is not null));
create unique index transport_direct_active on public.transport_compliance_packets(organization_id,direct_reference) where status in ('draft','approved') and mode='direct_agro';
create function private.validate_direct_agro_transport(org uuid,trip uuid,snap jsonb,m jsonb) returns void language plpgsql stable security invoker set search_path='' as $$
declare prod record;item jsonb;report_time timestamptz;load_time timestamptz;n int;
begin
 if jsonb_typeof(m) is distinct from 'object' or (m-array['reference','evidence_reference','owner_authorization','soat_evidence','rtm_evidence','eligibility_evidence','rural_origin','urban_destination','fresh_unprocessed','public_vehicle','reported_at','first_loading_at','products'])<>'{}'::jsonb or jsonb_typeof(m->'products') is distinct from 'array' then raise exception 'invalid direct registration mapping' using errcode='22023';end if;
 if jsonb_array_length(snap->'stops')<>1 or snap->>'vehicle_owner' is null or m->'rural_origin' is distinct from 'true'::jsonb or m->'urban_destination' is distinct from 'true'::jsonb or m->'fresh_unprocessed' is distinct from 'true'::jsonb or m->'public_vehicle' is distinct from 'true'::jsonb then raise exception 'direct agro eligibility evidence required' using errcode='22023';end if;
 if coalesce(m->>'reference','')!~'^[A-Z0-9-]{3,100}$' then raise exception 'invalid direct registration reference' using errcode='22023';end if;
 perform private.catalog_text(m->>'evidence_reference',300,true);
 perform private.catalog_text(m->>'soat_evidence',300,true);
 perform private.catalog_text(m->>'rtm_evidence',300,true);
 perform private.catalog_text(m->>'eligibility_evidence',500,true);
 if snap->>'vehicle_owner'<>snap->>'driver_id' then perform private.catalog_text(m->>'owner_authorization',300,true);end if;
 if coalesce(m->>'reported_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' or coalesce(m->>'first_loading_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'explicit timestamp offset required' using errcode='22023';end if;
 report_time:=(m->>'reported_at')::timestamptz;load_time:=(m->>'first_loading_at')::timestamptz;
 if report_time>=load_time or load_time>statement_timestamp() or report_time<'2000-01-01'::timestamptz then raise exception 'direct registration must precede first loading' using errcode='22023';end if;
 select count(distinct product_id) into n from public.dispatch_items where organization_id=org and dispatch_id=trip;
 if n=0 or jsonb_array_length(m->'products')<>n then raise exception 'exact direct product mapping required' using errcode='22023';end if;
 for prod in select distinct product_id from public.dispatch_items where organization_id=org and dispatch_id=trip loop
  if (select count(*) from jsonb_array_elements(m->'products') x where x->>'product_id'=prod.product_id::text)<>1 then raise exception 'exact direct product mapping required' using errcode='22023';end if;
  select value into item from jsonb_array_elements(m->'products') where value->>'product_id'=prod.product_id::text;
  if (item-array['product_id','hs_code','evidence_reference'])<>'{}'::jsonb or coalesce(item->>'hs_code','')!~'^070[1-9][0-9]{2}$' then raise exception 'direct agro limited to reviewed fresh vegetable classifications' using errcode='22023';end if;
  perform private.catalog_text(item->>'evidence_reference',300,true);
 end loop;
end $$;
revoke all on function private.validate_direct_agro_transport(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
create or replace function private.transport_compliance_payload(org uuid,trip uuid,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare snap jsonb;mode_value text;stop jsonb;m jsonb;rows_value jsonb;origin_code text;dest_code text;carrier text;manifest text;ref_value text;day_value date;n int;doc text;
begin
 snap:=private.transport_dispatch_snapshot(org,trip);
 if snap is null or nullif(trim(snap->>'branch_address'),'') is null or nullif(trim(snap->>'driver_document'),'') is null or snap->>'license_expires_on' is null or (snap->>'license_expires_on')::date<(snap->>'scheduled_date')::date then raise exception 'transport identity or origin incomplete' using errcode='22023';end if;
 if (p-array['mode','origin_code','carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence','ownership_evidence','vehicle_possession_evidence','stops','contingency_id','direct'])<>'{}'::jsonb or jsonb_typeof(p->'stops') is distinct from 'array' then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 mode_value:=p->>'mode';origin_code:=p->>'origin_code';
 if coalesce(mode_value,'') not in ('private_own_goods','public_intermunicipal','public_municipal','direct_agro') or coalesce(origin_code,'')!~'^[0-9]{5}$' or jsonb_array_length(p->'stops')<>jsonb_array_length(snap->'stops') or jsonb_array_length(p->'stops') not between 1 and 20 then raise exception 'invalid transport compliance mapping' using errcode='22023';end if;
 if mode_value<>'direct_agro' and p?'direct' then raise exception 'direct registration requires direct agro mode' using errcode='22023';end if;
 if mode_value='direct_agro' then
  if p ?| array['carrier_nit','carrier_name','carrier_authorization','manifest_reference','manifest_evidence','ownership_evidence','vehicle_possession_evidence','contingency_id'] then raise exception 'direct registration cannot claim carrier manifest or contingency' using errcode='22023';end if;
  perform private.validate_direct_agro_transport(org,trip,snap,p->'direct');
 elsif mode_value in ('public_intermunicipal','public_municipal') then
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
  if mode_value='direct_agro' and ref_value is distinct from p->'direct'->>'reference' then raise exception 'direct reference must match trip registration' using errcode='22023';end if;
  perform private.catalog_text(ref_value,100,true);perform private.catalog_text(m->>'evidence_reference',300,true);
  rows_value:=rows_value||jsonb_build_array(m);
 end loop;
 if mode_value in ('public_intermunicipal','public_municipal') and (select count(distinct x->>'document_reference') from jsonb_array_elements(rows_value)x)<>jsonb_array_length(rows_value) then raise exception 'duplicate external remesa reference' using errcode='22023';end if;
 return jsonb_build_object('version',1,'official_document',false,'purpose','internal_transport_compliance_evidence','snapshot',snap,'mapping',p-'stops','stops',rows_value);
end $$;
revoke all on function private.transport_compliance_payload(uuid,uuid,jsonb) from public,anon,authenticated;


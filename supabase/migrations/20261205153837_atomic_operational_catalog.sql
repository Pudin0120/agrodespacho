-- Atomic master-data registration, with no personal data copied to the command ledger.
create function private.catalog_text(v text,max_len integer,required boolean default false) returns text language plpgsql immutable set search_path='' as $$
declare value text:=nullif(trim(v),'');
begin
 if (required and value is null) or length(value)>max_len or value~'[[:cntrl:]]' then raise exception 'invalid catalog field' using errcode='22023';end if;
 return value;
end $$;
revoke all on function private.catalog_text(text,integer,boolean) from public,anon,authenticated;
create function private.catalog_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; digest jsonb; result jsonb; rid uuid; party_key uuid; product_key uuid; role_value text; roles text[]; person text; doc_type text; doc_no text; plate_value text; unit_value text; kg numeric; owner_key uuid; expiry date; category text; allowed_roles text[]; is_trade boolean; is_logistics boolean;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('party.create','party.add_role','driver.configure','vehicle.create','presentation.create') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid catalog request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 is_trade:=private.has_role(org,array['owner','admin','commercial']);
 is_logistics:=private.has_role(org,array['owner','admin','logistics']);
 if not (is_trade or is_logistics) or (act in ('vehicle.create','driver.configure') and not is_logistics) or (act='presentation.create' and not is_trade) then raise exception 'not authorized' using errcode='42501';end if;
 allowed_roles:=array[]::text[];
 if is_trade then allowed_roles:=allowed_roles||array['producer','supplier','customer','broker'];end if;
 if is_logistics then allowed_roles:=allowed_roles||array['driver','vehicle_owner','carrier','loader','unloader'];end if;
 if act='party.create' then
  if jsonb_typeof(p->'roles') is distinct from 'array' or jsonb_array_length(p->'roles') not between 1 and 9 then raise exception 'invalid party roles' using errcode='22023';end if;
  select array_agg(distinct v) into roles from jsonb_array_elements_text(p->'roles') v;
  if roles is null or not roles <@ allowed_roles then raise exception 'not authorized' using errcode='42501';end if;
 elsif act='party.add_role' then
  role_value:=p->>'role';
  if role_value is null or not role_value=any(allowed_roles) then raise exception 'not authorized' using errcode='42501';end if;
 end if;
 digest:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>digest then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='party.create' then
  person:=p->>'person_type';doc_type:=upper(private.catalog_text(p->>'document_type',20));doc_no:=private.catalog_text(p->>'document_number',40);
  if person is null or person not in ('natural','legal') or (doc_type is null)<>(doc_no is null) or ('driver'=any(roles) and person<>'natural') then raise exception 'invalid party identity' using errcode='22023';end if;
  if private.catalog_text(p->>'email',254) is not null and (p->>'email')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'invalid party email' using errcode='22023';end if;
  insert into public.parties(organization_id,display_name,person_type,document_type,document_number,phone,email,municipality)
  values(org,private.catalog_text(p->>'display_name',180,true),person,doc_type,doc_no,private.catalog_text(p->>'phone',40),lower(private.catalog_text(p->>'email',254)),private.catalog_text(p->>'municipality',120)) returning id into rid;
  insert into public.party_roles(organization_id,party_id,role) select org,rid,v from unnest(roles) v;
  if 'driver'=any(roles) then
   category:=upper(private.catalog_text(p->>'license_category',10,true));expiry:=(nullif(p->>'license_expires_on',''))::date;
   if category not in ('A1','A2','B1','B2','B3','C1','C2','C3') or expiry is null then raise exception 'invalid driver license' using errcode='22023';end if;
   insert into public.driver_profiles(organization_id,party_id,license_category,license_expires_on) values(org,rid,category,expiry);
  end if;
 elsif act in ('party.add_role','driver.configure') then
  party_key:=(p->>'party_id')::uuid;
  select person_type into strict person from public.parties where organization_id=org and id=party_key and active;
  if act='party.add_role' then
   if role_value='driver' then raise exception 'use driver configuration' using errcode='22023';end if;
   insert into public.party_roles(organization_id,party_id,role) values(org,party_key,role_value) on conflict do nothing;
  else
   if person<>'natural' then raise exception 'invalid party identity' using errcode='22023';end if;
   category:=upper(private.catalog_text(p->>'license_category',10,true));expiry:=(nullif(p->>'license_expires_on',''))::date;
   if category not in ('A1','A2','B1','B2','B3','C1','C2','C3') or expiry is null then raise exception 'invalid driver license' using errcode='22023';end if;
   insert into public.party_roles(organization_id,party_id,role) values(org,party_key,'driver') on conflict do nothing;
   insert into public.driver_profiles(organization_id,party_id,license_category,license_expires_on) values(org,party_key,category,expiry)
   on conflict(organization_id,party_id) do update set license_category=excluded.license_category,license_expires_on=excluded.license_expires_on;
  end if;rid:=party_key;
 elsif act='vehicle.create' then
  plate_value:=upper(private.catalog_text(p->>'plate',12,true));owner_key:=(nullif(p->>'owner_party_id',''))::uuid;
  if plate_value!~'^[A-Z0-9-]{3,12}$' or (p->>'capacity_kg') is null or (p->>'capacity_kg')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid vehicle capacity or plate' using errcode='22023';end if;
  kg:=(p->>'capacity_kg')::numeric;if kg<=0 then raise exception 'invalid vehicle capacity or plate' using errcode='22023';end if;
  if owner_key is not null and not exists(select 1 from public.parties a join public.party_roles b on a.organization_id=b.organization_id and a.id=b.party_id where a.organization_id=org and a.id=owner_key and a.active and b.role='vehicle_owner') then raise exception 'invalid vehicle owner' using errcode='22023';end if;
  insert into public.vehicles(organization_id,plate,vehicle_type,brand,model_year,capacity_kg,owner_party_id)
  values(org,plate_value,private.catalog_text(p->>'vehicle_type',80,true),private.catalog_text(p->>'brand',80),(nullif(p->>'model_year',''))::smallint,kg,owner_key) returning id into rid;
 else
  product_key:=(p->>'product_id')::uuid;unit_value:=p->>'unit';
  if unit_value is null or unit_value not in ('bag','kg','tonne','crate','unit') or not exists(select 1 from public.products where organization_id=org and id=product_key and active) then raise exception 'invalid presentation product or unit' using errcode='22023';end if;
  if nullif(p->>'nominal_kg','') is not null then
   if (p->>'nominal_kg')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid nominal weight' using errcode='22023';end if;
   kg:=(p->>'nominal_kg')::numeric;if kg<=0 then raise exception 'invalid nominal weight' using errcode='22023';end if;
  end if;
  if (unit_value='kg' and kg is distinct from 1::numeric) or (unit_value='tonne' and kg is distinct from 1000::numeric) then raise exception 'invalid nominal weight' using errcode='22023';end if;
  insert into public.presentations(organization_id,product_id,name,unit,nominal_kg) values(org,product_key,private.catalog_text(p->>'name',120,true),unit_value,kg) returning id into rid;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,digest,result);
 return result;
end $$;
revoke all on function private.catalog_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.catalog_command(uuid,uuid,text,jsonb) to authenticated;
create function public.catalog_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.catalog_command(org,req,act,p)$$;
revoke all on function public.catalog_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.catalog_command(uuid,uuid,text,jsonb) to authenticated;

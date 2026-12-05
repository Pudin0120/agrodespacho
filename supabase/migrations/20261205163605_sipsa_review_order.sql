alter table public.sipsa_imports alter column created_at set default clock_timestamp();
create or replace function private.sipsa_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; fingerprint jsonb; result jsonb; rid uuid; batch public.sipsa_imports%rowtype; today date; curr char(3); r jsonb; val text; day_value date; lo numeric; hi numeric; av numeric;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('sipsa.import','sipsa.approve','sipsa.reject','sipsa.map') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>524288 then raise exception 'invalid SIPSA request' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into strict curr,today from public.organizations where id=org for update;
 if curr<>'COP' or not private.has_role(org,case when act='sipsa.import' then array['owner','admin','commercial'] when act='sipsa.map' then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 fingerprint:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>fingerprint then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='sipsa.import' then
  if (p-array['source_url','source_scope','declared_sha256','source_note','unit_confirmed','rows'])<>'{}'::jsonb or p->'unit_confirmed' is distinct from 'true'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 250 then raise exception 'confirm COP/kg and valid import rows' using errcode='22023';end if;
  insert into public.sipsa_imports(organization_id,source_url,source_scope,declared_sha256,source_note,row_count,created_by) values(org,private.catalog_text(p->>'source_url',500,true),p->>'source_scope',p->>'declared_sha256',private.catalog_text(p->>'source_note',500,true),jsonb_array_length(p->'rows'),actor) returning id into rid;
  for r in select value from jsonb_array_elements(p->'rows') loop
   if jsonb_typeof(r) is distinct from 'object' or (r-array['product_code','product_name','market_code','market_name','price_date','min_cop_kg','max_cop_kg','avg_cop_kg'])<>'{}'::jsonb or (r->>'price_date') is null or (r->>'price_date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid SIPSA row' using errcode='22023';end if;
   day_value:=(r->>'price_date')::date;
   if day_value<'2012-01-01' or day_value>today then raise exception 'invalid SIPSA date' using errcode='22023';end if;
   foreach val in array array[r->>'avg_cop_kg',r->>'min_cop_kg',r->>'max_cop_kg'] loop
    if val is not null and val!~'^[0-9]{1,10}(\.[0-9]{1,40})?$' then raise exception 'invalid SIPSA decimal' using errcode='22023';end if;
   end loop;
   av:=(r->>'avg_cop_kg')::numeric;lo:=(r->>'min_cop_kg')::numeric;hi:=(r->>'max_cop_kg')::numeric;
   insert into public.sipsa_observations(organization_id,import_id,product_code,product_name,market_code,market_name,price_date,min_cop_kg,max_cop_kg,avg_cop_kg) values(org,rid,r->>'product_code',private.catalog_text(r->>'product_name',180,true),r->>'market_code',private.catalog_text(r->>'market_name',180,true),day_value,lo,hi,av);
  end loop;
 elsif act='sipsa.map' then
  if not exists(select 1 from public.sipsa_observations o join public.sipsa_imports b on b.organization_id=o.organization_id and b.id=o.import_id where o.organization_id=org and b.status='approved' and b.source_scope=p->>'source_scope' and o.product_code=p->>'product_code' and o.market_code=p->>'market_code') then raise exception 'approved source required';end if;
  if not exists(select 1 from public.products where organization_id=org and id=(p->>'product_id')::uuid and active) then raise exception 'invalid active product';end if;
  insert into public.sipsa_mappings(organization_id,source_scope,product_code,market_code,product_id,local_market,reason,created_by) values(org,p->>'source_scope',p->>'product_code',p->>'market_code',(p->>'product_id')::uuid,private.catalog_text(p->>'local_market',120,true),private.catalog_text(p->>'reason',500,true),actor) returning id into rid;
 else
  select * into strict batch from public.sipsa_imports where organization_id=org and id=(p->>'id')::uuid and status='draft';
  if batch.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  if length(coalesce(trim(p->>'reason'),''))<5 then raise exception 'review reason required' using errcode='22023';end if;
  update public.sipsa_imports set status=case when act='sipsa.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'reason',500,true) where id=batch.id;rid:=batch.id;
 end if;
 result:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,fingerprint,result);return result;
end $$;

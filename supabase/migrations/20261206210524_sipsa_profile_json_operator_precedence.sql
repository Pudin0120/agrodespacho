create or replace function private.sipsa_profile_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;f public.sipsa_acquisition_profiles%rowtype;rid uuid;k text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('sipsa_profile.create','sipsa_profile.review','sipsa_profile.retire') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid acquisition profile command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org and currency_code='COP' for update;
 if not found or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='sipsa_profile.create' then
  if (p-array['name','sheet_name','header_row','columns','scope','unit_evidence'])<>'{}'::jsonb or jsonb_typeof(p->'columns') is distinct from 'object' or ((p->'columns')-array['product_name','market_name','product_code','market_code','min_cop_kg','max_cop_kg','avg_cop_kg','unit'])<>'{}'::jsonb then raise exception 'invalid acquisition profile' using errcode='22023';end if;
  foreach k in array array['product_name','market_name','min_cop_kg','max_cop_kg','avg_cop_kg','unit'] loop
   if jsonb_typeof(p->'columns'->k) is distinct from 'string' or length(trim(p->'columns'->>k)) not between 1 and 180 then raise exception 'required source header missing' using errcode='22023';end if;
  end loop;
  if (select count(*) from jsonb_each_text(p->'columns'))<>(select count(distinct value) from jsonb_each_text(p->'columns')) or ((p->'columns')?'product_code')<>((p->'columns')?'market_code') then raise exception 'ambiguous source header mapping' using errcode='22023';end if;
  insert into public.sipsa_acquisition_profiles(organization_id,name,sheet_name,header_row,columns,scope,unit_evidence,created_by)
  values(org,private.catalog_text(p->>'name',100,true),p->>'sheet_name',(p->>'header_row')::integer,p->'columns',p->>'scope',private.catalog_text(p->>'unit_evidence',500,true),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid acquisition profile review' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict f from public.sipsa_acquisition_profiles where organization_id=org and id=rid;
  if act='sipsa_profile.review' then
   if f.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid acquisition profile review' using errcode='22023';end if;
   if f.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   update public.sipsa_acquisition_profiles set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
  else
   if f.status<>'approved' then raise exception 'approved acquisition profile required' using errcode='22023';end if;
   perform private.catalog_text(p->>'note',500,true);
   update public.sipsa_acquisition_profiles set status='retired',retired_at=clock_timestamp(),retired_by=actor where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.sipsa_profile_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.sipsa_profile_command(uuid,uuid,text,jsonb) to authenticated;

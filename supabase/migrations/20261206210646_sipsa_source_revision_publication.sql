alter table public.sipsa_acquisitions drop constraint sipsa_acquisitions_organization_id_source_url_source_sha256_key;
alter table public.sipsa_acquisitions add constraint sipsa_source_profile_revision_key unique(organization_id,source_url,source_sha256,profile_id);
create or replace function public.sipsa_stage_acquisition(org uuid,actor uuid,profile_key uuid,p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f public.sipsa_acquisition_profiles%rowtype;a public.sipsa_acquisitions%rowtype;rid uuid;batch_id uuid;src text;digest text;norm text;date_value date;today date;expected_url text;n int;i int;part jsonb;r jsonb;v text;lo numeric;hi numeric;av numeric;months text[]:=array['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
begin
 if actor is null or not exists(select 1 from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin','commercial')) then raise exception 'not authorized' using errcode='42501';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org and currency_code='COP' for update;
 if not exists(select 1 from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin','commercial')) then raise exception 'not authorized' using errcode='42501';end if;
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>6000000 or (p-array['source_url','publication_date','source_sha256','source_bytes','archive_reference','rows'])<>'{}'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 10000 then raise exception 'invalid acquisition payload' using errcode='22023';end if;
 select * into strict f from public.sipsa_acquisition_profiles where organization_id=org and id=profile_key and status='approved';
 src:=p->>'source_url';digest:=p->>'source_sha256';date_value:=(p->>'publication_date')::date;n:=jsonb_array_length(p->'rows');
 expected_url:='https://www.dane.gov.co/files/operaciones/SIPSA/anex-SIPSADiario-'||to_char(date_value,'DD')||months[extract(month from date_value)::int]||to_char(date_value,'YYYY')||'.xlsx';
 if src is distinct from expected_url or date_value<date '2012-01-01' or date_value>today or coalesce(digest,'')!~'^[0-9a-f]{64}$' or p->>'archive_reference' is distinct from digest||'.xlsx' then raise exception 'invalid official acquisition reference' using errcode='22023';end if;
 norm:=encode(sha256(convert_to((p->'rows')::text,'UTF8')),'hex');
 select * into a from public.sipsa_acquisitions where organization_id=org and source_url=src and source_sha256=digest and profile_id=profile_key;
 if found then
  if a.profile_id<>profile_key or a.normalized_sha256<>norm or a.source_bytes<>(p->>'source_bytes')::int then raise exception 'acquisition content conflict' using errcode='23505';end if;
  return jsonb_build_object('id',a.id,'state','existing','row_count',a.row_count,'batch_count',a.batch_count);
 end if;
 if exists(select 1 from jsonb_array_elements(p->'rows') x group by x->>'product_code',x->>'market_code',x->>'price_date' having count(*)>1) then raise exception 'duplicate normalized observation' using errcode='23505';end if;
 insert into public.sipsa_acquisitions(organization_id,profile_id,source_url,publication_date,source_sha256,source_bytes,archive_reference,normalized_sha256,row_count,batch_count,profile_snapshot,created_by)
 values(org,f.id,src,date_value,digest,(p->>'source_bytes')::int,p->>'archive_reference',norm,n,(n+249)/250,to_jsonb(f)-array['organization_id','created_by','reviewed_by','retired_by'],actor) returning id into rid;
 for i in 0..(n-1)/250 loop
  select jsonb_agg(value order by ord) into part from jsonb_array_elements(p->'rows') with ordinality x(value,ord) where ord>i*250 and ord<=(i+1)*250;
  insert into public.sipsa_imports(organization_id,source_url,source_scope,declared_sha256,source_note,row_count,created_by)
  values(org,src,f.scope,encode(sha256(convert_to(digest||':'||norm||':'||profile_key::text||':'||i::text,'UTF8')),'hex'),'Adquisición automática declarada por trabajador autorizado; original SHA-256 '||digest||'; perfil '||f.id::text||'; parte '||(i+1)::text,jsonb_array_length(part),actor) returning id into batch_id;
  for r in select value from jsonb_array_elements(part) loop
   if jsonb_typeof(r) is distinct from 'object' or (r-array['product_code','product_name','market_code','market_name','price_date','min_cop_kg','max_cop_kg','avg_cop_kg'])<>'{}'::jsonb or r->>'price_date' is distinct from date_value::text then raise exception 'invalid normalized acquisition row' using errcode='22023';end if;
   foreach v in array array[r->>'min_cop_kg',r->>'max_cop_kg',r->>'avg_cop_kg'] loop
    if coalesce(v,'')!~'^[0-9]{1,10}([.][0-9]{1,40})?$' then raise exception 'invalid normalized price' using errcode='22023';end if;
   end loop;
   lo:=(r->>'min_cop_kg')::numeric;hi:=(r->>'max_cop_kg')::numeric;av:=(r->>'avg_cop_kg')::numeric;
   insert into public.sipsa_observations(organization_id,import_id,product_code,product_name,market_code,market_name,price_date,min_cop_kg,max_cop_kg,avg_cop_kg)
   values(org,batch_id,r->>'product_code',r->>'product_name',r->>'market_code',r->>'market_name',date_value,lo,hi,av);
  end loop;
  insert into public.sipsa_acquisition_batches values(org,rid,batch_id,i+1);
 end loop;
 return jsonb_build_object('id',rid,'state','staged','row_count',n,'batch_count',(n+249)/250);
end $$;
revoke all on function public.sipsa_stage_acquisition(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sipsa_stage_acquisition(uuid,uuid,uuid,jsonb) to service_role;
create or replace view public.sipsa_acquisition_status with(security_invoker=true) as
select a.*,count(b.import_id) linked_batches,count(*) filter(where i.status='approved') approved_batches,count(*) filter(where i.status='draft') draft_batches,count(*) filter(where i.status='rejected') rejected_batches,max(i.reviewed_at) filter(where i.status='approved') completed_review_at
from public.sipsa_acquisitions a left join public.sipsa_acquisition_batches b on b.organization_id=a.organization_id and b.acquisition_id=a.id left join public.sipsa_imports i on i.organization_id=b.organization_id and i.id=b.import_id group by a.id;
create view public.sipsa_current_acquisitions with(security_invoker=true) as
select distinct on (organization_id,source_url,profile_snapshot->>'scope') organization_id,id,source_url,profile_snapshot->>'scope' source_scope,publication_date,completed_review_at
from public.sipsa_acquisition_status
where approved_batches=batch_count and linked_batches=batch_count
order by organization_id,source_url,profile_snapshot->>'scope',created_at desc,id desc;
revoke all on public.sipsa_current_acquisitions from public,anon,authenticated;
grant select on public.sipsa_current_acquisitions to authenticated;
create or replace view public.sipsa_latest with(security_invoker=true) as
select distinct on (o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date)
o.id,o.organization_id,o.import_id,o.product_code,o.product_name,o.market_code,o.market_name,o.price_date,o.min_cop_kg,o.max_cop_kg,o.avg_cop_kg,b.source_scope,b.source_url,b.declared_sha256,b.reviewed_at
from public.sipsa_observations o join public.sipsa_imports b on b.organization_id=o.organization_id and b.id=o.import_id
left join public.sipsa_acquisition_batches link on link.organization_id=b.organization_id and link.import_id=b.id
left join public.sipsa_current_acquisitions a on a.organization_id=link.organization_id and a.id=link.acquisition_id
where b.status='approved' and (link.acquisition_id is null or a.id is not null)
order by o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date,b.reviewed_at desc,b.created_at desc,b.id desc;

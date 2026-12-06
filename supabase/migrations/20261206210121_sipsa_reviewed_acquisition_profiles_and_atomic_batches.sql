create table public.sipsa_acquisition_profiles(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 name text not null check(length(trim(name)) between 3 and 100),sheet_name text not null check(length(sheet_name) between 1 and 31),
 header_row integer not null check(header_row between 1 and 100),columns jsonb not null check(jsonb_typeof(columns)='object'),
 scope text not null check(scope in ('market','city')),unit_evidence text not null check(length(trim(unit_evidence)) between 5 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected','retired')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,retired_at timestamptz,retired_by uuid references auth.users(id),
 unique(organization_id,id),check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check((status='retired')=(retired_by is not null and retired_at is not null))
);
create index sipsa_profile_actor on public.sipsa_acquisition_profiles(created_by);
create index sipsa_profile_reviewer on public.sipsa_acquisition_profiles(reviewed_by);
create index sipsa_profile_retired on public.sipsa_acquisition_profiles(retired_by);
create table public.sipsa_acquisitions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,profile_id uuid not null,
 source_url text not null check(source_url~'^https://www[.]dane[.]gov[.]co/files/operaciones/SIPSA/anex-SIPSADiario-[0-9]{2}(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[0-9]{4}[.]xlsx$'),
 publication_date date not null,source_sha256 text not null check(source_sha256~'^[0-9a-f]{64}$'),
 source_bytes integer not null check(source_bytes between 1 and 16777216),
 archive_reference text not null check(archive_reference~'^[0-9a-f]{64}[.]xlsx$'),
 normalized_sha256 text not null check(normalized_sha256~'^[0-9a-f]{64}$'),
 row_count integer not null check(row_count between 1 and 10000),batch_count integer not null check(batch_count between 1 and 40),
 profile_snapshot jsonb not null,created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,source_url,source_sha256),foreign key(organization_id,profile_id) references public.sipsa_acquisition_profiles(organization_id,id),
 check(archive_reference=source_sha256||'.xlsx')
);
create index sipsa_acquisition_profile on public.sipsa_acquisitions(organization_id,profile_id);
create index sipsa_acquisition_actor on public.sipsa_acquisitions(created_by);
create table public.sipsa_acquisition_batches(
 organization_id uuid not null,acquisition_id uuid not null,import_id uuid not null,part_no integer not null check(part_no between 1 and 40),
 primary key(organization_id,acquisition_id,part_no),unique(organization_id,import_id),
 foreign key(organization_id,acquisition_id) references public.sipsa_acquisitions(organization_id,id),
 foreign key(organization_id,import_id) references public.sipsa_imports(organization_id,id)
);
do $$declare t text;begin
 foreach t in array array['sipsa_acquisition_profiles','sipsa_acquisitions','sipsa_acquisition_batches'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy sipsa_acquisition_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''commercial'',''accountant'']))',t);
 end loop;
end $$;
create trigger sipsa_profile_audit after insert or update on public.sipsa_acquisition_profiles for each row execute function private.audit_change();
create trigger sipsa_acquisition_audit after insert on public.sipsa_acquisitions for each row execute function private.audit_change();
create function private.sipsa_profile_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;f public.sipsa_acquisition_profiles%rowtype;rid uuid;k text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('sipsa_profile.create','sipsa_profile.review','sipsa_profile.retire') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid acquisition profile command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org and currency_code='COP' for update;
 if not found or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='sipsa_profile.create' then
  if (p-array['name','sheet_name','header_row','columns','scope','unit_evidence'])<>'{}'::jsonb or jsonb_typeof(p->'columns') is distinct from 'object' or (p->'columns'-array['product_name','market_name','product_code','market_code','min_cop_kg','max_cop_kg','avg_cop_kg','unit'])<>'{}'::jsonb then raise exception 'invalid acquisition profile' using errcode='22023';end if;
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
create function public.sipsa_profile_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.sipsa_profile_command(org,req,act,p)$$;
revoke all on function public.sipsa_profile_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.sipsa_profile_command(uuid,uuid,text,jsonb) to authenticated;
-- Trusted worker only. Imports are always drafts and retain the authorized operator as creator.
create function public.sipsa_stage_acquisition(org uuid,actor uuid,profile_key uuid,p jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 select * into a from public.sipsa_acquisitions where organization_id=org and source_url=src and source_sha256=digest;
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
  values(org,src,f.scope,encode(sha256(convert_to(digest||':'||norm||':'||i::text,'UTF8')),'hex'),'Adquisición automática declarada por trabajador autorizado; original SHA-256 '||digest||'; perfil '||f.id::text||'; parte '||(i+1)::text,jsonb_array_length(part),actor) returning id into batch_id;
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
grant select on public.sipsa_acquisition_profiles,public.sipsa_acquisitions,public.sipsa_acquisition_batches to service_role;
grant insert on public.sipsa_acquisitions,public.sipsa_acquisition_batches,public.sipsa_imports,public.sipsa_observations to service_role;
create view public.sipsa_acquisition_status with(security_invoker=true) as
select a.*,count(b.import_id) linked_batches,count(*) filter(where i.status='approved') approved_batches,count(*) filter(where i.status='draft') draft_batches,count(*) filter(where i.status='rejected') rejected_batches
from public.sipsa_acquisitions a left join public.sipsa_acquisition_batches b on b.organization_id=a.organization_id and b.acquisition_id=a.id left join public.sipsa_imports i on i.organization_id=b.organization_id and i.id=b.import_id group by a.id;
revoke all on public.sipsa_acquisition_status from public,anon,authenticated;
grant select on public.sipsa_acquisition_status to authenticated;

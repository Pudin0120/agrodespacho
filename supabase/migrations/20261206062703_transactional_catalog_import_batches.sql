create table public.catalog_imports(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 catalog_kind text not null check(catalog_kind in ('products','parties','vehicles','presentations')),
 source_name text not null check(length(source_name) between 1 and 180),
 content_sha256 text not null check(content_sha256~'^[a-f0-9]{64}$'),
 row_count int not null check(row_count between 1 and 200),invalid_count int not null default 0 check(invalid_count>=0 and invalid_count<=row_count),
 status text not null check(status in ('validated','invalid','committed','cancelled')),
 revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 finalized_by uuid references auth.users(id),finalized_at timestamptz,
 unique(organization_id,id),
 check((status in ('committed','cancelled'))=(finalized_by is not null and finalized_at is not null)),
 check(status not in ('validated','committed') or invalid_count=0)
);
create index catalog_imports_org_idx on public.catalog_imports(organization_id,created_at desc);
create index catalog_imports_creator_idx on public.catalog_imports(created_by);
create index catalog_imports_finalizer_idx on public.catalog_imports(finalized_by);
create table public.catalog_import_rows(
 organization_id uuid not null,import_id uuid not null,row_no int not null check(row_no between 1 and 200),
 status text not null check(status in ('valid','invalid','committed')),error_code text,
 result_id uuid,
 primary key(organization_id,import_id,row_no),
 foreign key(organization_id,import_id) references public.catalog_imports(organization_id,id),
 check((status='invalid')=(error_code is not null)),check((status='committed')=(result_id is not null))
);
create table private.catalog_import_payloads(
 organization_id uuid not null,import_id uuid not null,row_no int not null,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 primary key(organization_id,import_id,row_no),
 foreign key(organization_id,import_id,row_no) references public.catalog_import_rows(organization_id,import_id,row_no)
);
alter table public.catalog_imports enable row level security;
alter table public.catalog_import_rows enable row level security;
alter table private.catalog_import_payloads enable row level security;
revoke all on public.catalog_imports,public.catalog_import_rows,private.catalog_import_payloads from public,anon,authenticated;
grant select on public.catalog_imports,public.catalog_import_rows to authenticated;
create policy catalog_imports_read on public.catalog_imports for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create policy catalog_import_rows_read on public.catalog_import_rows for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create trigger catalog_imports_audit after insert or update on public.catalog_imports for each row execute function private.audit_change();

create function private.catalog_import_identity(kind text,p jsonb) returns text language plpgsql immutable set search_path='' as $$
declare allowed text[];key_value text;
begin
 if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>3000 then raise exception 'invalid import row' using errcode='22023';end if;
 allowed:=case kind
 when 'products' then array['sku','name','family','variety','grade']
 when 'parties' then array['display_name','person_type','document_type','document_number','phone','email','municipality','roles','license_category','license_expires_on']
 when 'vehicles' then array['plate','vehicle_type','brand','model_year','capacity_kg']
 when 'presentations' then array['sku','name','unit','nominal_kg'] end;
 if allowed is null or (p-allowed)<>'{}'::jsonb or exists(select 1 from jsonb_each(p) e where jsonb_typeof(e.value)<>'string') then raise exception 'invalid import row' using errcode='22023';end if;
 case kind
 when 'products' then key_value:=upper(private.catalog_text(p->>'sku',60,true));
 when 'parties' then key_value:=jsonb_build_array(upper(private.catalog_text(p->>'document_type',20,true)),private.catalog_text(p->>'document_number',40,true))::text;
 when 'vehicles' then key_value:=upper(private.catalog_text(p->>'plate',12,true));
 when 'presentations' then key_value:=jsonb_build_array(upper(private.catalog_text(p->>'sku',60,true)),lower(private.catalog_text(p->>'name',120,true)))::text;
 end case;
 return key_value;
end $$;
revoke all on function private.catalog_import_identity(text,jsonb) from public,anon,authenticated;

create function private.catalog_import_apply_row(org uuid,kind text,p jsonb) returns uuid language plpgsql security invoker set search_path='' as $$
declare k text;rid uuid;product_key uuid;payload jsonb;res jsonb;
begin
 k:=private.catalog_import_identity(kind,p);
 if kind='products' then
  if exists(select 1 from public.products where organization_id=org and upper(trim(sku))=k) then raise exception 'duplicate import identity' using errcode='23505';end if;
  insert into public.products(organization_id,sku,name,family,variety,grade)
  values(org,k,private.catalog_text(p->>'name',180,true),private.catalog_text(p->>'family',100,true),private.catalog_text(p->>'variety',100),private.catalog_text(p->>'grade',100)) returning id into rid;
 elsif kind='parties' then
  if exists(select 1 from public.parties where organization_id=org and upper(trim(document_type))=upper(trim(p->>'document_type')) and trim(document_number)=trim(p->>'document_number')) then raise exception 'duplicate import identity' using errcode='23505';end if;
  payload:=(p-'roles')||jsonb_build_object('roles',to_jsonb(regexp_split_to_array(lower(trim(coalesce(p->>'roles',''))),'[[:space:]]*\|[[:space:]]*')));
  res:=private.catalog_command(org,gen_random_uuid(),'party.create',payload);rid:=(res->>'id')::uuid;
 elsif kind='vehicles' then
  res:=private.catalog_command(org,gen_random_uuid(),'vehicle.create',p);rid:=(res->>'id')::uuid;
 elsif kind='presentations' then
  select id into strict product_key from public.products where organization_id=org and upper(trim(sku))=upper(trim(p->>'sku')) and active;
  if exists(select 1 from public.presentations where organization_id=org and product_id=product_key and lower(trim(name))=lower(trim(p->>'name'))) then raise exception 'duplicate import identity' using errcode='23505';end if;
  res:=private.catalog_command(org,gen_random_uuid(),'presentation.create',(p-'sku')||jsonb_build_object('product_id',product_key));rid:=(res->>'id')::uuid;
 end if;
 if rid is null then raise exception 'import row unavailable' using errcode='22023';end if;
 return rid;
end $$;
revoke all on function private.catalog_import_apply_row(uuid,text,jsonb) from public,anon,authenticated;

create function private.catalog_import_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.catalog_imports%rowtype;
 row_value jsonb;row_entry record;idx int:=0;bad int:=0;kind text;filename text;identity_value text;seen text[]:='{}';code_value text;rid uuid;answer jsonb;digest jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('import.stage','import.commit','import.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>200000 then raise exception 'invalid import request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 digest:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>digest then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='import.stage' then
  if (p-array['kind','source_name','rows'])<>'{}'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' then raise exception 'invalid import request' using errcode='22023';end if;
  kind:=p->>'kind';filename:=private.catalog_text(p->>'source_name',180,true);
  if coalesce(kind,'') not in ('products','parties','vehicles','presentations') or jsonb_array_length(p->'rows') not between 1 and 200 then raise exception 'invalid import request' using errcode='22023';end if;
  if (select count(*) from public.catalog_imports where organization_id=org and status in ('validated','invalid'))>=10 then raise exception 'pending import limit' using errcode='22023';end if;
  insert into public.catalog_imports(organization_id,catalog_kind,source_name,content_sha256,row_count,status,created_by)
  values(org,kind,filename,encode(sha256(convert_to((p->'rows')::text,'UTF8')),'hex'),jsonb_array_length(p->'rows'),'validated',actor) returning * into b;
  for row_value in select value from jsonb_array_elements(p->'rows') loop
   idx:=idx+1;code_value:=null;
   begin
    identity_value:=private.catalog_import_identity(kind,row_value);
    if identity_value=any(seen) then code_value:='duplicate_in_file';
    else
     seen:=array_append(seen,identity_value);
     begin
      perform private.catalog_import_apply_row(org,kind,row_value);
      raise exception 'rollback validation' using errcode='Z0001';
     exception when sqlstate 'Z0001' then null;
      when unique_violation then code_value:='duplicate_existing';
      when no_data_found or too_many_rows then code_value:='reference_unavailable';
      when check_violation or not_null_violation or foreign_key_violation or invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then code_value:='invalid_fields';
     end;
    end if;
   exception when invalid_parameter_value or invalid_text_representation then code_value:='invalid_fields';end;
   if code_value is not null then bad:=bad+1;end if;
   insert into public.catalog_import_rows(organization_id,import_id,row_no,status,error_code) values(org,b.id,idx,case when code_value is null then 'valid' else 'invalid' end,code_value);
   if code_value is null then insert into private.catalog_import_payloads(organization_id,import_id,row_no,payload) values(org,b.id,idx,row_value);end if;
  end loop;
  if bad>0 then
   update public.catalog_imports set invalid_count=bad,status='invalid' where id=b.id returning * into b;
   delete from private.catalog_import_payloads where organization_id=org and import_id=b.id;
  end if;
 else
  if (p-array['id','revision'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid import request' using errcode='22023';end if;
  select * into strict b from public.catalog_imports where organization_id=org and id=(p->>'id')::uuid for update;
  if b.revision<>(p->>'revision')::int or b.status not in ('validated','invalid') then raise exception 'import revision changed' using errcode='22023';end if;
  if act='import.commit' then
   if b.status<>'validated' or b.invalid_count<>0 then raise exception 'import contains invalid rows' using errcode='22023';end if;
   if (select count(*) from private.catalog_import_payloads where organization_id=org and import_id=b.id)<>b.row_count then raise exception 'import payload unavailable' using errcode='22023';end if;
   for row_entry in select row_no,payload from private.catalog_import_payloads where organization_id=org and import_id=b.id order by row_no loop
    begin
     rid:=private.catalog_import_apply_row(org,b.catalog_kind,row_entry.payload);
    exception when unique_violation or no_data_found or too_many_rows or check_violation or not_null_violation or foreign_key_violation or invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
     raise exception 'import source changed; revalidate file' using errcode='22023';
    end;
    update public.catalog_import_rows set status='committed',result_id=rid where organization_id=org and import_id=b.id and row_no=row_entry.row_no;
   end loop;
  end if;
  update public.catalog_imports set status=case when act='import.commit' then 'committed' else 'cancelled' end,revision=revision+1,finalized_by=actor,finalized_at=clock_timestamp() where id=b.id returning * into b;
  delete from private.catalog_import_payloads where organization_id=org and import_id=b.id;
 end if;
 answer:=jsonb_build_object('id',b.id,'status',b.status,'revision',b.revision,'invalid_count',b.invalid_count);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,digest,answer);
 return answer;
end $$;
revoke all on function private.catalog_import_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.catalog_import_command(uuid,uuid,text,jsonb) to authenticated;
create function public.catalog_import_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.catalog_import_command(org,req,act,p)$$;
revoke all on function public.catalog_import_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.catalog_import_command(uuid,uuid,text,jsonb) to authenticated;

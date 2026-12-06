create table public.bank_import_batches(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,account_id uuid not null,
 source_label text not null check(length(source_label) between 1 and 180),
 row_count integer not null check(row_count between 1 and 100),total_in numeric(24,2) not null check(total_in>=0),total_out numeric(24,2) not null check(total_out>=0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id)
);
create index bank_import_account_idx on public.bank_import_batches(organization_id,account_id);
create index bank_import_actor_idx on public.bank_import_batches(created_by);
create table public.bank_import_rows(
 organization_id uuid not null,batch_id uuid not null,row_no integer not null check(row_no between 1 and 100),statement_id uuid not null,
 primary key(organization_id,batch_id,row_no),unique(organization_id,statement_id),
 foreign key(organization_id,batch_id) references public.bank_import_batches(organization_id,id),
 foreign key(organization_id,statement_id) references public.bank_statement_lines(organization_id,id)
);
alter table public.bank_import_batches enable row level security;
alter table public.bank_import_rows enable row level security;
revoke all on public.bank_import_batches,public.bank_import_rows from public,anon,authenticated;
grant select on public.bank_import_batches,public.bank_import_rows to authenticated;
create policy bank_import_batches_read on public.bank_import_batches for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy bank_import_rows_read on public.bank_import_rows for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger bank_import_audit after insert on public.bank_import_batches for each row execute function private.audit_change();
create function private.bank_import_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;aid uuid;bid uuid;sid uuid;row_value jsonb;pos int:=0;today date;day_value date;ref_value text;desc_value text;amount_value numeric;total_in numeric:=0;total_out numeric:=0;rows_value jsonb:='[]';refs text[]:='{}';label_value text;digest_value jsonb;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is distinct from 'bank.import' or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>60000 or (p-array['account_id','source_label','rows'])<>'{}'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'invalid bank import' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 digest_value:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>digest_value then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 aid:=(p->>'account_id')::uuid;label_value:=private.catalog_text(p->>'source_label',180,true);
 if not exists(select 1 from public.cash_accounts where organization_id=org and id=aid and account_kind='bank') then raise exception 'invalid reconciliation account' using errcode='22023';end if;
 for row_value in select value from jsonb_array_elements(p->'rows') loop
  if jsonb_typeof(row_value) is distinct from 'object' or (row_value-array['external_id','business_date','signed_amount','description'])<>'{}'::jsonb or coalesce(row_value->>'business_date','')!~'^\d{4}-\d{2}-\d{2}$' or coalesce(row_value->>'signed_amount','')!~'^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid bank import row' using errcode='22023';end if;
  ref_value:=upper(private.catalog_text(row_value->>'external_id',150,true));desc_value:=private.catalog_text(row_value->>'description',500,true);day_value:=(row_value->>'business_date')::date;amount_value:=(row_value->>'signed_amount')::numeric;
  if amount_value=0 or day_value>today or day_value<date '1900-01-01' then raise exception 'invalid bank import date or amount' using errcode='22023';end if;
  if ref_value=any(refs) or exists(select 1 from public.bank_statement_lines where organization_id=org and account_id=aid and external_id=ref_value) then raise exception 'duplicate bank import reference' using errcode='22023';end if;
  refs:=array_append(refs,ref_value);
  total_in:=total_in+greatest(amount_value,0);total_out:=total_out+greatest(-amount_value,0);
  rows_value:=rows_value||jsonb_build_array(jsonb_build_object('external_id',ref_value,'description',desc_value,'business_date',day_value,'signed_amount',amount_value));
 end loop;
 insert into public.bank_import_batches(organization_id,account_id,source_label,row_count,total_in,total_out,created_by) values(org,aid,label_value,jsonb_array_length(rows_value),total_in,total_out,actor) returning id into bid;
 for row_value in select value from jsonb_array_elements(rows_value) loop
  pos:=pos+1;
  insert into public.bank_statement_lines(organization_id,account_id,external_id,business_date,signed_amount,description,created_by) values(org,aid,row_value->>'external_id',(row_value->>'business_date')::date,(row_value->>'signed_amount')::numeric,row_value->>'description',actor) returning id into sid;
  insert into public.bank_import_rows(organization_id,batch_id,row_no,statement_id) values(org,bid,pos,sid);
 end loop;
 answer:=jsonb_build_object('id',bid,'count',pos);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,digest_value,answer);return answer;
end $$;
revoke all on function private.bank_import_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.bank_import_command(uuid,uuid,text,jsonb) to authenticated;
create function public.bank_import_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.bank_import_command(org,req,act,p)$$;
revoke all on function public.bank_import_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.bank_import_command(uuid,uuid,text,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION private.command_receipt(org uuid, req uuid, act text DEFAULT NULL::text, p jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();r private.command_requests%rowtype;result_id text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or ((act is null)<>(p is null)) or (act is not null and (length(act)>120 or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1000000)) then raise exception 'invalid command receipt request' using errcode='22023';end if;
 select * into r from private.command_requests c where c.organization_id=org and c.request_id=req and c.actor_id=actor;
 if not found or r.result is null then return jsonb_build_object('status','not_confirmed');end if;
 if act is not null and (r.action is distinct from act or r.payload is distinct from case when r.action in ('destination.create','destination.edit','destination.archive','route.create','route.from_dispatch','route.edit','route.archive','dispatch.quick','field.dispatch','bank.import','opening.stage','opening.review','opening.cancel','opening.apply_cash','import.stage','import.commit','import.cancel','party.create','party.add_role','driver.configure','vehicle.create','presentation.create') then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action like 'identity.%' then jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) when r.action='ocr.complete' then jsonb_build_object('id',p->'id','digest',encode(sha256(convert_to(p::text,'UTF8')),'hex')) else p end) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $function$;

create table public.factus_sandbox_invoices(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,provider_id uuid not null,provider_revision integer not null,
 request_id uuid not null,reference_code text not null,numbering_range_id bigint not null check(numbering_range_id>0 and numbering_range_id<=9007199254740991),
 fixture_version integer not null default 1 check(fixture_version=1),
 status text not null check(status in ('sending','uncertain','pending','validated')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),remote_number text check(remote_number~'^[A-Za-z0-9-]{1,64}$'),cufe text check(cufe~'^[0-9a-f]{96}$'),
 unique(organization_id,id),unique(organization_id,request_id),unique(organization_id,reference_code),
 foreign key(organization_id,provider_id) references public.fiscal_provider_profiles(organization_id,id),
 check(reference_code='AGRO-SBX-'||request_id::text),check(status<>'validated' or (remote_number is not null and cufe is not null))
);
create index factus_invoice_provider_idx on public.factus_sandbox_invoices(organization_id,provider_id,created_at desc);
create index factus_invoice_actor_idx on public.factus_sandbox_invoices(created_by);
create table public.factus_sandbox_invoice_attempts(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,invoice_id uuid not null,kind text not null check(kind in ('submit','lookup')),
 actor_id uuid not null references auth.users(id),started_at timestamptz not null default clock_timestamp(),finished_at timestamptz,
 outcome text check(outcome in ('not_sent','uncertain','pending','validated','not_found','contract_mismatch','authentication_failed','rate_limited','remote_unavailable')),
 http_status integer check(http_status between 100 and 599),response_sha256 text check(response_sha256~'^[0-9a-f]{64}$'),
 foreign key(organization_id,invoice_id) references public.factus_sandbox_invoices(organization_id,id),
 check((finished_at is null)=(outcome is null))
);
create unique index factus_single_submission on public.factus_sandbox_invoice_attempts(organization_id,invoice_id) where kind='submit';
create unique index factus_one_active_attempt on public.factus_sandbox_invoice_attempts(organization_id,invoice_id) where finished_at is null;
create index factus_invoice_attempt_actor on public.factus_sandbox_invoice_attempts(actor_id);
alter table public.factus_sandbox_invoices enable row level security;
alter table public.factus_sandbox_invoice_attempts enable row level security;
revoke all on public.factus_sandbox_invoices,public.factus_sandbox_invoice_attempts from public,anon,authenticated;
grant select on public.factus_sandbox_invoices,public.factus_sandbox_invoice_attempts to authenticated;
create policy factus_invoice_read on public.factus_sandbox_invoices for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy factus_invoice_attempt_read on public.factus_sandbox_invoice_attempts for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger factus_invoice_audit after insert or update on public.factus_sandbox_invoices for each row execute function private.audit_change();
create function private.factus_invoice_claim(org uuid,provider uuid,expected_revision int,req uuid,range_id bigint,invoice_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();j public.factus_sandbox_invoices%rowtype;attempt uuid;operation text;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.fiscal_provider_profiles p where p.organization_id=org and p.id=provider and p.revision=expected_revision and p.status='reviewed' and p.environment='sandbox' and p.adapter_key='factus-sandbox-v2' and 'sale_invoice'=any(p.capabilities)) then raise exception 'factus sandbox profile unavailable' using errcode='22023';end if;
 if exists(select 1 from public.factus_sandbox_invoice_attempts where organization_id=org and started_at>clock_timestamp()-interval '30 seconds') then raise exception 'factus invoice cooldown' using errcode='22023';end if;
 if invoice_key is null then
  if req is null or range_id is null or range_id<1 or range_id>9007199254740991 then raise exception 'invalid synthetic invoice' using errcode='22023';end if;
  if exists(select 1 from public.factus_sandbox_invoices where organization_id=org and request_id=req) then raise exception 'synthetic invoice already claimed; consult reference' using errcode='23505';end if;
  if not exists(select 1 from public.factus_sandbox_checks c where c.organization_id=org and c.provider_id=provider and c.provider_revision=expected_revision and c.state='reachable' and c.eligible_count>0 and c.finished_at>clock_timestamp()-interval '15 minutes') then raise exception 'fresh sandbox range check required' using errcode='22023';end if;
  if exists(select 1 from public.factus_sandbox_invoices where organization_id=org and provider_id=provider and status in ('sending','uncertain','pending')) then raise exception 'unresolved synthetic invoice exists' using errcode='22023';end if;
  insert into public.factus_sandbox_invoices(organization_id,provider_id,provider_revision,request_id,reference_code,numbering_range_id,status,created_by) values(org,provider,expected_revision,req,'AGRO-SBX-'||req::text,range_id,'sending',actor) returning * into j;operation:='submit';
 else
  if req is not null or range_id is not null then raise exception 'invalid lookup request' using errcode='22023';end if;
  select * into strict j from public.factus_sandbox_invoices where organization_id=org and id=invoice_key and provider_id=provider and provider_revision=expected_revision;
  if j.status='validated' then raise exception 'synthetic invoice already validated' using errcode='22023';end if;
  update public.factus_sandbox_invoice_attempts set finished_at=clock_timestamp(),outcome='uncertain' where organization_id=org and invoice_id=j.id and finished_at is null and started_at<clock_timestamp()-interval '2 minutes';
  if exists(select 1 from public.factus_sandbox_invoice_attempts where organization_id=org and invoice_id=j.id and finished_at is null) then raise exception 'factus invoice attempt running' using errcode='22023';end if;
  update public.factus_sandbox_invoices set status=case when status='sending' then 'uncertain' else status end,updated_at=clock_timestamp() where id=j.id;operation:='lookup';
 end if;
 insert into public.factus_sandbox_invoice_attempts(organization_id,invoice_id,kind,actor_id) values(org,j.id,operation,actor) returning id into attempt;
 return jsonb_build_object('id',j.id,'attempt_id',attempt,'reference_code',j.reference_code,'range_id',j.numbering_range_id,'kind',operation);
end $$;
revoke all on function private.factus_invoice_claim(uuid,uuid,int,uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function private.factus_invoice_claim(uuid,uuid,int,uuid,bigint,uuid) to authenticated;
create function public.factus_invoice_claim(org uuid,provider uuid,expected_revision int,req uuid,range_id bigint,invoice_key uuid) returns jsonb language sql security invoker set search_path='' as $$select private.factus_invoice_claim(org,provider,expected_revision,req,range_id,invoice_key)$$;
revoke all on function public.factus_invoice_claim(uuid,uuid,int,uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.factus_invoice_claim(uuid,uuid,int,uuid,bigint,uuid) to authenticated;
create function public.factus_invoice_finish(org uuid,attempt_key uuid,actor uuid,result_state text,status_code int,number_value text,cufe_value text,digest_value text) returns void language plpgsql security invoker set search_path='' as $$
declare a public.factus_sandbox_invoice_attempts%rowtype;
begin
 if current_user<>'service_role' then raise exception 'server verification required' using errcode='42501';end if;
 if result_state is null or result_state not in ('not_sent','uncertain','pending','validated','not_found','contract_mismatch','authentication_failed','rate_limited','remote_unavailable') then raise exception 'invalid sandbox outcome' using errcode='22023';end if;
 select * into strict a from public.factus_sandbox_invoice_attempts where organization_id=org and id=attempt_key and actor_id=actor and finished_at is null and started_at>clock_timestamp()-interval '2 minutes' for update;
 if result_state='validated' and (number_value is null or cufe_value is null or digest_value is null or status_code not in (200,201)) then raise exception 'incomplete validation result' using errcode='22023';end if;
 if result_state='pending' and (number_value is null or digest_value is null or status_code not in (200,201)) then raise exception 'incomplete pending result' using errcode='22023';end if;
 if result_state='not_found' and a.kind<>'lookup' then raise exception 'invalid lookup outcome' using errcode='22023';end if;
 update public.factus_sandbox_invoice_attempts set finished_at=clock_timestamp(),outcome=result_state,http_status=status_code,response_sha256=digest_value where id=a.id;
 update public.factus_sandbox_invoices set status=case when result_state='validated' then 'validated' when result_state='pending' then 'pending' else 'uncertain' end,remote_number=coalesce(number_value,remote_number),cufe=case when result_state='validated' then cufe_value else null end,updated_at=clock_timestamp() where organization_id=org and id=a.invoice_id and status<>'validated';
 if not found then raise exception 'invoice outcome already final' using errcode='22023';end if;
end $$;
grant select,update on public.factus_sandbox_invoices,public.factus_sandbox_invoice_attempts to service_role;
revoke all on function public.factus_invoice_finish(uuid,uuid,uuid,text,int,text,text,text) from public,anon,authenticated;
grant execute on function public.factus_invoice_finish(uuid,uuid,uuid,text,int,text,text,text) to service_role;

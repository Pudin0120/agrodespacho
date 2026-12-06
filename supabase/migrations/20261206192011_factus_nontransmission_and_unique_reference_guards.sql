alter table public.factus_sandbox_invoices drop constraint factus_sandbox_invoices_status_check;
alter table public.factus_sandbox_invoices add constraint factus_sandbox_invoices_status_check check(status in ('sending','uncertain','pending','validated','not_sent'));
create unique index factus_sandbox_global_reference on public.factus_sandbox_invoices(reference_code);
CREATE OR REPLACE FUNCTION public.factus_invoice_finish(org uuid, attempt_key uuid, actor uuid, result_state text, status_code integer, number_value text, cufe_value text, digest_value text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.factus_sandbox_invoice_attempts%rowtype;
begin
 if current_user<>'service_role' then raise exception 'server verification required' using errcode='42501';end if;
 if result_state is null or result_state not in ('not_sent','uncertain','pending','validated','not_found','contract_mismatch','authentication_failed','rate_limited','remote_unavailable') then raise exception 'invalid sandbox outcome' using errcode='22023';end if;
 select * into strict a from public.factus_sandbox_invoice_attempts where organization_id=org and id=attempt_key and actor_id=actor and finished_at is null and started_at>clock_timestamp()-interval '2 minutes' for update;
 if result_state='validated' and (number_value is null or cufe_value is null or digest_value is null or (status_code is null or status_code not in (200,201))) then raise exception 'incomplete validation result' using errcode='22023';end if;
 if result_state='pending' and (number_value is null or digest_value is null or (status_code is null or status_code not in (200,201))) then raise exception 'incomplete pending result' using errcode='22023';end if;
 if result_state='not_found' and a.kind<>'lookup' then raise exception 'invalid lookup outcome' using errcode='22023';end if;
 update public.factus_sandbox_invoice_attempts set finished_at=clock_timestamp(),outcome=result_state,http_status=status_code,response_sha256=digest_value where id=a.id;
 update public.factus_sandbox_invoices set status=case when result_state='validated' then 'validated' when result_state='pending' then 'pending' when result_state='not_sent' and a.kind='submit' then 'not_sent' else 'uncertain' end,remote_number=coalesce(number_value,remote_number),cufe=case when result_state='validated' then cufe_value else null end,updated_at=clock_timestamp() where organization_id=org and id=a.invoice_id and status<>'validated';
 if not found then raise exception 'invoice outcome already final' using errcode='22023';end if;
end $function$;
CREATE OR REPLACE FUNCTION private.factus_invoice_claim(org uuid, provider uuid, expected_revision integer, req uuid, range_id bigint, invoice_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if j.status in ('validated','not_sent') then raise exception 'synthetic invoice already validated' using errcode='22023';end if;
  update public.factus_sandbox_invoice_attempts set finished_at=clock_timestamp(),outcome='uncertain' where organization_id=org and invoice_id=j.id and finished_at is null and started_at<clock_timestamp()-interval '2 minutes';
  if exists(select 1 from public.factus_sandbox_invoice_attempts where organization_id=org and invoice_id=j.id and finished_at is null) then raise exception 'factus invoice attempt running' using errcode='22023';end if;
  update public.factus_sandbox_invoices set status=case when status='sending' then 'uncertain' else status end,updated_at=clock_timestamp() where id=j.id;operation:='lookup';
 end if;
 insert into public.factus_sandbox_invoice_attempts(organization_id,invoice_id,kind,actor_id) values(org,j.id,operation,actor) returning id into attempt;
 return jsonb_build_object('id',j.id,'attempt_id',attempt,'reference_code',j.reference_code,'range_id',j.numbering_range_id,'kind',operation);
end $function$;

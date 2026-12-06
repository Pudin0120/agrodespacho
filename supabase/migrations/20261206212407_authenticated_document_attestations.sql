create table public.document_attestations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,evidence_id uuid not null,
 signer_id uuid not null references auth.users(id),purpose text not null check(purpose in ('acknowledge_receipt','confirm_delivery','confirm_document_review')),
 statement text not null check(length(statement) between 20 and 500),
 evidence_sha256 text not null check(evidence_sha256~'^[0-9a-f]{64}$'),evidence_snapshot jsonb not null check(jsonb_typeof(evidence_snapshot)='object'),
 ocr_review_id uuid,ocr_snapshot jsonb,
 requested_by uuid not null references auth.users(id),requested_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,
 status text not null default 'pending' check(status in ('pending','signed','declined','cancelled','expired')),
 decided_at timestamptz,decided_by uuid references auth.users(id),decision_note text,
 signed_payload jsonb,signed_sha256 text check(signed_sha256~'^[0-9a-f]{64}$'),
 unique(organization_id,id),foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 check(signer_id<>requested_by),check(expires_at>requested_at),
 check((ocr_review_id is null)=(ocr_snapshot is null)),
 check((status='pending')=(decided_at is null and decided_by is null and decision_note is null)),
 check((status='signed')=(signed_payload is not null and signed_sha256 is not null)),
 check(status not in ('signed','declined') or decided_by=signer_id)
);
create unique index document_attestation_active on public.document_attestations(organization_id,evidence_id,signer_id,purpose) where status in ('pending','signed');
create index document_attestation_signer on public.document_attestations(signer_id);
create index document_attestation_requester on public.document_attestations(requested_by);
create index document_attestation_decider on public.document_attestations(decided_by);
alter table public.document_attestations enable row level security;
revoke all on public.document_attestations from public,anon,authenticated;
grant select on public.document_attestations to authenticated;
create policy document_attestation_read on public.document_attestations for select to authenticated using(
 (signer_id=auth.uid() or requested_by=auth.uid() or private.has_role(organization_id,array['owner','admin']))
 and exists(select 1 from public.evidence_files e where e.organization_id=document_attestations.organization_id and e.id=document_attestations.evidence_id and private.evidence_access(e.organization_id,e.category))
);
create trigger document_attestation_audit after insert or update on public.document_attestations for each row execute function private.audit_change();
create function private.document_attestation_snapshot(e public.evidence_files) returns jsonb language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('id',e.id,'category',e.category,'original_name',e.original_name,'mime_type',e.mime_type,'byte_size',e.byte_size,'sha256',e.declared_sha256,'captured_on',e.captured_on,'dispatch_id',e.dispatch_id,'business_document_id',e.business_document_id,'treasury_event_id',e.treasury_event_id,'transport_contract_id',e.transport_contract_id,'lot_id',e.lot_id)
$$;
revoke all on function private.document_attestation_snapshot(public.evidence_files) from public,anon,authenticated;
create function private.document_attestation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;e public.evidence_files%rowtype;a public.document_attestations%rowtype;r record;rid uuid;signer uuid;k text;statement_value text;answer jsonb;note_value text;stamp timestamptz;payload jsonb;session_key text;days int;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('attestation.request','attestation.sign','attestation.decline','attestation.cancel','attestation.expire') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid attestation command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='attestation.request' then
  if (p-array['evidence_id','signer_id','purpose','days','ocr_review_id'])<>'{}'::jsonb or coalesce(p->>'days','')!~'^[1-7]$' then raise exception 'invalid attestation request' using errcode='22023';end if;
  if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'evidence_id')::uuid and status='approved' and verified_at is not null and category in ('dispatch_photo','delivery_proof','invoice_original','payment_proof','unloading_proof','lot_receipt');
  signer:=(p->>'signer_id')::uuid;k:=p->>'purpose';days:=(p->>'days')::int;
  if signer=actor or not exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=signer and m.active and (m.role in ('owner','admin') or (m.role='logistics' and e.category in ('dispatch_photo','delivery_proof','unloading_proof','lot_receipt')) or (m.role='accountant' and e.category in ('invoice_original','payment_proof')))) then raise exception 'eligible independent signer required' using errcode='42501';end if;
  statement_value:=case k when 'acknowledge_receipt' then 'Reconozco haber recibido y revisado este archivo exacto.' when 'confirm_delivery' then 'Confirmo que revisé el soporte de entrega y que corresponde a la operación indicada.' when 'confirm_document_review' then 'Confirmo mi revisión del contenido del documento exacto identificado por su huella.' end;
  if statement_value is null or (k='confirm_delivery' and e.category<>'delivery_proof') then raise exception 'attestation purpose not applicable' using errcode='22023';end if;
  if nullif(p->>'ocr_review_id','') is not null then
   select v.id,v.corrected_fields,v.reviewed_at,v.reviewed_by,j.id job_id into strict r from public.ocr_reviews v join public.ocr_jobs j on j.organization_id=v.organization_id and j.id=v.job_id join public.ocr_results x on x.organization_id=j.organization_id and x.job_id=j.id where v.organization_id=org and v.id=(p->>'ocr_review_id')::uuid and v.decision='approved' and j.status='approved' and j.evidence_id=e.id and x.evidence_sha256=e.declared_sha256;
   payload:=to_jsonb(r);
  end if;
  update public.document_attestations set status='expired',decided_at=clock_timestamp(),decided_by=actor,decision_note='Solicitud vencida' where organization_id=org and evidence_id=e.id and signer_id=signer and purpose=k and status='pending' and expires_at<=clock_timestamp();
  insert into public.document_attestations(organization_id,evidence_id,signer_id,purpose,statement,evidence_sha256,evidence_snapshot,ocr_review_id,ocr_snapshot,requested_by,expires_at)
  values(org,e.id,signer,k,statement_value,e.declared_sha256,private.document_attestation_snapshot(e),nullif(p->>'ocr_review_id','')::uuid,payload,actor,clock_timestamp()+make_interval(days=>days)) returning id into rid;
 else
  if (p-array['id','confirmation','evidence_sha256','note'])<>'{}'::jsonb then raise exception 'invalid attestation decision' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict a from public.document_attestations where organization_id=org and id=rid and status='pending';
  select * into strict e from public.evidence_files where organization_id=org and id=a.evidence_id;
  if not private.evidence_access(org,e.category) then raise exception 'not authorized' using errcode='42501';end if;
  stamp:=clock_timestamp();
  if act in ('attestation.sign','attestation.decline') then
   if actor<>a.signer_id or stamp>=a.expires_at then raise exception 'attestation signer or expiry invalid' using errcode='42501';end if;
   if act='attestation.sign' then
    session_key:=auth.jwt()->>'session_id';
    if auth.jwt()->>'aal' is distinct from 'aal2' or coalesce(session_key,'')!~'^[0-9a-f-]{36}$' then raise exception 'MFA session required for attestation' using errcode='42501';end if;
    if p->>'confirmation' is distinct from 'ACEPTO EL DOCUMENTO' or p->>'evidence_sha256' is distinct from a.evidence_sha256 then raise exception 'explicit document acceptance required' using errcode='22023';end if;
    if e.status<>'approved' or e.verified_at is null or private.document_attestation_snapshot(e) is distinct from a.evidence_snapshot then raise exception 'attestation evidence changed' using errcode='22023';end if;
    if a.ocr_review_id is not null and not exists(select 1 from public.ocr_reviews v join public.ocr_jobs j on j.organization_id=v.organization_id and j.id=v.job_id where v.organization_id=org and v.id=a.ocr_review_id and v.decision='approved' and j.status='approved' and j.evidence_id=e.id and v.corrected_fields=a.ocr_snapshot->'corrected_fields') then raise exception 'attestation OCR review changed' using errcode='22023';end if;
    payload:=jsonb_build_object('schema_version',1,'method','authenticated_mfa_attestation','organization_id',org,'attestation_id',a.id,'signer_id',actor,'requested_by',a.requested_by,'purpose',a.purpose,'statement',a.statement,'evidence',a.evidence_snapshot,'ocr_review',a.ocr_snapshot,'signed_at',stamp,'session_sha256',encode(sha256(convert_to(session_key,'UTF8')),'hex'),'confirmation','ACEPTO EL DOCUMENTO');
    update public.document_attestations set status='signed',decided_at=stamp,decided_by=actor,decision_note='Aceptación explícita con MFA',signed_payload=payload,signed_sha256=encode(sha256(convert_to(payload::text,'UTF8')),'hex') where id=rid;
   else
    update public.document_attestations set status='declined',decided_at=stamp,decided_by=actor,decision_note=private.catalog_text(p->>'note',500,true) where id=rid;
   end if;
  elsif act='attestation.cancel' then
   if actor<>a.requested_by and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
   update public.document_attestations set status='cancelled',decided_at=stamp,decided_by=actor,decision_note=private.catalog_text(p->>'note',500,true) where id=rid;
  else
   if stamp<a.expires_at or (actor<>a.signer_id and actor<>a.requested_by and not private.has_role(org,array['owner','admin'])) then raise exception 'attestation not expired or not authorized' using errcode='42501';end if;
   update public.document_attestations set status='expired',decided_at=stamp,decided_by=actor,decision_note='Solicitud vencida' where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.document_attestation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.document_attestation_command(uuid,uuid,text,jsonb) to authenticated;
create function public.document_attestation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.document_attestation_command(org,req,act,p)$$;
revoke all on function public.document_attestation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.document_attestation_command(uuid,uuid,text,jsonb) to authenticated;
create view public.document_attestation_status with(security_invoker=true) as
select a.*,case when a.status='pending' and a.expires_at<=clock_timestamp() then 'expired_pending' else a.status end effective_status,
 case when a.status='signed' then a.signed_sha256=encode(sha256(convert_to(a.signed_payload::text,'UTF8')),'hex') else null end envelope_integrity
from public.document_attestations a;
revoke all on public.document_attestation_status from public,anon,authenticated;
grant select on public.document_attestation_status to authenticated;

CREATE OR REPLACE FUNCTION private.document_attestation_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if signer=actor or not exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=signer and m.active and (m.role in ('owner','admin') or (m.role='logistics' and e.category in ('dispatch_photo','delivery_proof','lot_receipt')) or (m.role='accountant' and e.category in ('invoice_original','payment_proof','unloading_proof')))) then raise exception 'eligible independent signer required' using errcode='42501';end if;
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
    if not exists(select 1 from auth.sessions s where s.user_id=actor and s.id::text=session_key and s.aal::text='aal2' and (s.not_after is null or s.not_after>stamp)) then raise exception 'live MFA session required for attestation' using errcode='42501';end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION private.price_record(org uuid, req uuid, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; curr char(3); today date; day_value date; prod uuid; pres uuid; kind_value text; market_value text; source_value text; amount_value numeric; rid uuid; answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 or (p-array['product_id','presentation_id','market','price_date','price_type','amount','source'])<>'{}'::jsonb then raise exception 'invalid price observation' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into strict curr,today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'price.record' or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 prod:=(p->>'product_id')::uuid;pres:=(p->>'presentation_id')::uuid;day_value:=(p->>'price_date')::date;kind_value:=p->>'price_type';market_value:=trim(p->>'market');source_value:=trim(p->>'source');
 if day_value is null or day_value>today or kind_value is null or kind_value not in ('purchase','sale','reference') or length(coalesce(market_value,'')) not between 2 and 120 or length(coalesce(source_value,'')) not between 3 and 300 or (p->>'amount') is null or (p->>'amount')!~'^[0-9]{1,12}(\.[0-9]{1,4})?$' then raise exception 'invalid price observation' using errcode='22023';end if;
 amount_value:=(p->>'amount')::numeric;
 if amount_value<=0 then raise exception 'positive observation required';end if;
 if not exists(select 1 from public.presentations ps join public.products pr on pr.organization_id=ps.organization_id and pr.id=ps.product_id where ps.organization_id=org and ps.id=pres and ps.product_id=prod and ps.active and pr.active) then raise exception 'invalid active product presentation';end if;
 insert into public.daily_prices(organization_id,product_id,presentation_id,market,price_date,price_type,amount,currency_code,source,created_by)
 values(org,prod,pres,market_value,day_value,kind_value,amount_value,curr,source_value,actor) returning id into rid;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'price.record',p,answer);
 return answer;
end $function$
;

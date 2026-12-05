-- The client-declared digest is not trusted until a server has downloaded and hashed the object.
alter table public.evidence_files add column verified_at timestamptz;
alter table public.evidence_files add constraint evidence_verified_state check((status in ('submitted','approved','rejected'))=(verified_at is not null));
create function private.evidence_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; e public.evidence_files%rowtype; old_file public.evidence_files%rowtype; rid uuid; target uuid; cat text; day_value date; today date; note text; result jsonb; reserved_bytes bigint;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('evidence.reserve','evidence.abandon','evidence.approve','evidence.reject') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16384 then raise exception 'invalid evidence command' using errcode='22023';end if;
 select (now() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if act='evidence.reserve' then cat:=p->>'category';else
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'id')::uuid;
  cat:=e.category;
 end if;
 if not private.evidence_access(org,cat) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='evidence.reserve' then
  target:=(p->>'target_id')::uuid;day_value:=(p->>'captured_on')::date;
  if day_value is null or day_value>today then raise exception 'invalid capture date';end if;
  if target is null then raise exception 'evidence target required';end if;
  -- Expire unused reservations; preserve records and any objects for later privileged cleanup.
  update public.evidence_files set status='abandoned',review_note='Reserva vencida' where organization_id=org and status='reserved' and upload_until<=now();
  if (select count(*) from public.evidence_files where organization_id=org and created_by=actor and status='reserved')>=10 then raise exception 'too many pending uploads';end if;
  select coalesce(sum(case when f.status='reserved' or f.status='abandoned' then 5242880 else f.byte_size end),0) into reserved_bytes from public.evidence_files f where f.organization_id=org and (f.status<>'abandoned' or exists(select 1 from storage.objects o where o.bucket_id='agro-evidence' and o.name=f.object_path));
  if reserved_bytes+5242880>262144000 then raise exception 'evidence storage quota reached';end if;
  if p->>'previous_id' is not null then
   select * into strict old_file from public.evidence_files where organization_id=org and id=(p->>'previous_id')::uuid and category=cat and status='approved';
   if coalesce(old_file.dispatch_id,old_file.driver_id,old_file.vehicle_id,old_file.business_document_id,old_file.treasury_event_id,old_file.transport_contract_id,old_file.lot_id)<>target or exists(select 1 from public.evidence_files where organization_id=org and previous_id=old_file.id and status='approved') then raise exception 'invalid evidence replacement';end if;
  end if;
  insert into public.evidence_files(organization_id,category,dispatch_id,driver_id,vehicle_id,business_document_id,treasury_event_id,transport_contract_id,lot_id,previous_id,original_name,mime_type,byte_size,declared_sha256,captured_on,expires_on,purpose,created_by)
  values(org,cat,case when cat in ('dispatch_photo','delivery_proof') then target end,case when cat in ('driver_identity','driver_license') then target end,case when cat in ('vehicle_registration','vehicle_insurance','vehicle_inspection') then target end,case when cat='invoice_original' then target end,case when cat='payment_proof' then target end,case when cat='unloading_proof' then target end,case when cat='lot_receipt' then target end,old_file.id,trim(p->>'original_name'),p->>'mime_type',(p->>'byte_size')::integer,p->>'sha256',day_value,(p->>'expires_on')::date,trim(p->>'purpose'),actor) returning id into rid;
 elsif act='evidence.abandon' then
  if e.status<>'reserved' or (e.created_by<>actor and not private.has_role(org,array['owner','admin'])) then raise exception 'not authorized' using errcode='42501';end if;
  update public.evidence_files set status='abandoned',review_note='Reserva abandonada' where id=e.id;rid:=e.id;
 else
  if e.status<>'submitted' or e.verified_at is null then raise exception 'verified upload required';end if;
  if e.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='evidence.reject' and length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
  update public.evidence_files set status=case when act='evidence.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=note where id=e.id;rid:=e.id;
 end if;
 result:=jsonb_build_object('id',rid,'object_path',(select object_path from public.evidence_files where id=rid));
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);return result;
end $$;
revoke all on function private.evidence_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.evidence_command(uuid,uuid,text,jsonb) to authenticated;
create function public.evidence_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.evidence_command(org,req,act,p)$$;
revoke all on function public.evidence_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.evidence_command(uuid,uuid,text,jsonb) to authenticated;
-- Only a trusted server using a secret credential may certify byte-level integrity.
create function public.evidence_verify_upload(org uuid,file_id uuid,actor uuid,actual_sha256 text,actual_size integer,actual_mime text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare e public.evidence_files%rowtype; object_metadata jsonb; membership_role text;
begin
 perform 1 from public.organizations where id=org for update;
 select * into strict e from public.evidence_files where organization_id=org and id=file_id for update;
 select role into membership_role from public.memberships where organization_id=org and user_id=actor and active;
 if e.created_by<>actor or membership_role is null or (e.category in ('invoice_original','payment_proof','unloading_proof') and membership_role not in ('owner','admin','accountant')) or (e.category not in ('invoice_original','payment_proof','unloading_proof') and membership_role not in ('owner','admin','logistics')) then raise exception 'not authorized' using errcode='42501';end if;
 if actual_sha256 is distinct from e.declared_sha256 or actual_size is distinct from e.byte_size or actual_mime is distinct from e.mime_type then raise exception 'file integrity mismatch';end if;
 if e.status in ('submitted','approved','rejected') then return jsonb_build_object('id',e.id,'status',e.status);end if;
 if e.status<>'reserved' or e.upload_until<=now() then raise exception 'upload reservation expired';end if;
 select metadata into strict object_metadata from storage.objects where bucket_id='agro-evidence' and name=e.object_path;
 if (object_metadata->>'size')::bigint is distinct from e.byte_size::bigint or object_metadata->>'mimetype' is distinct from e.mime_type then raise exception 'storage metadata mismatch';end if;
 update public.evidence_files set status='submitted',submitted_at=now(),verified_at=now() where id=e.id;
 return jsonb_build_object('id',e.id,'status','submitted');
end $$;
revoke all on function public.evidence_verify_upload(uuid,uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.evidence_verify_upload(uuid,uuid,uuid,text,integer,text) to service_role;
-- Keep records and metadata immutable after review; only controlled transitions can modify status.
create function private.guard_evidence_history() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'evidence history cannot be deleted';end if;
 if (to_jsonb(new)-array['status','submitted_at','verified_at','reviewed_by','reviewed_at','review_note']) is distinct from (to_jsonb(old)-array['status','submitted_at','verified_at','reviewed_by','reviewed_at','review_note']) then raise exception 'evidence snapshot immutable';end if;
 if not ((old.status='reserved' and new.status in ('submitted','abandoned')) or (old.status='submitted' and new.status in ('approved','rejected'))) then raise exception 'invalid evidence state transition';end if;
 return new;
end $$;
revoke all on function private.guard_evidence_history() from public,anon,authenticated;
create trigger guard_evidence_history before update or delete on public.evidence_files for each row execute function private.guard_evidence_history();

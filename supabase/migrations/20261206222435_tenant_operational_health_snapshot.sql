create function public.operational_health(org uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare stamp timestamptz:=statement_timestamp();result jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select jsonb_build_object(
 'version',1,'observed_at',stamp,
 'ocr_expired_leases',(select count(*) from public.ocr_jobs where organization_id=org and status='running' and lease_until<=stamp),
 'ocr_waiting_over_hour',(select count(*) from public.ocr_jobs where organization_id=org and status='queued' and available_at<=stamp-interval '1 hour'),
 'ocr_failed',(select count(*) from public.ocr_jobs where organization_id=org and status='failed'),
 'communication_stale_attempts',(select count(*) from public.communication_attempts where organization_id=org and state='reserved' and reserved_at<=stamp-interval '5 minutes'),
 'communication_uncertain',(select count(*) from public.communication_outbox where organization_id=org and status='uncertain'),
 'evidence_expired_reservations',(select count(*) from public.evidence_files where organization_id=org and status='reserved' and upload_until<=stamp),
 'evidence_awaiting_review',(select count(*) from public.evidence_files where organization_id=org and status='submitted'),
 'attestation_expired_pending',(select count(*) from public.document_attestations where organization_id=org and status='pending' and expires_at<=stamp),
 'workflow_overdue',(select count(*) from public.workflow_tasks where organization_id=org and status in ('open','in_progress') and due_at<=stamp),
 'integrity_open_reviews',(select count(*) from public.integrity_reviews where organization_id=org and status='open'),
 'last_audit_event',(select max(occurred_at) from public.audit_events where organization_id=org)
 ) into result;
 return result;
end $$;
revoke all on function public.operational_health(uuid) from public,anon,authenticated;
grant execute on function public.operational_health(uuid) to authenticated;

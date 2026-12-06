create or replace function private.guard_evidence_history() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'evidence history cannot be deleted';end if;
 if (to_jsonb(new)-array['object_path','status','submitted_at','verified_at','reviewed_by','reviewed_at','review_note']) is distinct from (to_jsonb(old)-array['object_path','status','submitted_at','verified_at','reviewed_by','reviewed_at','review_note']) then raise exception 'evidence snapshot immutable';end if;
 if not ((old.status='reserved' and new.status in ('submitted','abandoned')) or (old.status='submitted' and new.status in ('approved','rejected'))) then raise exception 'invalid evidence state transition';end if;
 return new;
end $$;
grant select,update on public.evidence_files to service_role;
create view public.evidence_expiration_queue with(security_invoker=true) as
 select organization_id,id,category,driver_id,vehicle_id,captured_on,expires_on,validity from public.evidence_current where validity in ('expired','expiring');
revoke all on public.evidence_expiration_queue from public,anon,authenticated;
grant select on public.evidence_expiration_queue to authenticated;

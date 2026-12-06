grant usage on schema private to service_role;
create function private.guard_communication_pending_attempt() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status='uncertain' and new.status<>old.status and exists(select 1 from public.communication_attempts a where a.organization_id=old.organization_id and a.message_id=old.id and a.state='reserved') then
  raise exception 'communication attempt awaiting reconciliation' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function private.guard_communication_pending_attempt() from public,anon,authenticated;
create trigger guard_communication_pending_attempt before update of status on public.communication_outbox for each row execute function private.guard_communication_pending_attempt();
-- A lost process reservation can be reconciled as uncertain after a safety delay, never returned to ready.
create function public.communication_expire_whatsapp(org uuid,actor uuid,attempt_key uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.communication_attempts%rowtype;
begin
 if not exists(select 1 from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin')) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 select * into strict a from public.communication_attempts where organization_id=org and id=attempt_key for update;
 if a.state<>'reserved' or a.reserved_at>clock_timestamp()-interval '5 minutes' then raise exception 'communication reservation still active' using errcode='22023';end if;
 update public.communication_attempts set state='uncertain',reason='reservation_expired',completed_at=clock_timestamp() where id=a.id;
 insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) values(org,a.message_id,'uncertain','adapter','Reserva expirada: requiere reconciliación externa, no reenvío',actor);
 return jsonb_build_object('state','uncertain');
end $$;
revoke all on function public.communication_expire_whatsapp(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.communication_expire_whatsapp(uuid,uuid,uuid) to service_role;

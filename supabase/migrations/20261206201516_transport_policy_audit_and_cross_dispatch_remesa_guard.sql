create function private.audit_transport_policy() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_events(organization_id,actor_id,entity,operation,record_key) values(new.organization_id,auth.uid(),TG_TABLE_NAME,TG_OP,jsonb_build_object('organization_id',new.organization_id,'revision',new.revision,'require_review',new.require_review));
 return new;
end $$;
revoke all on function private.audit_transport_policy() from public,anon,authenticated;
create trigger transport_policy_audit after insert or update on public.transport_compliance_policies for each row execute function private.audit_transport_policy();
create index transport_policy_actor on public.transport_compliance_policies(changed_by);
create function private.guard_transport_remesa_reuse() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.mode='public_intermunicipal' and new.status in ('draft','approved') then
  -- All packet mutations are serialized by the organization lock in the command.
  if exists(select 1 from public.transport_compliance_packets j cross join lateral jsonb_array_elements(j.payload->'stops') a cross join lateral jsonb_array_elements(new.payload->'stops') b where j.organization_id=new.organization_id and j.id<>new.id and j.dispatch_id<>new.dispatch_id and j.mode='public_intermunicipal' and j.status in ('draft','approved') and j.carrier_nit=new.carrier_nit and upper(trim(a->>'document_reference'))=upper(trim(b->>'document_reference'))) then raise exception 'external remesa already assigned to another dispatch' using errcode='23505';end if;
  if (select count(distinct upper(trim(x->>'document_reference'))) from jsonb_array_elements(new.payload->'stops') x)<>jsonb_array_length(new.payload->'stops') then raise exception 'duplicate external remesa reference' using errcode='22023';end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_transport_remesa_reuse() from public,anon,authenticated;
create trigger guard_transport_remesa_reuse before insert or update of status on public.transport_compliance_packets for each row execute function private.guard_transport_remesa_reuse();

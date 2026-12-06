create function private.guard_vehicle_open_maintenance() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.active and not new.active and exists(select 1 from public.fleet_work_orders w where w.organization_id=old.organization_id and w.vehicle_id=old.id and w.status='open') then raise exception 'vehicle has open maintenance order' using errcode='22023';end if;
 return new;
end $$;
revoke all on function private.guard_vehicle_open_maintenance() from public,anon,authenticated;
create trigger guard_vehicle_open_maintenance before update of active on public.vehicles for each row execute function private.guard_vehicle_open_maintenance();

create function private.audit_fleet_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.audit_events(organization_id,actor_id,entity,operation,record_key)
 values(new.organization_id,auth.uid(),'fleet_profiles',TG_OP,jsonb_build_object('vehicle_id',new.vehicle_id,'revision',new.revision));
 return new;
end $$;
revoke all on function private.audit_fleet_profile() from public,anon,authenticated;
drop trigger fleet_profiles_audit on public.fleet_profiles;
create trigger fleet_profiles_audit after insert or update on public.fleet_profiles for each row execute function private.audit_fleet_profile();

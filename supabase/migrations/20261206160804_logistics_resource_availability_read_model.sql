create function public.logistics_availability(org uuid,day_value date) returns table(resource_kind text,resource_id uuid,label text,capacity_kg numeric,availability text) language plpgsql stable security invoker set search_path='' as $$
declare today date;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 select (statement_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org;
 if day_value is null or day_value<today or day_value>today+90 then raise exception 'invalid schedule date' using errcode='22023';end if;
 return query
 select 'driver'::text,d.party_id,a.display_name,null::numeric,
 case when not d.active or not a.active or (d.license_expires_on is not null and d.license_expires_on<day_value) then 'inactive'
 when exists(select 1 from public.logistics_resource_blocks b where b.organization_id=org and b.driver_id=d.party_id and b.active and day_value between b.start_date and b.end_date) then 'blocked'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.driver_id=d.party_id and t.status='reserved' and t.scheduled_date=day_value) then 'reserved'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.driver_id=d.party_id and t.status='in_transit') then case when day_value=today then 'in_transit' else 'conditional' end
 else 'available' end
 from public.driver_profiles d join public.parties a on a.organization_id=d.organization_id and a.id=d.party_id where d.organization_id=org and d.active and a.active
 union all
 select 'vehicle'::text,v.id,v.plate||' · '||v.vehicle_type,v.capacity_kg,
 case when not v.active or coalesce(v.capacity_kg,0)<=0 then 'inactive'
 when exists(select 1 from public.logistics_resource_blocks b where b.organization_id=org and b.vehicle_id=v.id and b.active and day_value between b.start_date and b.end_date) then 'blocked'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.vehicle_id=v.id and t.status='reserved' and t.scheduled_date=day_value) then 'reserved'
 when exists(select 1 from public.dispatches t where t.organization_id=org and t.vehicle_id=v.id and t.status='in_transit') then case when day_value=today then 'in_transit' else 'conditional' end
 else 'available' end
 from public.vehicles v where v.organization_id=org and v.active;
end $$;
revoke all on function public.logistics_availability(uuid,date) from public,anon,authenticated;
grant execute on function public.logistics_availability(uuid,date) to authenticated;

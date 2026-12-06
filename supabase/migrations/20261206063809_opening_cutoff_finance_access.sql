create function private.opening_cutoff(org uuid) returns date language plpgsql stable security definer set search_path='' as $$
declare day_value date;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select intended_start-1 into day_value from public.company_setup_profiles where organization_id=org and migration_mode='legacy_import';
 return day_value;
end $$;
revoke all on function private.opening_cutoff(uuid) from public,anon,authenticated;
grant execute on function private.opening_cutoff(uuid) to authenticated;
create function public.opening_cutoff(org uuid) returns date language sql stable security invoker set search_path='' as $$select private.opening_cutoff(org)$$;
revoke all on function public.opening_cutoff(uuid) from public,anon,authenticated;
grant execute on function public.opening_cutoff(uuid) to authenticated;

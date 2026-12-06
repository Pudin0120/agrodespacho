create or replace function private.has_role(org uuid,allowed text[]) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.memberships m join auth.users u on u.id=m.user_id
  where m.organization_id=org and m.user_id=(select auth.uid()) and m.active and m.role=any(allowed)
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 )
$$;
-- Guard the organization lock acquisition path by checking the latest user status in write commands
-- via the same role helper; current signed JWT alone does not restore a suspended membership.
revoke all on function private.has_role(uuid,text[]) from public,anon;
grant execute on function private.has_role(uuid,text[]) to authenticated;

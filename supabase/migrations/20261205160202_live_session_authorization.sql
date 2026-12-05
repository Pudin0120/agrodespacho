-- Validate live Auth session before granting tenant access. Direct postgres regression fixtures
-- use claim.sub without a JWT; this path is unavailable to the Data API authenticator.
create function private.live_session() returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from auth.users u where u.id=(select auth.uid()) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and (
   (session_user='postgres' and auth.jwt() is null)
   or exists(select 1 from auth.sessions s where s.user_id=u.id and s.id::text=(auth.jwt()->>'session_id') and (s.not_after is null or s.not_after>now()))
  )
 )
$$;
revoke all on function private.live_session() from public,anon,authenticated;
grant execute on function private.live_session() to authenticated;
create or replace function private.has_role(org uuid,allowed text[]) returns boolean
language sql stable security definer set search_path='' as $$
 select private.live_session() and exists(
  select 1 from public.memberships m where m.organization_id=org and m.user_id=(select auth.uid()) and m.active and m.role=any(allowed)
 )
$$;
alter policy memberships_read on public.memberships using (
 ((user_id=(select auth.uid())) and (select private.live_session()))
 or private.has_role(organization_id,array['owner','admin'])
);
create function private.account_sessions() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); current_session text:=auth.jwt()->>'session_id';
begin
 if actor is null or current_session is null or not private.live_session() then raise exception 'not authorized' using errcode='42501';end if;
 return jsonb_build_object('count',(select count(*) from auth.sessions s where s.user_id=actor and (s.not_after is null or s.not_after>now())),
 'sessions',(select coalesce(jsonb_agg(to_jsonb(x) order by x.current desc,x.created_at desc),'[]') from (
 select s.id::text=current_session as current,s.created_at,s.refreshed_at,left(s.user_agent,200) as user_agent
 from auth.sessions s where s.user_id=actor and (s.not_after is null or s.not_after>now())
 order by (s.id::text=current_session) desc,s.created_at desc nulls last limit 50)x));
end $$;
revoke all on function private.account_sessions() from public,anon,authenticated;
grant execute on function private.account_sessions() to authenticated;
create function public.account_sessions() returns jsonb language sql stable security invoker set search_path='' as $$select private.account_sessions()$$;
revoke all on function public.account_sessions() from public,anon,authenticated;
grant execute on function public.account_sessions() to authenticated;
CREATE OR REPLACE FUNCTION private.accept_invitation(token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); digest_value text; invite public.organization_invitations%rowtype; verified_email text; issuer_role text; org uuid;
begin
 if actor is null or not private.live_session() or token is null or token!~'^[0-9a-f]{64}$' then raise exception 'invitation unavailable' using errcode='42501';end if;
 select lower(email) into verified_email from auth.users where id=actor and email_confirmed_at is not null and (banned_until is null or banned_until<=now()) and deleted_at is null;
 if verified_email is null then raise exception 'verified email required' using errcode='42501';end if;
 digest_value:=encode(sha256(convert_to(token,'UTF8')),'hex');
 select organization_id into org from public.organization_invitations where token_digest=digest_value;
 if org is null then raise exception 'invitation unavailable' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 select * into strict invite from public.organization_invitations where token_digest=digest_value and organization_id=org for update;
 if invite.email<>verified_email then raise exception 'invitation unavailable' using errcode='42501';end if;
 if invite.status='accepted' and invite.resolved_by=actor and exists(select 1 from public.memberships where organization_id=org and user_id=actor and active) then return jsonb_build_object('id',org);end if;
 if invite.status<>'pending' or invite.expires_at<=now() then raise exception 'invitation unavailable' using errcode='42501';end if;
 select role into issuer_role from public.memberships where organization_id=org and user_id=invite.created_by and active;
 if issuer_role is null or issuer_role not in ('owner','admin') or (invite.role='admin' and issuer_role<>'owner') then raise exception 'invitation unavailable' using errcode='42501';end if;
 if exists(select 1 from public.memberships where organization_id=org and user_id=actor) then raise exception 'existing membership requires explicit management';end if;
 if (select count(*) from public.memberships where organization_id=org and active)>=25 then raise exception 'active member quota reached';end if;
 insert into public.memberships(organization_id,user_id,role,active) values(org,actor,invite.role,true);
 update public.organization_invitations set status='accepted',resolved_by=actor,resolved_at=now() where id=invite.id;
 return jsonb_build_object('id',org);
end $function$
;

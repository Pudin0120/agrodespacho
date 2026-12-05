begin;
do $$
begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) then raise exception 'FAIL public table without RLS';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v' and not coalesce(c.reloptions @> array['security_invoker=true'],false)) then raise exception 'FAIL public view bypasses RLS';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.prosecdef or has_function_privilege('anon',p.oid,'EXECUTE'))) then raise exception 'FAIL exposed privileged or anonymous RPC';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.prosecdef and (has_function_privilege('anon',p.oid,'EXECUTE') or not coalesce(p.proconfig @> array['search_path=""'],false))) then raise exception 'FAIL unsafe privileged private function';end if;
 if has_table_privilege('authenticated','private.command_requests','SELECT') or has_table_privilege('authenticated','public.memberships','UPDATE') or has_column_privilege('authenticated','public.organization_invitations','token_digest','SELECT') or has_column_privilege('authenticated','public.ocr_jobs','lease_token','SELECT') then raise exception 'FAIL sensitive metadata grant';end if;
 if has_function_privilege('authenticated','public.evidence_verify_upload(uuid,uuid,uuid,text,integer,text)','EXECUTE') then raise exception 'FAIL verification privilege';end if;
end $$;
insert into auth.users(id,email) values ('a6000000-0000-4000-8000-000000000001','security-test@example.invalid');
insert into public.organizations(id,name) values ('b6000000-0000-4000-8000-000000000001','Security fixture');
insert into public.memberships(organization_id,user_id,role) values ('b6000000-0000-4000-8000-000000000001','a6000000-0000-4000-8000-000000000001','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','a6000000-0000-4000-8000-000000000001',true);
do $$ begin if not private.has_role('b6000000-0000-4000-8000-000000000001',array['owner']) then raise exception 'FAIL active owner';end if;end $$;
reset role;
update auth.users set banned_until=now()+interval '1 day' where id='a6000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ declare denied boolean:=false;begin
 if private.has_role('b6000000-0000-4000-8000-000000000001',array['owner']) then raise exception 'FAIL banned owner role';end if;
 begin perform public.admin_overview('b6000000-0000-4000-8000-000000000001');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL banned owner RPC';end if;
end $$;
reset role;
update auth.users set banned_until=null,deleted_at=now() where id='a6000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin if private.has_role('b6000000-0000-4000-8000-000000000001',array['owner']) then raise exception 'FAIL deleted owner role';end if;end $$;
reset role;
select 'PASS: RLS, invoker views, RPC grants, privileged search paths, secret columns, banned and deleted accounts' as result;
rollback;
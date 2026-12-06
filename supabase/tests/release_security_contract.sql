-- This contract is read-only and applies to the ERP schemas, not managed Supabase schemas.
begin;
do $contract$
begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) then raise exception 'public table without RLS';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v' and not coalesce(c.reloptions @> array['security_invoker=true'],false)) then raise exception 'public view bypasses RLS';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef) then raise exception 'public security definer';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'],false) and not coalesce(p.proconfig @> array['search_path='],false)) then raise exception 'private definer with unsafe search path';end if;
 if exists(select 1 from information_schema.table_privileges where table_schema='public' and grantee='authenticated' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER')) then raise exception 'authenticated direct table mutation privilege';end if;
 if exists(select 1 from information_schema.column_privileges where table_schema='public' and grantee='authenticated' and privilege_type in ('INSERT','UPDATE')) then raise exception 'authenticated direct column mutation privilege';end if;

 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and has_function_privilege('anon',p.oid,'execute')) then raise exception 'anonymous ERP function privilege';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','v') and has_table_privilege('anon',c.oid,'select,insert,update,delete')) then raise exception 'anonymous ERP relation privilege';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relkind='r' and has_table_privilege('authenticated',c.oid,'select,insert,update,delete')) then raise exception 'direct private table privilege';end if;
 if not exists(select 1 from storage.buckets where id='agro-evidence' and not public and file_size_limit=5242880 and allowed_mime_types @> array['image/jpeg','image/png','image/webp','application/pdf']::text[] and cardinality(allowed_mime_types)=4) then raise exception 'evidence storage protection changed';end if;
 if exists(select 1 from storage.buckets where id='agro-evidence' and public) then raise exception 'public evidence storage';end if;
end $contract$;
select 'PASS: release security contract, public RLS, invoker views, anonymous isolation, private table isolation and evidence bucket' as result;
rollback;

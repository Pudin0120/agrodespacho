begin;
insert into auth.users(id,email,email_confirmed_at) values
('a9000000-0000-4000-8000-000000000001','setup-owner@example.invalid',now()),
('a9000000-0000-4000-8000-000000000002','setup-unauthorized@example.invalid',now());
insert into private.company_provisioning_grants(user_id,expires_at) values('a9000000-0000-4000-8000-000000000001',now()+interval '1 hour');
set local role authenticated;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000002',true);
do $check$
begin
 if public.company_provisioning_status()<>'unavailable' then raise exception 'unexpected grant';end if;
 begin
  perform public.company_provision(gen_random_uuid(),'{"name":"Unauthorized","branch_name":"Main","municipality":"Tunja","address":""}');
  raise exception 'unauthorized provisioning';
 exception when insufficient_privilege then null;end;
end $check$;
select set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000001',true);
do $check$
declare req uuid:=gen_random_uuid();p jsonb:='{"name":"Setup fixture","branch_name":"Sede principal","municipality":"Tunja","address":""}';r jsonb;org uuid;readiness jsonb;setup_req uuid:=gen_random_uuid();setup_payload jsonb;
begin
 if public.company_provisioning_status()<>'available' then raise exception 'authorization unavailable';end if;
 r:=public.company_provision(req,p);org:=(r->>'id')::uuid;
 if public.company_provision(req,p)<>r then raise exception 'provision idempotency failed';end if;
 if public.company_provisioning_status()<>'unavailable' then raise exception 'grant still available';end if;
 begin
 perform public.company_provision(gen_random_uuid(),p);raise exception 'grant reused';exception when insufficient_privilege then null;end;
 if not exists(select 1 from public.memberships where organization_id=org and role='owner' and active) then raise exception 'owner not installed';end if;
 readiness:=public.company_setup_readiness(org);
 if readiness->'core'->>'owner'<>'true' or readiness->'core'->>'branch'<>'true' or readiness->'core'->>'preferences'<>'true' or readiness->>'core_ready'<>'false' then raise exception 'incorrect readiness: %',readiness;end if;
 setup_payload:=jsonb_build_object('revision',0,'business_mode','mixed','migration_mode','legacy_import','intended_start',current_date);
 r:=public.company_setup_command(org,setup_req,'setup.configure',setup_payload);
 if public.company_setup_command(org,setup_req,'setup.configure',setup_payload)<>r then raise exception 'setup idempotency failed';end if;
 begin
 perform public.company_setup_command(org,gen_random_uuid(),'setup.confirm','{"revision":1,"note":"Confirmación prematura"}');raise exception 'incomplete setup confirmed';exception when sqlstate '22023' then null;end;
 perform set_config('request.jwt.claim.sub','a9000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.company_setup_profiles where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.company_setup_readiness(org);raise exception 'readiness leaked';exception when insufficient_privilege then null;end;
end $check$;
reset role;
select 'PASS: controlled company provisioning, single-use grants, setup readiness and isolation' as result;
rollback;
-- Run only against development/test. All fixtures rolled back.
begin;
set local time zone 'America/Bogota';
insert into auth.users(id,email) values
('a1000000-0000-4000-8000-000000000001','erp-owner@example.invalid'),
('a1000000-0000-4000-8000-000000000002','erp-logistics@example.invalid'),
('a1000000-0000-4000-8000-000000000003','erp-other@example.invalid');
insert into public.organizations(id,name) values
('b1000000-0000-4000-8000-000000000001','ERP test A'),('b1000000-0000-4000-8000-000000000002','ERP test B');
insert into public.memberships(organization_id,user_id,role) values
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','owner'),
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','logistics'),
('b1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003','owner');
insert into public.branches(id,organization_id,name) values('c1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Bodega prueba');
insert into public.parties(id,organization_id,display_name,person_type) values
('d1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Proveedor ficticio','natural'),
('d1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','Comprador ficticio','legal'),
('d1000000-0000-4000-8000-000000000003','b1000000-0000-4000-8000-000000000001','Conductor ficticio','natural');
insert into public.party_roles(organization_id,party_id,role) values
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','producer'),
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002','customer'),
('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','driver');
insert into public.driver_profiles(organization_id,party_id,license_category) values('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','C2');
insert into public.vehicles(id,organization_id,plate,vehicle_type,capacity_kg) values('e1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','TEST123','Camión',5000);
insert into public.products(id,organization_id,sku,name,family) values('f1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','TEST','Papa','Tubérculos');
insert into public.presentations(id,organization_id,product_id,name,unit,nominal_kg) values('f2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000001','Bulto','bag',50);
insert into auth.users(id,email) values ('a1000000-0000-4000-8000-000000000004','erp-accountant@example.invalid');
insert into public.memberships(organization_id,user_id,role) values ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000004','accountant');
insert into public.party_roles(organization_id,party_id,role) values ('b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000003','unloader');
update public.parties set document_type='CC',document_number='TEST-'||right(id::text,3) where organization_id='b1000000-0000-4000-8000-000000000001';
update public.memberships set role='admin' where user_id='a1000000-0000-4000-8000-000000000004';
update public.memberships set role='admin' where user_id='a1000000-0000-4000-8000-000000000004';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();reviewer uuid:='a1000000-0000-4000-8000-000000000004';r jsonb;pid uuid;cid uuid;
begin
 r:=public.fiscal_provider_command(org,gen_random_uuid(),'provider.create','{"provider_code":"factus","display_name":"Factus sandbox","environment":"sandbox","capabilities":["sale_invoice"],"contract_reference":"Sandbox ficticio","adapter_key":"factus-sandbox-v2","timeout_seconds":30}');pid:=(r->>'id')::uuid;
 begin perform public.factus_check_claim(org,pid,1);raise exception 'draft profile accepted';exception when sqlstate '22023' then if sqlerrm<>'factus sandbox profile unavailable' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.fiscal_provider_command(org,gen_random_uuid(),'provider.review',jsonb_build_object('id',pid,'revision',1,'decision','reviewed','reason','Configuración de pruebas comprobada'));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 cid:=public.factus_check_claim(org,pid,2);
 if not exists(select 1 from public.factus_sandbox_checks where id=cid and state='running') then raise exception 'claim missing';end if;
 begin perform public.factus_check_claim(org,pid,2);raise exception 'cooldown missing';exception when sqlstate '22023' then if sqlerrm<>'factus check cooldown' then raise;end if;end;
 begin perform public.factus_check_finish(org,cid,actor,'reachable',200,2,1,repeat('a',64));raise exception 'forged provider outcome accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.factus_sandbox_checks where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.factus_check_claim(org,pid,2);raise exception 'tenant claim accepted';exception when insufficient_privilege then null;end;
end $check$;
reset role;
set local role service_role;
select public.factus_check_finish(organization_id,id,requested_by,'reachable',200,2,1,repeat('a',64)) from public.factus_sandbox_checks where organization_id='b1000000-0000-4000-8000-000000000001';
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $$begin
 if not exists(select 1 from public.factus_sandbox_checks where organization_id='b1000000-0000-4000-8000-000000000001' and state='reachable' and range_count=2 and eligible_count=1 and finished_at is not null) then raise exception 'server attestation missing';end if;
end $$;
do $claim$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();pid uuid;req uuid:=gen_random_uuid();r jsonb;j uuid;
begin
 select id into strict pid from public.fiscal_provider_profiles where organization_id=org and adapter_key='factus-sandbox-v2';
 r:=public.factus_invoice_claim(org,pid,2,req,12,null);j:=(r->>'id')::uuid;
 if r->>'reference_code'<>'AGRO-SBX-'||req::text or r->>'kind'<>'submit' then raise exception 'synthetic reference mismatch';end if;
 begin perform public.factus_invoice_claim(org,pid,2,req,12,null);raise exception 'duplicate submission accepted';exception when sqlstate '22023' then if sqlerrm<>'factus invoice cooldown' then raise;end if;end;
 begin perform public.factus_invoice_finish(org,(r->>'attempt_id')::uuid,actor,'validated',201,'TEST1',repeat('a',96),repeat('b',64));raise exception 'forged invoice response accepted';exception when insufficient_privilege then null;end;
end $claim$;
reset role;
set local role service_role;
select public.factus_invoice_finish(organization_id,id,actor_id,'uncertain',null,null,null,null) from public.factus_sandbox_invoice_attempts where kind='submit';
reset role;
update public.factus_sandbox_invoice_attempts set started_at=clock_timestamp()-interval '1 minute',finished_at=clock_timestamp()-interval '40 seconds' where kind='submit';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $lookup$
declare org uuid:='b1000000-0000-4000-8000-000000000001';pid uuid;j uuid;req uuid;r jsonb;
begin
 select provider_id,id,request_id into strict pid,j,req from public.factus_sandbox_invoices where organization_id=org and status='uncertain';
 begin perform public.factus_invoice_claim(org,pid,2,req,12,null);raise exception 'duplicate reference accepted';exception when unique_violation then null;end;
 begin perform public.factus_invoice_claim(org,pid,2,gen_random_uuid(),12,null);raise exception 'new transmission while unresolved accepted';exception when sqlstate '22023' then if sqlerrm<>'unresolved synthetic invoice exists' then raise;end if;end;
 r:=public.factus_invoice_claim(org,pid,2,null,null,j);
 if r->>'kind'<>'lookup' or r->>'reference_code'<>'AGRO-SBX-'||req::text then raise exception 'lookup reference mismatch';end if;
end $lookup$;
reset role;
set local role service_role;
select public.factus_invoice_finish(organization_id,id,actor_id,'validated',200,'TEST1',repeat('a',96),repeat('b',64)) from public.factus_sandbox_invoice_attempts where kind='lookup';
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';inv uuid;claim uuid;actor uuid:=auth.uid();
begin
 select id into strict inv from public.factus_sandbox_invoices where organization_id=org and status='validated';
 claim:=public.factus_artifact_claim(org,inv,'pdf');
 begin perform public.factus_artifact_claim(org,inv,'pdf');raise exception 'duplicate running download accepted';exception when sqlstate '22023' then if sqlerrm<>'artifact download running' then raise;end if;end;
 begin perform public.factus_artifact_finish(org,claim,actor,'retrieved',100,repeat('a',64));raise exception 'forged artifact accepted';exception when insufficient_privilege then null;end;
 perform public.factus_artifact_claim(org,inv,'xml');
 perform public.factus_artifact_claim(org,inv,'attached_xml');
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.factus_artifact_downloads where organization_id=org) then raise exception 'artifact metadata tenant leak';end if;
 begin perform public.factus_artifact_claim(org,inv,'pdf');raise exception 'cross tenant download accepted';exception when insufficient_privilege then null;end;
end $check$;
reset role;
set local role service_role;
select public.factus_artifact_finish(organization_id,id,requested_by,case when artifact_kind='pdf' then 'retrieved' else 'failed' end,case when artifact_kind='pdf' then 100 end,case when artifact_kind='pdf' then repeat('a',64) end) from public.factus_artifact_downloads;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $$begin
 if not exists(select 1 from public.factus_artifact_downloads where artifact_kind='pdf' and status='retrieved' and byte_count=100 and sha256=repeat('a',64)) or (select count(*) from public.factus_artifact_downloads where status='failed')<>2 then raise exception 'server artifact metadata mismatch';end if;
end $$;
reset role;
select 'PASS: sandbox artifact claims, duplicate protection, server-attested hashes and tenant isolation' result;
rollback;
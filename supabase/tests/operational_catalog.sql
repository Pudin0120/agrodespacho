begin;
insert into auth.users(id,email) values
('a7000000-0000-4000-8000-000000000001','catalog-owner@example.invalid'),
('a7000000-0000-4000-8000-000000000002','catalog-logistics@example.invalid'),
('a7000000-0000-4000-8000-000000000003','catalog-commercial@example.invalid'),
('a7000000-0000-4000-8000-000000000004','catalog-other@example.invalid');
insert into public.organizations(id,name) values ('b7000000-0000-4000-8000-000000000001','Catalog A'),('b7000000-0000-4000-8000-000000000002','Catalog B');
insert into public.memberships(organization_id,user_id,role) values
('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000001','owner'),
('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000002','logistics'),
('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000003','commercial'),
('b7000000-0000-4000-8000-000000000002','a7000000-0000-4000-8000-000000000004','owner');
insert into public.products(id,organization_id,sku,name,family) values ('c7000000-0000-4000-8000-000000000001','b7000000-0000-4000-8000-000000000001','TEST','Papa prueba','Tuberculos');
set local role authenticated;
select set_config('request.jwt.claim.sub','a7000000-0000-4000-8000-000000000002',true);
do $$
declare org uuid:='b7000000-0000-4000-8000-000000000001'; prod uuid:='c7000000-0000-4000-8000-000000000001'; k uuid:=gen_random_uuid(); p jsonb; r jsonb; person_id uuid; failed boolean;
begin
 p:=jsonb_build_object('display_name','Conductor ficticio','person_type','natural','document_type','CC','document_number','CI-0001','roles',jsonb_build_array('driver','vehicle_owner'),'license_category','C2','license_expires_on',current_date+365);
 r:=public.catalog_command(org,k,'party.create',p);person_id:=(r->>'id')::uuid;
 if public.catalog_command(org,k,'party.create',p) is distinct from r then raise exception 'FAIL replay';end if;
 if not exists(select 1 from public.driver_profiles where organization_id=org and party_id=person_id and license_category='C2') or (select count(*) from public.party_roles where organization_id=org and party_id=person_id)<>2 then raise exception 'FAIL atomic registration';end if;
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'party.create',p||'{"document_number":"CI-0002","license_category":"INVALID"}');exception when invalid_parameter_value then failed:=true;end;if not failed or exists(select 1 from public.parties where organization_id=org and document_number='CI-0002') then raise exception 'FAIL atomic rollback';end if;
 failed:=false;begin perform public.catalog_command(org,k,'party.create',p||'{"display_name":"Different"}');exception when unique_violation then failed:=true;end;if not failed then raise exception 'FAIL changed replay';end if;
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'party.add_role',jsonb_build_object('party_id',person_id,'role','customer'));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL logistics commercial role';end if;
 perform public.catalog_command(org,gen_random_uuid(),'vehicle.create',jsonb_build_object('plate','ci-001','vehicle_type','Camión','capacity_kg','8000','owner_party_id',person_id,'model_year','2020'));
 if not exists(select 1 from public.vehicles where organization_id=org and plate='CI-001' and owner_party_id=person_id) then raise exception 'FAIL vehicle registration';end if;
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'presentation.create',jsonb_build_object('product_id',prod,'name','Bulto 50','unit','bag','nominal_kg','50'));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL logistics presentation';end if;
 perform set_config('request.jwt.claim.sub','a7000000-0000-4000-8000-000000000003',true);
 perform public.catalog_command(org,gen_random_uuid(),'party.add_role',jsonb_build_object('party_id',person_id,'role','supplier'));
 perform public.catalog_command(org,gen_random_uuid(),'presentation.create',jsonb_build_object('product_id',prod,'name','Bulto 50','unit','bag','nominal_kg','50'));
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'presentation.create',jsonb_build_object('product_id',prod,'name','Wrong kg','unit','kg','nominal_kg','50'));exception when invalid_parameter_value then failed:=true;end;if not failed then raise exception 'FAIL kg weight';end if;
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'driver.configure',jsonb_build_object('party_id',person_id,'license_category','C3','license_expires_on',current_date+365));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL commercial driver';end if;
 perform set_config('request.jwt.claim.sub','a7000000-0000-4000-8000-000000000004',true);
 failed:=false;begin perform public.catalog_command(org,gen_random_uuid(),'party.create',p);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL tenant command';end if;
end $$;
reset role;
do $$ begin if exists(select 1 from private.command_requests where organization_id='b7000000-0000-4000-8000-000000000001' and (payload ? 'document_number' or payload ? 'display_name')) then raise exception 'FAIL PII in command ledger';end if;end $$;
select 'PASS: atomic catalog, multi-role parties, driver license, vehicle ownership, exact replay, role and tenant checks, presentation units, minimized command ledger' as result;
rollback;
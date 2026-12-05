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
insert into auth.users(id,email) values ('a1000000-0000-4000-8000-000000000005','erp-commercial@example.invalid');
insert into public.memberships(organization_id,user_id,role) values ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000005','commercial');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);


do $$
declare org uuid:='b1000000-0000-4000-8000-000000000001';prod uuid:='f1000000-0000-4000-8000-000000000001';pres uuid:='f2000000-0000-4000-8000-000000000001';req uuid:=gen_random_uuid();p jsonb;r jsonb;row_data jsonb;bid uuid;failed boolean;
begin
 row_data:=jsonb_build_object('product_code','TEST-PAPA','product_name','Papa ficticia','market_code','TEST-TUNJA','market_name','Mercado ficticio','price_date',current_date,'min_cop_kg','900','max_cop_kg','1100','avg_cop_kg','1000');
 p:=jsonb_build_object('source_scope','market','source_url','https://www.dane.gov.co/index.php','source_note','Datos ficticios de prueba','declared_sha256',repeat('a',64),'unit_confirmed',true,'rows',jsonb_build_array(row_data));
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000005',true);
 r:=public.sipsa_command(org,req,'sipsa.import',p);bid:=(r->>'id')::uuid;
 if public.sipsa_command(org,req,'sipsa.import',p) is distinct from r then raise exception 'FAIL replay';end if;
 if exists(select 1 from public.sipsa_latest where organization_id=org) then raise exception 'FAIL draft published';end if;
 failed:=false;begin perform public.sipsa_command(org,gen_random_uuid(),'sipsa.import',p);exception when unique_violation then failed:=true;end;if not failed then raise exception 'FAIL duplicate file';end if;
 failed:=false;begin perform public.sipsa_command(org,gen_random_uuid(),'sipsa.import',p||jsonb_build_object('declared_sha256',repeat('b',64),'rows',jsonb_build_array(row_data,row_data||'{"avg_cop_kg":"1200"}')));exception when check_violation or unique_violation then failed:=true;end;if not failed then raise exception 'FAIL malformed batch';end if;
 if (select count(*) from public.sipsa_imports where organization_id=org)<>1 then raise exception 'FAIL partial batch';end if;
 perform public.price_record(org,gen_random_uuid(),jsonb_build_object('product_id',prod,'presentation_id',pres,'market','Tunja prueba','price_date',current_date,'price_type','sale','amount','65000','source','Venta ficticia'));
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',bid,'reason','Revisión ficticia'));
 if not exists(select 1 from public.sipsa_comparison where organization_id=org and comparison_status='unmapped') then raise exception 'FAIL unmapped state';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.map',jsonb_build_object('source_scope','market','product_code','TEST-PAPA','market_code','TEST-TUNJA','product_id',prod,'local_market','Tunja prueba','reason','Coincidencia ficticia'));
 if not exists(select 1 from public.sipsa_comparison where organization_id=org and sale_cop_kg=1300 and sale_difference_pct=30 and comparison_status='comparable') then raise exception 'FAIL weight normalization';end if;
 r:=public.sipsa_command(org,gen_random_uuid(),'sipsa.import',p||jsonb_build_object('declared_sha256',repeat('c',64),'rows',jsonb_build_array(row_data||'{"avg_cop_kg":"1100"}')));
 failed:=false;begin perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',r->>'id','reason','Self approval'));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL self approval';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',r->>'id','reason','Revisión de corrección'));
 if (select count(*) from public.sipsa_latest where organization_id=org)<>1 or not exists(select 1 from public.sipsa_latest where organization_id=org and avg_cop_kg=1100) then raise exception 'FAIL latest correction';end if;
 if (select count(*) from public.daily_prices where organization_id=org)<>1 then raise exception 'FAIL reference mutated negotiated prices';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.sipsa_comparison where organization_id=org) then raise exception 'FAIL tenant isolation';end if;
 failed:=false;begin perform public.sipsa_command(org,gen_random_uuid(),'sipsa.import',p);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL tenant write';end if;
end $$;
reset role;
select 'PASS: reviewed SIPSA imports, replay, rollback, independent approval, mapping, unit conversion, corrections and tenant isolation' as result;
rollback;
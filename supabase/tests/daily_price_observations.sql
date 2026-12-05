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
declare org uuid:='b1000000-0000-4000-8000-000000000001';prod uuid:='f1000000-0000-4000-8000-000000000001';pres uuid:='f2000000-0000-4000-8000-000000000001';req uuid:=gen_random_uuid();r jsonb;p jsonb;failed boolean;
begin
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000005',true);
 p:=jsonb_build_object('product_id',prod,'presentation_id',pres,'market','Tunja prueba','price_date',current_date,'price_type','purchase','amount','65000','source','Acuerdo ficticio');
 r:=public.price_record(org,req,p);
 if public.price_record(org,req,p) is distinct from r then raise exception 'FAIL price replay';end if;
 if (select count(*) from public.daily_prices where organization_id=org)<>1 then raise exception 'FAIL duplicate observation';end if;
 failed:=false;begin perform public.price_record(org,req,p||'{"amount":"70000"}');exception when unique_violation then failed:=true;end;if not failed then raise exception 'FAIL changed replay';end if;
 perform public.price_record(org,gen_random_uuid(),p||'{"amount":"66000"}');
 perform public.price_record(org,gen_random_uuid(),p||'{"price_type":"reference","source":"Boletín ficticio","amount":"69000"}');
 if not exists(select 1 from public.bi_price_history where organization_id=org and purchase_price=66000 and reference_price=69000 and sale_price is null) then raise exception 'FAIL price revision';end if;
 failed:=false;begin perform public.price_record(org,gen_random_uuid(),p||jsonb_build_object('price_date',current_date+1));exception when invalid_parameter_value then failed:=true;end;if not failed then raise exception 'FAIL future date';end if;
 failed:=false;begin perform public.price_record(org,gen_random_uuid(),p||'{"source":""}');exception when invalid_parameter_value then failed:=true;end;if not failed then raise exception 'FAIL source validation';end if;
 failed:=false;begin perform public.price_record(org,gen_random_uuid(),p||jsonb_build_object('presentation_id',gen_random_uuid()));exception when raise_exception then if sqlerrm='invalid active product presentation' then failed:=true;else raise;end if;end;if not failed then raise exception 'FAIL presentation match';end if;
 failed:=false;begin perform public.bi_report(org,current_date,current_date,'product',30);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL commercial finance access';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
 if (public.bi_report(org,current_date,current_date,'product',30)->'overview'->>'items')::int<>0 then raise exception 'FAIL accountant report';end if;
 failed:=false;begin perform public.price_record(org,gen_random_uuid(),p);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL accountant write';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.bi_price_history where organization_id=org) then raise exception 'FAIL price tenant';end if;
 failed:=false;begin perform public.price_record(org,gen_random_uuid(),p);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL price tenant command';end if;
end $$;
reset role;
select 'PASS: daily price provenance, revisions, idempotency, dates, product matching, commercial scope, accountant read and tenant isolation' as result;
rollback;
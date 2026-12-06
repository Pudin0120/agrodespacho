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
update public.branches set address='Bodega ficticia',municipality='Tunja' where id='c1000000-0000-4000-8000-000000000001';
update public.driver_profiles set license_expires_on=current_date+365 where party_id='d1000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;reviewer uuid:='a1000000-0000-4000-8000-000000000004';packet uuid;closure uuid;stop_key uuid;item_key uuid;mapping jsonb;second_mapping jsonb;initial_req uuid:=gen_random_uuid();device_key uuid;ticket_key uuid;session_key uuid:=gen_random_uuid();capture_req uuid:=gen_random_uuid();cfg jsonb;capture jsonb;answer jsonb;ms bigint:=floor(extract(epoch from clock_timestamp())*1000)-10000;gross_frames jsonb;tare_frames jsonb;logistics_id uuid:='a1000000-0000-4000-8000-000000000002';
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','AGENDA-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);t1:=(r->>'id')::uuid;


 cfg:=jsonb_build_object('id',null,'revision',0,'branch_id',branch,'code','SCALE-01','name','Báscula sintética','serial_number','SERIAL-TEST','protocol','stable_gross_csv','baud_rate',9600,'parity','none','data_bits',8,'stop_bits',1,'capacity_kg','2000.000','division_kg','0.500','verification_reference','Certificado sintético','verification_valid_until',today+365,'active',true);
 r:=public.scale_device_command(org,gen_random_uuid(),'scale.configure',cfg);device_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',logistics_id::text,true);
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.configure',cfg||jsonb_build_object('id',device_key,'revision',1));raise exception 'operator configured device';exception when insufficient_privilege then null;end;
 gross_frames:=jsonb_build_array(jsonb_build_object('raw','ST,GS,+150.000,kg','at_ms',ms),jsonb_build_object('raw','ST,GS,+150.000,kg','at_ms',ms+300),jsonb_build_object('raw','ST,GS,+150.000,kg','at_ms',ms+600));
 tare_frames:=jsonb_build_array(jsonb_build_object('raw','ST,GS,50.000,kg','at_ms',ms+2000),jsonb_build_object('raw','ST,GS,50.000,kg','at_ms',ms+2300),jsonb_build_object('raw','ST,GS,50.000,kg','at_ms',ms+2600));
 capture:=jsonb_build_object('device_id',device_key,'device_revision',1,'session_id',session_key,'source_kind','dispatch','source_id',t1,'previous_id',null,'ticket_reference','ELEC-001','gross_frames',gross_frames,'tare_frames',tare_frames,'evidence_id',null,'note','Captura sintética de prueba');
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',jsonb_set(capture,'{gross_frames,1,raw}','"US,GS,150.000,kg"'));raise exception 'unstable frame accepted';exception when sqlstate '22023' then if sqlerrm<>'invalid or unstable gross scale frame' then raise;end if;end;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',jsonb_set(capture,'{gross_frames,1,raw}','"ST,GS,150.500,kg"'));raise exception 'varying weights accepted';exception when sqlstate '22023' then if sqlerrm<>'unstable scale sample window' then raise;end if;end;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',jsonb_set(capture,'{gross_frames,1,raw}','"ST,GS,150.100,kg"'));raise exception 'invalid resolution accepted';exception when sqlstate '22023' then if sqlerrm<>'scale reading exceeds capacity or resolution' then raise;end if;end;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',jsonb_set(capture,'{gross_frames,1,raw}','"ST,GS,2001.000,kg"'));raise exception 'overload accepted';exception when sqlstate '22023' then if sqlerrm<>'scale reading exceeds capacity or resolution' then raise;end if;end;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',jsonb_set(capture,'{tare_frames}',gross_frames));raise exception 'overlap accepted';exception when sqlstate '22023' then if sqlerrm<>'gross and tare windows overlap' then raise;end if;end;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',capture||'{"device_revision":2}');raise exception 'stale configuration accepted';exception when sqlstate '22023' then if sqlerrm<>'scale revision changed or inactive' then raise;end if;end;
 answer:=public.scale_device_command(org,capture_req,'scale.capture',capture);ticket_key:=(answer->>'id')::uuid;
 if public.scale_device_command(org,capture_req,'scale.capture',capture)<>answer then raise exception 'electronic replay mismatch';end if;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',capture);raise exception 'session reused';exception when unique_violation then null;end;
 if not exists(select 1 from public.weighing_ticket_status where id=ticket_key and gross_kg=150 and tare_kg=50 and net_kg=100 and expected_kg=100 and review_status='pending') then raise exception 'weighing calculation mismatch';end if;
 if not exists(select 1 from public.scale_capture_evidence where ticket_id=ticket_key and device_revision=1 and scale_capture_evidence.gross_frames=capture->'gross_frames' and device_snapshot->>'serial_number'='SERIAL-TEST' and length(capture_sha256)=64) then raise exception 'capture evidence missing';end if;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.weighing_command(org,gen_random_uuid(),'weighing.review',jsonb_build_object('id',ticket_key,'decision','matched','note','Pesaje electrónico revisado'));
 if not exists(select 1 from public.weighing_ticket_status where id=ticket_key and review_status='matched') then raise exception 'review not applied';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.scale_device_command(org,gen_random_uuid(),'scale.configure',cfg||jsonb_build_object('id',device_key,'revision',1,'verification_valid_until',today-1));
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',capture||jsonb_build_object('session_id',gen_random_uuid(),'device_revision',2,'previous_id',ticket_key));raise exception 'expired verification accepted';exception when sqlstate '22023' then if sqlerrm<>'scale verification expired' then raise;end if;end;
 if not exists(select 1 from public.scale_capture_evidence where ticket_id=ticket_key and device_revision=1) then raise exception 'historical device revision changed';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.scale_devices where id=device_key) or exists(select 1 from public.scale_capture_evidence where ticket_id=ticket_key) then raise exception 'tenant leak';end if;
 begin perform public.scale_device_command(org,gen_random_uuid(),'scale.capture',capture);raise exception 'outsider captured';exception when insufficient_privilege then null;end;
end $check$;
select 'PASS: electronic capture, stable samples, atomic ticket, idempotency, expiry, review and isolation' as result;
rollback;

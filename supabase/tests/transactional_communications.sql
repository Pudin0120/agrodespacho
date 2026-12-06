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
update public.parties set phone='+573000000001',email='synthetic@example.invalid' where id='d1000000-0000-4000-8000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';owner_id uuid:='a1000000-0000-4000-8000-000000000001';outsider uuid:='a1000000-0000-4000-8000-000000000003';branch uuid:='c1000000-0000-4000-8000-000000000001';product uuid:='f1000000-0000-4000-8000-000000000001';presentation uuid:='f2000000-0000-4000-8000-000000000001';customer uuid:='d1000000-0000-4000-8000-000000000002';supplier uuid:='d1000000-0000-4000-8000-000000000001';driver uuid:='d1000000-0000-4000-8000-000000000003';vehicle uuid:='e1000000-0000-4000-8000-000000000001';today date:=(now() at time zone 'America/Bogota')::date;lot_key uuid;line_key uuid;t1 uuid;t2 uuid;block_key uuid;r jsonb;p jsonb;req uuid;i record;reviewer uuid:='a1000000-0000-4000-8000-000000000004';packet uuid;closure uuid;stop_key uuid;item_key uuid;mapping jsonb;second_mapping jsonb;initial_req uuid:=gen_random_uuid(); consent_key uuid; template_key uuid; message_key uuid; attempt_key uuid; r2 jsonb; consent_payload jsonb; prepare_payload jsonb; send_req uuid:=gen_random_uuid();
begin
 r:=public.execute_operation(org,gen_random_uuid(),'purchase.create',jsonb_build_object('branch_id',branch,'supplier_id',supplier,'modality','direct','pricing','fixed','business_date',today,'lines',jsonb_build_array(jsonb_build_object('product_id',product,'presentation_id',presentation,'quantity','20','unit_price','50000'))));line_key:=(r->'line_ids'->>0)::uuid;
 r:=public.execute_operation(org,gen_random_uuid(),'stock.receive',jsonb_build_object('purchase_line_id',line_key,'quantity','20','weight_kg','1000','lot_code','AGENDA-TEST'));lot_key:=(r->>'id')::uuid;
 p:=jsonb_build_object('branch_id',branch,'scheduled_date',today,'driver_id',driver,'vehicle_id',vehicle,'stops',jsonb_build_array(jsonb_build_object('customer_id',customer,'destination','Prueba','contact_name','Receptor','contact_phone','000','mode','new','pricing','fixed','items',jsonb_build_array(jsonb_build_object('lot_id',lot_key,'quantity','2','weight_kg','100','unit_price','80000')))));
 r:=public.quick_dispatch(org,gen_random_uuid(),p);t1:=(r->>'id')::uuid;


 consent_payload:=jsonb_build_object('party_id',driver,'channel','whatsapp','purpose','logistics','address','+573000000001','status','granted','evidence_reference','Consentimiento sintético','revision',0);
 prepare_payload:=jsonb_build_object('party_id',driver,'channel','whatsapp','event_kind','dispatch_reserved','source_id',t1);
 r:=public.communication_command(org,gen_random_uuid(),'communication.template',jsonb_build_object('event_kind','dispatch_reserved','channel','whatsapp','language_code','es','provider_name','dispatch_test','body','Hola {{1}}, somos {{2}}. Referencia {{3}}. Fecha {{4}}.','approval_reference','Aprobación sintética'));template_key:=(r->>'id')::uuid;
 begin perform public.communication_command(org,gen_random_uuid(),'communication.template_review',jsonb_build_object('id',template_key,'decision','approved','note','Revisión propia'));raise exception 'self template review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.communication_command(org,gen_random_uuid(),'communication.template_review',jsonb_build_object('id',template_key,'decision','approved','note','Plantilla sintética revisada'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 begin perform public.communication_command(org,gen_random_uuid(),'communication.prepare',prepare_payload);raise exception 'message without consent accepted';exception when no_data_found then null;end;
 begin perform public.communication_command(org,gen_random_uuid(),'communication.consent',consent_payload||'{"address":"+573000000009"}');raise exception 'different recipient accepted';exception when sqlstate '22023' then if sqlerrm<>'consent address must match active party contact' then raise;end if;end;
 r:=public.communication_command(org,gen_random_uuid(),'communication.consent',consent_payload);consent_key:=(r->>'id')::uuid;
 r:=public.communication_command(org,gen_random_uuid(),'communication.prepare',prepare_payload);message_key:=(r->>'id')::uuid;
 if not exists(select 1 from public.communication_outbox where id=message_key and status='draft' and recipient_address='+573000000001' and parameters->>0='Conductor ficticio' and position('{{' in rendered_body)=0) then raise exception 'message snapshot mismatch';end if;
 begin perform public.communication_command(org,gen_random_uuid(),'communication.prepare',prepare_payload);raise exception 'duplicate message accepted';exception when unique_violation then null;end;
 begin perform public.communication_command(org,gen_random_uuid(),'communication.review',jsonb_build_object('id',message_key,'decision','ready','note','Revisión propia'));raise exception 'self message review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.communication_command(org,gen_random_uuid(),'communication.review',jsonb_build_object('id',message_key,'decision','ready','note','Mensaje revisado'));
 begin perform public.communication_reserve_whatsapp(org,reviewer,message_key,send_req);raise exception 'authenticated user reserved provider call';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.communication_command(org,gen_random_uuid(),'communication.consent',consent_payload||'{"status":"revoked","revision":1,"evidence_reference":"Revocación sintética"}');
 if not exists(select 1 from public.communication_outbox where id=message_key and status='cancelled') then raise exception 'revocation did not cancel pending';end if;
 perform public.communication_command(org,gen_random_uuid(),'communication.consent',consent_payload||'{"revision":2,"evidence_reference":"Nueva autorización sintética"}');
 r:=public.communication_command(org,gen_random_uuid(),'communication.prepare',prepare_payload);message_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.communication_command(org,gen_random_uuid(),'communication.review',jsonb_build_object('id',message_key,'decision','ready','note','Mensaje nuevo revisado'));
 execute 'set local role service_role';
 perform set_config('request.jwt.claim.sub','',true);
 r:=public.communication_reserve_whatsapp(org,reviewer,message_key,send_req);attempt_key:=(r->>'attempt_id')::uuid;
 if r->>'state'<>'reserved' or r->'message'->>'recipient_address'<>'+573000000001' then raise exception 'reservation missing';end if;
 r2:=public.communication_reserve_whatsapp(org,reviewer,message_key,send_req);
 if r2->>'state'<>'existing' or r2?'message' then raise exception 'replay leaked send payload';end if;
 begin perform public.communication_reserve_whatsapp(org,reviewer,message_key,gen_random_uuid());raise exception 'parallel reservation accepted';exception when sqlstate '22023' then if sqlerrm<>'reviewed whatsapp communication required' then raise;end if;end;
 r:=public.communication_complete_whatsapp(org,attempt_key,'retryable','rate_limited',null);
 if r->>'message_status'<>'ready' then raise exception 'rate limit did not schedule retry';end if;
 begin perform public.communication_reserve_whatsapp(org,reviewer,message_key,gen_random_uuid());raise exception 'retry cooldown ignored';exception when sqlstate '22023' then if sqlerrm<>'communication retry cooldown' then raise;end if;end;
 update public.communication_outbox set retry_after=clock_timestamp()-interval '1 minute' where id=message_key;
 r:=public.communication_reserve_whatsapp(org,reviewer,message_key,gen_random_uuid());attempt_key:=(r->>'attempt_id')::uuid;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.communication_command(org,gen_random_uuid(),'communication.external_status',jsonb_build_object('id',message_key,'status','delivered','note','Referencia sintética','external_reference','TEST-PENDING'));raise exception 'pending provider attempt overridden';exception when sqlstate '22023' then if sqlerrm<>'communication attempt awaiting reconciliation' then raise;end if;end;
 execute 'set local role service_role';
 perform set_config('request.jwt.claim.sub','',true);
 r:=public.communication_complete_whatsapp(org,attempt_key,'accepted',null,'wamid.SYNTHETIC0001');
 if r->>'message_status'<>'accepted' then raise exception 'provider acceptance mismatch';end if;
 if not exists(select 1 from public.communication_outbox where id=message_key and provider_message_id='wamid.SYNTHETIC0001' and status='accepted') then raise exception 'provider reference missing';end if;
 r:=public.communication_record_whatsapp_receipt(org,message_key,'wamid.SYNTHETIC0001','573000000009','delivered',clock_timestamp());if r->>'state'<>'ignored' then raise exception 'wrong recipient webhook accepted';end if;
 r:=public.communication_record_whatsapp_receipt(org,message_key,'wamid.SYNTHETIC0001','573000000001','read',clock_timestamp());if r->>'message_status'<>'read' then raise exception 'webhook read status missing';end if;
 r:=public.communication_record_whatsapp_receipt(org,message_key,'wamid.SYNTHETIC0001','573000000001','read',clock_timestamp());if r->>'state'<>'duplicate' then raise exception 'duplicate webhook accepted';end if;
 r:=public.communication_record_whatsapp_receipt(org,message_key,'wamid.SYNTHETIC0001','573000000001','delivered',clock_timestamp());if r->>'message_status'<>'read' then raise exception 'out-of-order webhook downgraded status';end if;
 if not exists(select 1 from public.communication_provider_receipts where message_id=message_key and provider_status='read') then raise exception 'verified webhook receipt missing';end if;
 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.communication_record_whatsapp_receipt(org,message_key,'wamid.SYNTHETIC0001','573000000001','failed',clock_timestamp());raise exception 'user spoofed provider status';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.communication_outbox where id=message_key) or exists(select 1 from public.communication_consents where id=consent_key) or exists(select 1 from public.communication_attempts where message_id=message_key) or exists(select 1 from public.communication_provider_receipts where message_id=message_key) then raise exception 'tenant leak';end if;
end $check$;
select 'PASS: consent, template and message review, revocation, service-only reservation, replay, cooldown and verified monotonic provider receipts' as result;
rollback;

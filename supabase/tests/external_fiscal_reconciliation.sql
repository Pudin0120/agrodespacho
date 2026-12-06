begin;
set local time zone 'America/Bogota';
insert into auth.users(id,email) values
('a1000000-0000-4000-8000-000000000001','fiscal-owner@example.invalid'),
('a1000000-0000-4000-8000-000000000002','fiscal-reviewer@example.invalid'),
('a1000000-0000-4000-8000-000000000003','fiscal-outsider@example.invalid');
insert into public.organizations(id,name) values ('b1000000-0000-4000-8000-000000000001','Fiscal sintético A'),('b1000000-0000-4000-8000-000000000002','Fiscal sintético B');
insert into public.memberships(organization_id,user_id,role) values
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','owner'),
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','admin'),
('b1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003','owner');
insert into public.parties(id,organization_id,display_name,person_type,document_type,document_number) values ('c1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Contraparte sintética','natural','CC','123456789');
insert into public.document_series(id,organization_id,document_kind,prefix,first_number,last_number,next_number,valid_from,valid_to,status,created_by,reviewed_by,reviewed_at) values('e1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','sale_invoice','INT-TEST1',1,99,2,'2024-01-01','2024-12-31','approved','a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now());
insert into public.business_documents(id,organization_id,document_kind,source_kind,source_id,original_id,party_id,source_date,document_date,currency_code,base_amount,party_snapshot,issuer_snapshot,source_snapshot,tax_snapshot,evidence_reference,note_direction,reason,series_id,internal_number,internal_reference,status,created_by,reviewed_by,reviewed_at)
values('d1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','sale_invoice','receivable',gen_random_uuid(),null,'c1000000-0000-4000-8000-000000000001','2024-11-30','2024-12-02','COP',1190,'{"document_number":"123456789","name":"Contraparte sintética"}','{}','{}','[]','Soporte sintético',null,null,'e1000000-0000-4000-8000-000000000001',1,'INT-TEST1-1','prepared','a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now());
insert into public.document_fiscal_calculations(id,organization_id,document_id,status,payload,payload_sha256,commercial_total,net_amount,vat_amount,created_by,reviewed_by,reviewed_at,review_note) values('f1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','approved','{}',repeat('1',64),1190,1000,190,'a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now(),'Cálculo sintético revisado');
insert into public.evidence_files(id,organization_id,category,business_document_id,original_name,mime_type,byte_size,declared_sha256,object_path,captured_on,purpose,status,created_by,submitted_at,reviewed_by,reviewed_at,verified_at) values('91000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','invoice_original','d1000000-0000-4000-8000-000000000001','synthetic.pdf','application/pdf',100,repeat('3',64),'synthetic/1.pdf','2024-12-02','Prueba de metadatos sin archivo real','approved','a1000000-0000-4000-8000-000000000001',now(),'a1000000-0000-4000-8000-000000000002',now(),now());
insert into public.document_series(id,organization_id,document_kind,prefix,first_number,last_number,next_number,valid_from,valid_to,status,created_by,reviewed_by,reviewed_at) values('e1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','credit_note','INT-TEST2',1,99,2,'2024-01-01','2024-12-31','approved','a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now());
insert into public.business_documents(id,organization_id,document_kind,source_kind,source_id,original_id,party_id,source_date,document_date,currency_code,base_amount,party_snapshot,issuer_snapshot,source_snapshot,tax_snapshot,evidence_reference,note_direction,reason,series_id,internal_number,internal_reference,status,created_by,reviewed_by,reviewed_at)
values('d1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','credit_note',null,null,'d1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','2024-11-30','2024-12-02','COP',119,'{"document_number":"123456789","name":"Contraparte sintética"}','{}','{}','[]','Soporte sintético','decrease','Ajuste sintético','e1000000-0000-4000-8000-000000000002',1,'INT-TEST2-1','prepared','a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now());
insert into public.document_fiscal_calculations(id,organization_id,document_id,status,payload,payload_sha256,commercial_total,net_amount,vat_amount,created_by,reviewed_by,reviewed_at,review_note) values('f1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000002','approved','{}',repeat('2',64),119,100,19,'a1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002',now(),'Cálculo sintético revisado');
insert into public.evidence_files(id,organization_id,category,business_document_id,original_name,mime_type,byte_size,declared_sha256,object_path,captured_on,purpose,status,created_by,submitted_at,reviewed_by,reviewed_at,verified_at) values('91000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','invoice_original','d1000000-0000-4000-8000-000000000002','synthetic.pdf','application/pdf',100,repeat('4',64),'synthetic/2.pdf','2024-12-02','Prueba de metadatos sin archivo real','approved','a1000000-0000-4000-8000-000000000001',now(),'a1000000-0000-4000-8000-000000000002',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:='a1000000-0000-4000-8000-000000000001';reviewer uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';doc uuid:='d1000000-0000-4000-8000-000000000001';ident uuid;outage uuid;review_key uuid;note_key uuid;req uuid:=gen_random_uuid();p jsonb;r jsonb;res jsonb;
begin
 p:='{"nit":"900123456","legal_name":"Empresa sintética","valid_from":"2024-01-01","valid_to":"2024-12-31","evidence_reference":"RUT sintético"}';
 r:=public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_identity.prepare',p);ident:=(r->>'id')::uuid;
 begin perform public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_identity.review',jsonb_build_object('id',ident,'decision','approved','note','Revisión propia'));raise exception 'self identity approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_identity.review',jsonb_build_object('id',ident,'decision','approved','note','Identidad sintética revisada'));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 p:=jsonb_build_object('document_id',doc,'cause','issuer_technology','started_at','2024-12-02T08:00:00-05:00','issued_at','2024-12-02T09:00:00-05:00','source_reference','Falla sintética','delivery_reference','Entrega sintética','contingency_number','PAPER001','authorization_reference','Autorización sintética','evidence_id','91000000-0000-4000-8000-000000000001');
 r:=public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_outage.prepare',p);outage:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_outage.review',jsonb_build_object('id',outage,'decision','approved','note','Contingencia sintética revisada'));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 p:=jsonb_build_object('document_id',doc,'calculation_id','f1000000-0000-4000-8000-000000000001','fiscal_number','FE001','fiscal_code',repeat('a',96),'issuer_document','900123456','party_document','123456789','issued_on','2024-12-02','transmitted_at','2024-12-03T10:00:00-05:00','transmission_reference','Radicado sintético','validated_at','2024-12-05T13:00:00-05:00','consulted_at','2024-12-05T14:00:00-05:00','validation_reference','Respuesta sintética','evidence_id','91000000-0000-4000-8000-000000000001','declared_net','1000','declared_vat','190','declared_total','1190','note','Conciliación sintética');
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p);raise exception 'unrestored outage accepted';exception when sqlstate '22023' then if sqlerrm<>'reviewed restored fiscal outage required' then raise;end if;end;
 perform public.fiscal_contingency_command(org,gen_random_uuid(),'fiscal_outage.restore',jsonb_build_object('id',outage,'restored_at','2024-12-02T12:00:00-05:00','restoration_reference','Restablecimiento sintético'));
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p||'{"party_document":"99999999"}');raise exception 'wrong party accepted';exception when sqlstate '22023' then if sqlerrm<>'external fiscal counterparty differs' then raise;end if;end;
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p||'{"issuer_document":"900999999"}');raise exception 'wrong issuer accepted';exception when no_data_found then null;end;
 r:=public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p||'{"declared_net":"1010","declared_total":"1200"}');review_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.review',jsonb_build_object('id',review_key,'decision','approved','note','Diferencia sintética'));raise exception 'mismatch approved';exception when sqlstate '22023' then if sqlerrm<>'external fiscal amount mismatch' then raise;end if;end;
 perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.review',jsonb_build_object('id',review_key,'decision','rejected','note','Diferencia registrada'));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 r:=public.external_fiscal_command(org,req,'external_fiscal.prepare',p);review_key:=(r->>'id')::uuid;
 res:=public.external_fiscal_command(org,req,'external_fiscal.prepare',p);if res<>r then raise exception 'idempotency mismatch';end if;
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.review',jsonb_build_object('id',review_key,'decision','approved','note','Revisión propia'));raise exception 'self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.review',jsonb_build_object('id',review_key,'decision','approved','note','Evidencia sintética revisada'));
 if not exists(select 1 from public.fiscal_outage_worklist where id=outage and readiness='transmitted_within_reference' and validated_at>deadline_at) then raise exception 'deadline used validation instead of transmission';end if;
 if not exists(select 1 from public.external_fiscal_status where id=review_key and reconciliation='matched' and posted_vouchers=0 and issuer_identity_id=ident and transmitted_at is not null) then raise exception 'reconciliation projection mismatch';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 p:=p||jsonb_build_object('document_id','d1000000-0000-4000-8000-000000000002','calculation_id','f1000000-0000-4000-8000-000000000002','evidence_id','91000000-0000-4000-8000-000000000002','fiscal_number','NC001','fiscal_code',repeat('b',96),'declared_net','100','declared_vat','19','declared_total','119','original_fiscal_code',repeat('a',96),'original_fiscal_number','FE001','original_issued_on','2024-12-02');
 begin perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p||'{"original_fiscal_number":"FE999"}');raise exception 'wrong original accepted';exception when sqlstate '22023' then if sqlerrm<>'external fiscal original mismatch' then raise;end if;end;
 r:=public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.prepare',p);note_key:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.external_fiscal_command(org,gen_random_uuid(),'external_fiscal.review',jsonb_build_object('id',note_key,'decision','approved','note','Nota sintética revisada'));
 if not exists(select 1 from public.external_fiscal_reviews where id=note_key and code_kind='CUDE' and original_review_id=review_key and status='approved') then raise exception 'note reference mismatch';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.external_fiscal_reviews where id=note_key) or exists(select 1 from public.fiscal_outage_cases where id=outage) or exists(select 1 from public.fiscal_issuer_identities where id=ident) then raise exception 'tenant leak';end if;
end $check$;
select 'PASS: external fiscal evidence, identity, independent reconciliation, original references and contingency transmission deadline' as result;
rollback;

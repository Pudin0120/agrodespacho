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
insert into public.evidence_files(id,organization_id,category,business_document_id,original_name,mime_type,byte_size,declared_sha256,captured_on,purpose,status,created_by,submitted_at,reviewed_by,reviewed_at,verified_at) values('91000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','invoice_original','d1000000-0000-4000-8000-000000000001','synthetic.pdf','application/pdf',100,repeat('3',64),'2024-12-02','Prueba de metadatos sin archivo real','approved','a1000000-0000-4000-8000-000000000001',now(),'a1000000-0000-4000-8000-000000000002',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:='a1000000-0000-4000-8000-000000000001';other uuid:='a1000000-0000-4000-8000-000000000003';req1 uuid:=gen_random_uuid();req2 uuid:=gen_random_uuid();req3 uuid:=gen_random_uuid();item_key uuid:=gen_random_uuid();target uuid:=gen_random_uuid();requests jsonb;result jsonb;
begin
 requests:=jsonb_build_array(jsonb_build_object('kind','delivery','req',req1,'item_id',item_key),jsonb_build_object('kind','dispatch','req',req2,'payload','{}'::jsonb),jsonb_build_object('kind','photo','req',req3,'dispatch_id',target,'category','delivery_proof','sha256',repeat('1',64),'size',100,'captured_on','2024-12-02'));
 result:=public.field_reconcile_batch(org,actor,requests);
 if result->>'version'<>'1' or jsonb_array_length(result->'results')<>3 or exists(select 1 from jsonb_array_elements(result->'results') x where x->>'status'<>'unknown') then raise exception 'unknown receipt batch mismatch';end if;
 if result->'results'->0->>'req'<>req1::text or result->'results'->2->>'kind'<>'photo' then raise exception 'receipt order mismatch';end if;
 begin perform public.field_reconcile_batch(org,other,requests);raise exception 'actor substitution accepted';exception when insufficient_privilege then null;end;
 begin perform public.field_reconcile_batch(org,actor,requests||jsonb_build_array(requests->0));raise exception 'duplicate receipt accepted';exception when sqlstate '22023' then null;end;
 result:=public.field_reconcile_batch(org,actor,jsonb_set(requests,'{2,size}','0'));
 if result->'results'->2->>'status'<>'invalid' or result->'results'->0->>'status'<>'unknown' then raise exception 'isolated malformed receipt mismatch';end if;
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin perform public.field_reconcile_batch(org,other,requests);raise exception 'cross-company reconciliation accepted';exception when insufficient_privilege then null;end;
end $check$;
select 'PASS: read-only field receipt batch, ordered response, invalid row isolation and actor/tenant guards' as result;
rollback;

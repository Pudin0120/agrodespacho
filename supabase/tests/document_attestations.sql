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
insert into auth.sessions(id,user_id,created_at,updated_at,aal) values
('a2000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000002',now(),now(),'aal2'),
('a2000000-0000-4000-8000-000000000003','a1000000-0000-4000-8000-000000000003',now(),now(),'aal2'),
('a2000000-0000-4000-8000-000000000004','a1000000-0000-4000-8000-000000000002',now(),now(),'aal1');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:='a1000000-0000-4000-8000-000000000001';signer uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';evidence uuid:='91000000-0000-4000-8000-000000000001';rid uuid;r jsonb;p jsonb;decision jsonb;req uuid:=gen_random_uuid();sign_req uuid:=gen_random_uuid();
begin
 p:=jsonb_build_object('evidence_id',evidence,'signer_id',signer,'purpose','acknowledge_receipt','days',3,'ocr_review_id',null);
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.request',p||jsonb_build_object('signer_id',actor));raise exception 'self assignment accepted';exception when insufficient_privilege then null;end;
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.request',p||jsonb_build_object('signer_id',outsider));raise exception 'cross organization signer accepted';exception when insufficient_privilege then null;end;
 r:=public.document_attestation_command(org,req,'attestation.request',p);rid:=(r->>'id')::uuid;
 if public.document_attestation_command(org,req,'attestation.request',p)<>r then raise exception 'request replay mismatch';end if;
 decision:=jsonb_build_object('id',rid,'evidence_sha256',repeat('3',64),'confirmation','ACEPTO EL DOCUMENTO');
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.sign',decision);raise exception 'requester signed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',signer::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',signer,'role','authenticated','aal','aal1','session_id','a2000000-0000-4000-8000-000000000002')::text,true);
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.sign',decision);raise exception 'aal1 accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',signer,'role','authenticated','aal','aal2','session_id','a2000000-0000-4000-8000-000000000004')::text,true);
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.sign',decision);raise exception 'non-AAL2 live session accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',signer,'role','authenticated','aal','aal2','session_id','a2000000-0000-4000-8000-000000000002')::text,true);
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.sign',decision||'{"confirmation":"NO"}');raise exception 'invalid statement accepted';exception when sqlstate '22023' then if sqlerrm<>'explicit document acceptance required' then raise;end if;end;
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.sign',decision||jsonb_build_object('evidence_sha256',repeat('b',64)));raise exception 'wrong evidence hash accepted';exception when sqlstate '22023' then if sqlerrm<>'explicit document acceptance required' then raise;end if;end;
 r:=public.document_attestation_command(org,sign_req,'attestation.sign',decision);
 if public.document_attestation_command(org,sign_req,'attestation.sign',decision)<>r then raise exception 'sign replay mismatch';end if;
 if not exists(select 1 from public.document_attestation_status where id=rid and status='signed' and signer_id=signer and envelope_integrity and length(signed_sha256)=64 and signed_payload->>'method'='authenticated_mfa_attestation' and signed_payload->'evidence'->>'sha256'=repeat('3',64)) then raise exception 'signed envelope mismatch';end if;
 begin perform public.document_attestation_command(org,gen_random_uuid(),'attestation.cancel',jsonb_build_object('id',rid,'note','No procede cancelar'));raise exception 'signed request cancelled';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated','aal','aal2','session_id','a2000000-0000-4000-8000-000000000003')::text,true);
 if exists(select 1 from public.document_attestation_status where id=rid) then raise exception 'tenant leak';end if;
end $check$;
select 'PASS: synthetic authenticated acceptance, MFA requirement, signer binding, replay and envelope integrity' as result;
rollback;

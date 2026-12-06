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
declare org uuid:='b1000000-0000-4000-8000-000000000001';reviewer uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';calc uuid:='f1000000-0000-4000-8000-000000000001';rid uuid;r jsonb;
begin
 if not exists(select 1 from public.integrity_findings where organization_id=org and check_kind='fiscal_calculation_hash' and source_id=calc) then raise exception 'tampered fixture hash not detected';end if;
 r:=public.integrity_command(org,gen_random_uuid(),'integrity.open',jsonb_build_object('check_kind','fiscal_calculation_hash','source_id',calc,'note','Huella sintética incorrecta'));rid:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.integrity_command(org,gen_random_uuid(),'integrity.resolve',jsonb_build_object('id',rid,'revision',1,'note','Intento sin corregir'));raise exception 'persistent finding closed';exception when sqlstate '22023' then if sqlerrm<>'integrity finding persists' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.integrity_findings where organization_id=org) or exists(select 1 from public.integrity_review_status where id=rid) or exists(select 1 from public.cross_module_followup where organization_id=org) then raise exception 'tenant leak';end if;
end $check$;
select 'PASS: cross-domain hash mismatch detected, independent closure blocked while mismatch persists, tenant isolation' as result;
rollback;

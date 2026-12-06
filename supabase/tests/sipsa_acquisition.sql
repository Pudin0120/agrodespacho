begin;
set local time zone 'America/Bogota';
insert into auth.users(id,email) values
('a1000000-0000-4000-8000-000000000001','sipsa-owner@example.invalid'),
('a1000000-0000-4000-8000-000000000002','sipsa-reviewer@example.invalid'),
('a1000000-0000-4000-8000-000000000003','sipsa-other@example.invalid');
insert into public.organizations(id,name) values
('b1000000-0000-4000-8000-000000000001','SIPSA test A'),('b1000000-0000-4000-8000-000000000002','SIPSA test B');
insert into public.memberships(organization_id,user_id,role) values
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','owner'),
('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','admin'),
('b1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000003','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:='a1000000-0000-4000-8000-000000000001';reviewer uuid:='a1000000-0000-4000-8000-000000000002';outsider uuid:='a1000000-0000-4000-8000-000000000003';profile_key uuid;acq uuid;first_batch uuid;second_batch uuid;rows_value jsonb;p jsonb;r jsonb;other jsonb;digest text:=repeat('a',64);
begin
 p:='{"name":"Perfil sintético","sheet_name":"Diario","header_row":2,"scope":"market","unit_evidence":"Unidad sintética COP/kg","columns":{"product_name":"Producto","market_name":"Mercado","min_cop_kg":"Mínimo","max_cop_kg":"Máximo","avg_cop_kg":"Promedio","unit":"@A1"}}';
 r:=public.sipsa_profile_command(org,gen_random_uuid(),'sipsa_profile.create',p);profile_key:=(r->>'id')::uuid;
 begin perform public.sipsa_profile_command(org,gen_random_uuid(),'sipsa_profile.review',jsonb_build_object('id',profile_key,'decision','approved','note','Revisión propia'));raise exception 'profile self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.sipsa_profile_command(org,gen_random_uuid(),'sipsa_profile.review',jsonb_build_object('id',profile_key,'decision','approved','note','Estructura sintética revisada'));
 select jsonb_agg(jsonb_build_object('product_code','P'||i,'product_name','Papa variedad '||i,'market_code','M1','market_name','Mercado sintético','price_date','2024-12-02','min_cop_kg','800.25','max_cop_kg','1200.75','avg_cop_kg','1000.50') order by i) into rows_value from generate_series(1,251)i;
 p:=jsonb_build_object('source_url','https://www.dane.gov.co/files/operaciones/SIPSA/anex-SIPSADiario-02dic2024.xlsx','publication_date','2024-12-02','source_sha256',digest,'source_bytes',50000,'archive_reference',digest||'.xlsx','rows',rows_value);
 begin perform public.sipsa_stage_acquisition(org,actor,profile_key,p);raise exception 'user directly staged acquisition';exception when insufficient_privilege then null;end;
 execute 'set local role service_role';perform set_config('request.jwt.claim.sub','',true);
 r:=public.sipsa_stage_acquisition(org,actor,profile_key,p);acq:=(r->>'id')::uuid;
 if r->>'state'<>'staged' or (r->>'batch_count')::int<>2 then raise exception 'batch count mismatch';end if;
 other:=public.sipsa_stage_acquisition(org,actor,profile_key,p);
 if other->>'state'<>'existing' or other->>'id'<>acq::text then raise exception 'acquisition replay mismatch';end if;
 begin perform public.sipsa_stage_acquisition(org,actor,profile_key,jsonb_set(p,'{rows,0,avg_cop_kg}','"1000.51"'));raise exception 'conflicting normalized content accepted';exception when unique_violation then null;end;
 begin perform public.sipsa_stage_acquisition(org,actor,profile_key,p||jsonb_build_object('source_sha256',repeat('b',64),'archive_reference',repeat('b',64)||'.xlsx','rows',rows_value||jsonb_build_array(rows_value->0)));raise exception 'duplicate row accepted';exception when unique_violation then null;end;
 begin perform public.sipsa_stage_acquisition(org,actor,profile_key,jsonb_set(p||jsonb_build_object('source_sha256',repeat('c',64),'archive_reference',repeat('c',64)||'.xlsx'),'{rows,250,avg_cop_kg}','"99999"'));raise exception 'invalid last part accepted';exception when check_violation then null;end;
 if exists(select 1 from public.sipsa_acquisitions where organization_id=org and source_sha256=repeat('c',64)) then raise exception 'partial invalid acquisition persisted';end if;
 execute 'set local role authenticated';perform set_config('request.jwt.claim.sub',reviewer::text,true);
 select import_id into strict first_batch from public.sipsa_acquisition_batches where organization_id=org and acquisition_id=acq and part_no=1;
 select import_id into strict second_batch from public.sipsa_acquisition_batches where organization_id=org and acquisition_id=acq and part_no=2;
 if exists(select 1 from public.sipsa_latest where organization_id=org) then raise exception 'draft observations visible';end if;
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',first_batch,'reason','Primera parte sintética revisada'));
 if exists(select 1 from public.sipsa_latest where organization_id=org) then raise exception 'partial acquisition published';end if;
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',second_batch,'reason','Segunda parte sintética revisada'));
 if (select count(*) from public.sipsa_latest where organization_id=org)<>251 then raise exception 'fully reviewed acquisition not published';end if;
 if not exists(select 1 from public.sipsa_acquisition_freshness where organization_id=org and latest_reviewed_date='2024-12-02' and acquisitions_pending=0) then raise exception 'freshness mismatch';end if;
 -- Official revision drops one observation: previous approved snapshot remains active until the new one is fully approved.
 execute 'set local role service_role';perform set_config('request.jwt.claim.sub','',true);
 other:=public.sipsa_stage_acquisition(org,actor,profile_key,p||jsonb_build_object('source_sha256',repeat('d',64),'archive_reference',repeat('d',64)||'.xlsx','rows',jsonb_build_array(rows_value->0)));
 execute 'set local role authenticated';perform set_config('request.jwt.claim.sub',reviewer::text,true);
 if (select count(*) from public.sipsa_latest where organization_id=org)<>251 then raise exception 'unreviewed correction displaced approved data';end if;
 select import_id into strict first_batch from public.sipsa_acquisition_batches where organization_id=org and acquisition_id=(other->>'id')::uuid;
 perform public.sipsa_command(org,gen_random_uuid(),'sipsa.approve',jsonb_build_object('id',first_batch,'reason','Anexo corregido sintético revisado'));
 if (select count(*) from public.sipsa_latest where organization_id=org)<>1 then raise exception 'obsolete rows mixed with corrected source';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.sipsa_acquisitions where id=acq) or exists(select 1 from public.sipsa_acquisition_batches where acquisition_id=acq) then raise exception 'tenant isolation failed';end if;
end $check$;
select 'PASS: reviewed profiles, worker scope, atomic multi-batch staging, replay, publication guard, corrected snapshot and tenant isolation' as result;
rollback;

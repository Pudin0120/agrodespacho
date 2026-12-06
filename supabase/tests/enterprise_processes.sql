begin;
insert into auth.users(id,email) values ('a6000000-0000-4000-8000-000000000001','workflow-owner@example.invalid'),('a6000000-0000-4000-8000-000000000002','workflow-accountant@example.invalid'),('a6000000-0000-4000-8000-000000000003','workflow-outsider@example.invalid');
insert into public.organizations(id,name) values ('b6000000-0000-4000-8000-000000000001','Workflow fixture A'),('b6000000-0000-4000-8000-000000000002','Workflow fixture B');
insert into public.memberships(organization_id,user_id,role) values ('b6000000-0000-4000-8000-000000000001','a6000000-0000-4000-8000-000000000001','owner'),('b6000000-0000-4000-8000-000000000001','a6000000-0000-4000-8000-000000000002','accountant'),('b6000000-0000-4000-8000-000000000002','a6000000-0000-4000-8000-000000000003','owner');
insert into public.branches(id,organization_id,name) values('c6000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','Bodega de prueba');
insert into public.parties(id,organization_id,display_name,person_type) values('d6000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','Conductor ficticio','natural');
insert into public.party_roles(organization_id,party_id,role) values('b6000000-0000-4000-8000-000000000001','d6000000-0000-4000-8000-000000000001','driver');
insert into public.driver_profiles(organization_id,party_id,license_category) values('b6000000-0000-4000-8000-000000000001','d6000000-0000-4000-8000-000000000001','C2');
insert into public.vehicles(id,organization_id,plate,vehicle_type,capacity_kg) values('e6000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','WFT123','Camión',5000);
select set_config('request.jwt.claim.sub','a6000000-0000-4000-8000-000000000001',true);
insert into public.dispatches(id,organization_id,branch_id,driver_id,vehicle_id,driver_name_snapshot,vehicle_plate_snapshot,capacity_kg_snapshot,scheduled_date,reference,created_by) values ('f6000000-0000-4000-8000-000000000001','b6000000-0000-4000-8000-000000000001','c6000000-0000-4000-8000-000000000001','d6000000-0000-4000-8000-000000000001','e6000000-0000-4000-8000-000000000001','Conductor ficticio','WFT123',5000,current_date-3,'WFT-001','a6000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','a6000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b6000000-0000-4000-8000-000000000001';owner_id uuid:='a6000000-0000-4000-8000-000000000001';accountant uuid:='a6000000-0000-4000-8000-000000000002';outsider uuid:='a6000000-0000-4000-8000-000000000003';r jsonb;process_key uuid;rule_key uuid;task_key uuid;template_key uuid;req uuid:=gen_random_uuid();p jsonb;definition jsonb:='[{"title":"Verificar despacho","depends_on":[],"requires_review":true},{"title":"Registrar seguimiento","depends_on":[1],"requires_review":false}]';
begin
 begin
 perform public.workflow_process_command(org,gen_random_uuid(),'process.publish',jsonb_build_object('rule_kind','dispatch_overdue','title','Inválido','expected_version',0,'definition','[{"title":"Ciclo inválido","depends_on":[1],"requires_review":false}]'::jsonb));
 raise exception 'cyclic dependency accepted';
 exception when sqlstate '22023' then null;end;
 p:=jsonb_build_object('rule_kind','dispatch_overdue','title','Seguimiento de despachos','expected_version',0,'definition',definition);
 r:=public.workflow_process_command(org,req,'process.publish',p);
 template_key:=(r->>'id')::uuid;
 if public.workflow_process_command(org,req,'process.publish',p)<>r then raise exception 'publish idempotency failed';end if;
 r:=public.automation_command(org,gen_random_uuid(),'automation.configure','{"kind":"dispatch_overdue","revision":0,"enabled":true,"interval_minutes":15,"threshold_days":0}');
 rule_key:=(r->>'id')::uuid;
 r:=public.automation_command(org,gen_random_uuid(),'automation.run',jsonb_build_object('id',rule_key,'revision',1));
 if r->>'status'<>'success' or (r->>'opened')::int<>1 then raise exception 'automation failed: %',r;end if;
 select id,task_id into strict process_key,task_key from public.workflow_processes where organization_id=org and template_id=template_key;
 if (select count(*) from public.workflow_process_steps where process_id=process_key)<>2 then raise exception 'snapshot missing';end if;
 begin
 perform public.workflow_process_command(org,gen_random_uuid(),'process.assign',jsonb_build_object('id',process_key,'position',2,'revision',1,'assignee',accountant,'note','Intento prematuro'));
 raise exception 'dependency bypassed';
 exception when sqlstate '22023' then null;end;
 perform public.workflow_process_command(org,gen_random_uuid(),'process.assign',jsonb_build_object('id',process_key,'position',1,'revision',1,'assignee',owner_id,'note','Asignación de control'));
 perform public.workflow_process_command(org,gen_random_uuid(),'process.submit',jsonb_build_object('id',process_key,'position',1,'revision',2,'note','Verificación realizada'));
 begin
 perform public.workflow_process_command(org,gen_random_uuid(),'process.review',jsonb_build_object('id',process_key,'position',1,'revision',3,'decision','approve','note','Autoaprobación'));
 raise exception 'self approval accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',accountant::text,true);
 begin
 perform public.workflow_process_command(org,gen_random_uuid(),'process.review',jsonb_build_object('id',process_key,'position',1,'revision',3,'decision','approve','note','Sin autorización'));
 raise exception 'accountant approval accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 if exists(select 1 from public.workflow_processes where organization_id=org) or exists(select 1 from public.workflow_process_steps where organization_id=org) then raise exception 'cross-tenant access';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.workflow_process_command(org,gen_random_uuid(),'process.publish',jsonb_build_object('rule_kind','dispatch_overdue','title','Nueva versión','expected_version',1,'definition','[{"title":"Nuevo control","depends_on":[],"requires_review":false}]'::jsonb));
 if not exists(select 1 from public.workflow_processes where id=process_key and template_id=template_key) or (select count(*) from public.workflow_process_steps where process_id=process_key)<>2 then raise exception 'old process mutated';end if;
end $check$;
reset role;
update public.memberships set role='admin' where user_id='a6000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','a6000000-0000-4000-8000-000000000002',true);
do $check$
declare org uuid:='b6000000-0000-4000-8000-000000000001';reviewer uuid:='a6000000-0000-4000-8000-000000000002';owner_id uuid:='a6000000-0000-4000-8000-000000000001';process_key uuid;task_key uuid;
begin
 select id,task_id into strict process_key,task_key from public.workflow_processes where organization_id=org;
 perform public.workflow_process_command(org,gen_random_uuid(),'process.review',jsonb_build_object('id',process_key,'position',1,'revision',3,'decision','reject','note','Corregir información'));
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.workflow_process_command(org,gen_random_uuid(),'process.submit',jsonb_build_object('id',process_key,'position',1,'revision',4,'note','Información corregida'));
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.workflow_process_command(org,gen_random_uuid(),'process.review',jsonb_build_object('id',process_key,'position',1,'revision',5,'decision','approve','note','Revisión conforme'));
 perform public.workflow_process_command(org,gen_random_uuid(),'process.assign',jsonb_build_object('id',process_key,'position',2,'revision',1,'assignee',reviewer,'note','Seguimiento posterior'));
 perform public.workflow_process_command(org,gen_random_uuid(),'process.submit',jsonb_build_object('id',process_key,'position',2,'revision',2,'note','Seguimiento registrado'));
 if not exists(select 1 from public.workflow_processes where id=process_key and status='completed') then raise exception 'process not completed';end if;
 if not exists(select 1 from public.workflow_tasks where id=task_key and status='open') then raise exception 'source incorrectly changed';end if;
 if not exists(select 1 from public.workflow_process_events where process_id=process_key and event_kind='rejected') then raise exception 'review history missing';end if;
end $check$;
reset role;
select 'PASS: versioned workflow, dependencies, independent review, tenant isolation and source integrity' as result;
rollback;
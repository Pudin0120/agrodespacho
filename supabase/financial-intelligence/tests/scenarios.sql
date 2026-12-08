-- Run only against development/test. All fixtures rolled back.
begin;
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
insert into auth.users(id,email) values ('a1000000-0000-4000-8000-000000000005','erp-admin@example.invalid');
insert into public.memberships(organization_id,user_id,role) values ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000005','admin');
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);

do $check$
declare org uuid:='b1000000-0000-4000-8000-000000000001';actor uuid:=auth.uid();reviewer uuid:='a1000000-0000-4000-8000-000000000004';
 past date:=(date_trunc('month',current_date)-interval '1 month')::date; opening date:=date_trunc('month',current_date)::date;
 period_value uuid;asset_key uuid;equity_key uuid;r jsonb;v uuid;req uuid:=gen_random_uuid();p jsonb;version1 uuid;sid uuid;rid uuid;rid2 uuid;events jsonb;ev jsonb;payload jsonb;before_count bigint;first_revision jsonb;latest_revision jsonb;linked_source jsonb;linked_revision uuid;detached_revision uuid;manager uuid:='a1000000-0000-4000-8000-000000000005';budget_a uuid;budget_b uuid;budget_c uuid;budget_d uuid;budget_e uuid;budget_req uuid:=gen_random_uuid();budget_payload jsonb;budget_result jsonb;new_revision uuid;
begin
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.period',jsonb_build_object('month_start',past));period_value:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"1105","name":"Efectivo de prueba","account_class":"asset","normal_side":"debit","is_postable":true}');asset_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.account','{"code":"3101","name":"Capital de prueba","account_class":"equity","normal_side":"credit","is_postable":true}');equity_key:=(r->>'id')::uuid;
 r:=public.ledger_command(org,gen_random_uuid(),'ledger.manual',jsonb_build_object('business_date',past,'description','Capital inicial','lines',jsonb_build_array(jsonb_build_object('account_id',asset_key,'debit','150.25'),jsonb_build_object('account_id',equity_key,'credit','150.25'))));v:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);perform public.ledger_command(org,gen_random_uuid(),'ledger.post',jsonb_build_object('id',v));
 perform set_config('request.jwt.claim.sub',actor::text,true);perform public.ledger_command(org,gen_random_uuid(),'ledger.close',jsonb_build_object('id',period_value,'reason','Cierre revisado'));
 r:=public.fi_classification_command(org,gen_random_uuid(),'fi.classification.create',jsonb_build_object('period_id',period_value,'note','Clasificación inicial','mappings',jsonb_build_array(jsonb_build_object('account_id',asset_key,'bucket','cash'),jsonb_build_object('account_id',equity_key,'bucket','contributed_capital'))));version1:=(r->>'id')::uuid;
 ev:=jsonb_build_object('id','ABCDEFAB-0000-4000-8000-000000000001','business_date',opening,'sequence',2,'kind','capital_contribution','description','Capital estimado','payload',jsonb_build_object('amount','100.25'));
 events:=jsonb_build_array(ev,ev||jsonb_build_object('id',gen_random_uuid(),'sequence',1,'kind','sale','payload',jsonb_build_object('revenue_bucket','agricultural_sales','payment_bucket','trade_receivables','net_amount','20.01','output_tax','0')));
 p:=jsonb_build_object('classification_version_id',version1,'title','Escenario de prueba','note','Hipótesis iniciales','months',12,'events',events);
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.create',p);raise exception 'draft classification accepted';exception when no_data_found then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 perform public.fi_classification_command(org,gen_random_uuid(),'fi.classification.review',jsonb_build_object('id',version1,'decision','approved','note','Revisión independiente'));
 perform set_config('request.jwt.claim.sub',actor::text,true);
 select count(*) into before_count from public.ledger_vouchers where organization_id=org;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.create',p||jsonb_build_object('events',jsonb_build_array(ev,ev)));raise exception 'duplicate accepted';exception when invalid_parameter_value then null;end;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.create',p||jsonb_build_object('events',jsonb_build_array(ev||jsonb_build_object('payload',jsonb_build_object('amount',100)))));raise exception 'numeric float input accepted';exception when invalid_parameter_value then null;end;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.create',p||jsonb_build_object('events',jsonb_build_array(ev||jsonb_build_object('business_date',past))));raise exception 'outside horizon accepted';exception when invalid_parameter_value then null;end;
 payload:=jsonb_build_object('cash_flow','operating','lines',jsonb_build_array(jsonb_build_object('bucket','cash','debit','5','credit','0'),jsonb_build_object('bucket','agricultural_sales','debit','0','credit','4')));
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.create',p||jsonb_build_object('events',jsonb_build_array(ev||jsonb_build_object('kind','manual','payload',payload))));raise exception 'unbalanced manual accepted';exception when invalid_parameter_value then null;end;
 r:=public.fi_scenario_command(org,req,'fi.scenario.create',p);sid:=(r->>'scenario_id')::uuid;rid:=(r->>'id')::uuid;
 if public.fi_scenario_command(org,req,'fi.scenario.create',p) is distinct from r then raise exception 'idempotency failed';end if;
 if public.command_receipt(org,req,'fi.scenario.create',p)->>'result_id'<>rid::text then raise exception 'receipt missing';end if;
 if not exists(select 1 from public.fi_scenario_revisions sr where sr.id=rid and sr.events->0->>'sequence'='1' and sr.events->1->>'id'='abcdefab-0000-4000-8000-000000000001' and sr.input_sha256=encode(sha256(convert_to(jsonb_build_object('engine_version',1,'classification_version_id',version1,'months',12,'events',sr.events)::text,'UTF8')),'hex')) then raise exception 'canonical persistence failed';end if;
 first_revision:=public.fi_read_scenario_revision(org,sid,rid);
 if first_revision is null or first_revision->>'revision_id'<>rid::text or first_revision->>'classification_version_id'<>version1::text or first_revision->>'period_id'<>period_value::text or first_revision->>'status'<>'saved_inputs' then raise exception 'saved revision envelope incorrect';end if;
 p:=jsonb_build_object('scenario_id',sid,'expected_revision_id',rid,'title','Escenario revisado','note','Segunda hipótesis','months',6,'events','[]'::jsonb);
 r:=public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p);rid2:=(r->>'id')::uuid;
 if not exists(select 1 from public.fi_scenario_heads where scenario_id=sid and revision_id=rid2 and revision=2 and event_count=0) then raise exception 'head not advanced';end if;
 latest_revision:=public.fi_read_scenario_revision(org,sid);
 if latest_revision->>'revision_id'<>rid2::text or latest_revision->>'parent_revision_id'<>rid::text or latest_revision->>'input_sha256'=first_revision->>'input_sha256' then raise exception 'revision digest or lineage incorrect';end if;
 if public.fi_read_scenario_revision(org,sid,rid) is distinct from first_revision then raise exception 'historical envelope mutated';end if;
 if public.fi_read_scenario_revision(org,sid,gen_random_uuid()) is not null then raise exception 'unknown revision substituted';end if;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p);raise exception 'stale revision accepted';exception when serialization_failure then null;end;
 if not exists(select 1 from public.fi_scenario_revisions sr where sr.id=rid and jsonb_array_length(sr.events)=2) then raise exception 'history mutated';end if;
 begin update public.fi_scenario_revisions set title='Mutated' where id=rid;raise exception 'direct write accepted';exception when insufficient_privilege then null;end;
 linked_source:=jsonb_build_object('compiler_version',1,'plan',jsonb_build_object('id','10000000-0000-4000-8000-000000000000','organization_id',org,'classification_version_id',version1,'months',6,'sales',jsonb_build_array(jsonb_build_object('id','10000000-0000-4000-8000-000000000007','label','Venta de prueba','date',opening,'quantity','1','unit_price','1.00','unit_cost','0','revenue_bucket','agricultural_sales','output_tax_bps',0,'collection_terms',jsonb_build_array(jsonb_build_object('lag_days',0,'share_bps',10000)))),'purchases','[]'::jsonb,'expenses','[]'::jsonb,'opening_settlements','[]'::jsonb));
 p:=jsonb_build_object('scenario_id',sid,'expected_revision_id',rid2,'title','Fuente guardada','note','Hipótesis conservadas','months',6,'events',jsonb_build_array(jsonb_build_object('id','10000000-0000-4000-8000-000000000001','business_date',opening,'sequence',1,'kind','sale','description','Venta de prueba | sale | 10000000-0000-4000-8000-000000000007','payload',jsonb_build_object('revenue_bucket','agricultural_sales','payment_bucket','trade_receivables','net_amount','1.00','output_tax','0.00')),jsonb_build_object('id','10000000-0000-4000-8000-000000000002','business_date',opening,'sequence',2,'kind','collection','description','Venta de prueba | collection | 10000000-0000-4000-8000-000000000007','payload',jsonb_build_object('amount','1.00'))),'operating_source',linked_source);
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p||jsonb_build_object('operating_source',linked_source||jsonb_build_object('compiler_version',2)));raise exception 'unknown compiler accepted';exception when invalid_parameter_value then null;end;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p||jsonb_build_object('events','[]'::jsonb));raise exception 'missing generated movements accepted';exception when invalid_parameter_value then null;end;
 r:=public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p);linked_revision:=(r->>'id')::uuid;
 if public.fi_read_scenario_revision(org,sid,linked_revision)->'operating_source' is distinct from linked_source then raise exception 'source not retained';end if;
 p:=p||jsonb_build_object('expected_revision_id',linked_revision);
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p-'operating_source');raise exception 'silent source loss';exception when invalid_parameter_value then null;end;
 r:=public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p||jsonb_build_object('operating_source',null));detached_revision:=(r->>'id')::uuid;
 if public.fi_read_scenario_revision(org,sid,detached_revision)->'operating_source' is distinct from 'null'::jsonb or public.fi_read_scenario_revision(org,sid,linked_revision)->'operating_source' is distinct from linked_source then raise exception 'source lineage mutated';end if;
 -- Formal approval is independent of the scenario editor and does not post to the ledger.
 budget_payload:=jsonb_build_object('scenario_id',sid,'scenario_revision_id',rid2,'replaces_budget_id',null,'title','Presupuesto inicial','note','Presupuesto de referencia');
 budget_result:=public.fi_budget_command(org,budget_req,'fi.budget.propose',budget_payload);budget_a:=(budget_result->>'id')::uuid;
 if public.fi_budget_command(org,budget_req,'fi.budget.propose',budget_payload) is distinct from budget_result then raise exception 'budget idempotency failed';end if;
 if not exists(select 1 from public.fi_budget_status where id=budget_a and status='pending' and scenario_revision_id=rid2 and start_month=opening and end_month_exclusive=(opening+interval '6 months')::date) then raise exception 'budget proposal pin failed';end if;
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_a,'decision','approved','note','Self approval'));raise exception 'self approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_a,'decision','approved','note','Accountant approval'));raise exception 'nonmanagement approval accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',manager::text,true);
 perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_a,'decision','approved','note','Independent management approval'));
 if not exists(select 1 from public.fi_budget_status where id=budget_a and status='approved' and decided_by=manager) then raise exception 'approval missing';end if;
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_a,'decision','rejected','note','Repeat decision'));raise exception 'decision overwritten';exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 budget_payload:=budget_payload||jsonb_build_object('scenario_revision_id',detached_revision);
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.propose',budget_payload);raise exception 'overlap accepted';exception when serialization_failure then null;end;
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.propose',budget_payload||jsonb_build_object('scenario_revision_id',rid,'replaces_budget_id',budget_a));raise exception 'unequal horizon replacement accepted';exception when invalid_parameter_value then null;end;
 budget_payload:=budget_payload||jsonb_build_object('replaces_budget_id',budget_a,'title','Presupuesto ajustado');
 budget_b:=(public.fi_budget_command(org,gen_random_uuid(),'fi.budget.propose',budget_payload)->>'id')::uuid;
 new_revision:=(public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',jsonb_build_object('scenario_id',sid,'expected_revision_id',detached_revision,'title','Escenario alternativo','note','Otra revisión posible','months',6,'events','[]'::jsonb))->>'id')::uuid;
 budget_c:=(public.fi_budget_command(org,gen_random_uuid(),'fi.budget.propose',budget_payload||jsonb_build_object('scenario_revision_id',new_revision))->>'id')::uuid;
 if not exists(select 1 from public.fi_budget_status where id=budget_a and status='approved') then raise exception 'pending replacement changed active budget';end if;
 perform set_config('request.jwt.claim.sub',manager::text,true);
 perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_b,'decision','approved','note','Approve replacement'));
 if not exists(select 1 from public.fi_budget_status where id=budget_a and status='superseded' and replaced_by_budget_id=budget_b) or not exists(select 1 from public.fi_budget_status where id=budget_b and status='approved') then raise exception 'replacement lineage failed';end if;
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_c,'decision','approved','note','Stale replacement'));raise exception 'stale replacement approved';exception when serialization_failure then null;end;
 perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_c,'decision','rejected','note','Stale replacement rejected'));
 if not exists(select 1 from public.fi_budget_status where id=budget_c and status='rejected') then raise exception 'rejection missing';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 begin update public.fi_budget_proposals set title='Changed' where id=budget_a;raise exception 'direct budget write accepted';exception when insufficient_privilege then null;end;
 if (select count(*) from public.ledger_vouchers where organization_id=org)<>before_count then raise exception 'official ledger modified';end if;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.fi_scenario_heads where organization_id=org) or exists(select 1 from public.fi_budget_status where organization_id=org) then raise exception 'logistics leak';end if;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p);raise exception 'unauthorized revise';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
 if exists(select 1 from public.fi_scenario_revisions where organization_id=org) or exists(select 1 from public.fi_budget_status where organization_id=org) then raise exception 'tenant leak';end if;
 begin perform public.fi_budget_command(org,gen_random_uuid(),'fi.budget.decide',jsonb_build_object('id',budget_a,'decision','rejected','note','Cross tenant'));raise exception 'cross tenant budget write';exception when insufficient_privilege then null;end;
 begin perform public.fi_read_scenario_revision(org,sid,rid);raise exception 'cross tenant replay';exception when insufficient_privilege then null;end;
 begin perform public.fi_scenario_command(org,gen_random_uuid(),'fi.scenario.revise',p);raise exception 'cross tenant revise';exception when insufficient_privilege then null;end;
end $check$;
reset role;
rollback;

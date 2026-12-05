begin;
set local time zone 'America/Bogota';
insert into auth.users(id,email,email_confirmed_at) values
('a5000000-0000-4000-8000-000000000001','owner@example.invalid',now()),
('a5000000-0000-4000-8000-000000000002','admin@example.invalid',now()),
('a5000000-0000-4000-8000-000000000003','invite@example.invalid',now()),
('a5000000-0000-4000-8000-000000000004','other@example.invalid',now()),
('a5000000-0000-4000-8000-000000000005','unverified@example.invalid',null);
insert into public.organizations(id,name) values ('b5000000-0000-4000-8000-000000000001','Test org'),('b5000000-0000-4000-8000-000000000002','Other org');
insert into public.memberships(organization_id,user_id,role) values
('b5000000-0000-4000-8000-000000000001','a5000000-0000-4000-8000-000000000001','owner'),
('b5000000-0000-4000-8000-000000000001','a5000000-0000-4000-8000-000000000002','admin'),
('b5000000-0000-4000-8000-000000000002','a5000000-0000-4000-8000-000000000004','owner');
insert into public.organization_invitations(organization_id,email,role,token_digest,created_by,created_at,expires_at) values
('b5000000-0000-4000-8000-000000000001','invite@example.invalid','viewer',encode(sha256(convert_to(repeat('c',64),'UTF8')),'hex'),'a5000000-0000-4000-8000-000000000001',now()-interval '3 days',now()-interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000002',true);
do $$
declare org uuid:='b5000000-0000-4000-8000-000000000001'; owner_id uuid:='a5000000-0000-4000-8000-000000000001'; admin_id uuid:='a5000000-0000-4000-8000-000000000002'; invitee uuid:='a5000000-0000-4000-8000-000000000003'; token text:=repeat('a',64); r jsonb; p jsonb; k uuid:=gen_random_uuid(); bid uuid; iid uuid; failed boolean; n integer;
begin
 p:=jsonb_build_object('email','invite@example.invalid','role','logistics','token_digest',encode(sha256(convert_to(token,'UTF8')),'hex'));
 failed:=false;begin perform public.admin_command(org,gen_random_uuid(),'invite.create',p||'{"role":"admin"}');exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL admin invitation escalation';end if;
 r:=public.admin_command(org,k,'invite.create',p);iid:=(r->>'id')::uuid;
 if public.admin_command(org,k,'invite.create',p) is distinct from r then raise exception 'FAIL invitation idempotency';end if;
 if has_column_privilege('authenticated','public.organization_invitations','token_digest','SELECT') then raise exception 'FAIL invitation digest exposure';end if;
 failed:=false;begin perform public.admin_command(org,gen_random_uuid(),'member.change',jsonb_build_object('user_id',owner_id,'role','viewer','active',false));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL owner removal';end if;
 perform set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000004',true);
 failed:=false;begin perform public.accept_invitation(token);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL wrong account';end if;
 if exists(select 1 from public.organization_invitations where organization_id=org) then raise exception 'FAIL tenant invitation leak';end if;
 perform set_config('request.jwt.claim.sub',invitee::text,true);
 failed:=false;begin perform public.accept_invitation(repeat('c',64));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL expired invitation';end if;
 r:=public.accept_invitation(token);
 if r->>'id'<>org::text or not exists(select 1 from public.memberships where organization_id=org and user_id=invitee and role='logistics' and active) then raise exception 'FAIL invite acceptance';end if;
 if public.accept_invitation(token) is distinct from r then raise exception 'FAIL accepted retry';end if;
 failed:=false;begin perform public.admin_overview(org);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL admin overview access';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.admin_command(org,gen_random_uuid(),'member.change',jsonb_build_object('user_id',invitee,'role','logistics','active',false));
 perform set_config('request.jwt.claim.sub',invitee::text,true);
 failed:=false;begin perform public.accept_invitation(token);exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL invitation resurrects membership';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 failed:=false;begin perform public.admin_command(org,gen_random_uuid(),'member.change',jsonb_build_object('user_id',owner_id,'role','viewer','active',false));exception when invalid_parameter_value then failed:=true;end;if not failed then raise exception 'FAIL self change';end if;
 perform public.admin_command(org,gen_random_uuid(),'member.change',jsonb_build_object('user_id',admin_id,'role','owner','active',true));
 perform public.admin_command(org,gen_random_uuid(),'organization.rename','{"name":"Nueva empresa ficticia"}');
 perform public.admin_command(org,gen_random_uuid(),'preferences.set','{"low_stock_kg":"250","overdue_alert_days":15}');
 for n in 1..10 loop
 r:=public.admin_command(org,gen_random_uuid(),'branch.create',jsonb_build_object('name','Bodega '||n));bid:=(r->>'id')::uuid;
 end loop;
 failed:=false;begin perform public.admin_command(org,gen_random_uuid(),'branch.create','{"name":"Exceso"}');exception when raise_exception then if sqlerrm='active branch quota reached' then failed:=true;else raise;end if;end;if not failed then raise exception 'FAIL branch quota';end if;
 perform public.treasury_command(org,gen_random_uuid(),'cash.create',jsonb_build_object('name','Caja prueba','account_kind','cash','branch_id',bid));
 failed:=false;begin perform public.admin_command(org,gen_random_uuid(),'branch.change',jsonb_build_object('id',bid,'name','Bodega 10','active',false));exception when raise_exception then if sqlerrm='branch has active operations' then failed:=true;else raise;end if;end;if not failed then raise exception 'FAIL active branch deactivation';end if;
 select id into strict bid from public.branches where organization_id=org and name='Bodega 9';
 perform public.admin_command(org,gen_random_uuid(),'branch.change',jsonb_build_object('id',bid,'name','Bodega 9','active',false));
 perform public.admin_command(org,gen_random_uuid(),'branch.create','{"name":"Reemplazo"}');
 r:=public.admin_overview(org);
 if (r->>'active_members')::int<>2 or (r->>'active_branches')::int<>10 or (r->>'low_stock_kg')::numeric<>250 or (r->>'overdue_alert_days')::int<>15 or (r->>'pending_invitations')::int<>0 then raise exception 'FAIL overview %',r;end if;
 if not exists(select 1 from public.audit_events where organization_id=org and entity='memberships' and operation='UPDATE') then raise exception 'FAIL audit';end if;
 p:=jsonb_build_object('email','unverified@example.invalid','role','viewer','token_digest',encode(sha256(convert_to(repeat('b',64),'UTF8')),'hex'));
 r:=public.admin_command(org,gen_random_uuid(),'invite.create',p);iid:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000005',true);
 failed:=false;begin perform public.accept_invitation(repeat('b',64));exception when insufficient_privilege then failed:=true;end;if not failed then raise exception 'FAIL unverified email';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.admin_command(org,gen_random_uuid(),'invite.revoke',jsonb_build_object('id',iid));
 if not exists(select 1 from public.organization_invitations where id=iid and status='revoked') then raise exception 'FAIL revoke';end if;
end $$;
reset role;
select 'PASS: verified invitations, wrong account, replay, privilege boundaries, member suspension, expired invitation, branch quotas and operational guard, organization preferences and audit' as result;
rollback;
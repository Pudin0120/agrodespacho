begin;
insert into auth.users(id,email) values ('a7000000-0000-4000-8000-000000000001','receipt-owner@example.invalid'),('a7000000-0000-4000-8000-000000000002','receipt-admin@example.invalid'),('a7000000-0000-4000-8000-000000000003','receipt-outsider@example.invalid');
insert into public.organizations(id,name) values ('b7000000-0000-4000-8000-000000000001','Receipt fixture A'),('b7000000-0000-4000-8000-000000000002','Receipt fixture B');
insert into public.memberships(organization_id,user_id,role) values ('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000001','owner'),('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000002','admin'),('b7000000-0000-4000-8000-000000000002','a7000000-0000-4000-8000-000000000003','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','a7000000-0000-4000-8000-000000000001',true);
do $check$
declare org uuid:='b7000000-0000-4000-8000-000000000001';owner_id uuid:='a7000000-0000-4000-8000-000000000001';admin_id uuid:='a7000000-0000-4000-8000-000000000002';outsider uuid:='a7000000-0000-4000-8000-000000000003';req uuid:=gen_random_uuid();p jsonb:='{"kind":"dispatch_overdue","revision":0,"enabled":false,"interval_minutes":15,"threshold_days":0}';r jsonb;c jsonb;
begin
 if public.command_receipt(org,req)->>'status'<>'not_confirmed' then raise exception 'missing command wrongly confirmed';end if;
 r:=public.automation_command(org,req,'automation.configure',p);
 c:=public.command_receipt(org,req,'automation.configure',p);
 if c->>'status'<>'confirmed' or c->>'result_id'<>r->>'id' or c->>'request_id'<>req::text or c ? 'payload' or c ? 'result' then raise exception 'receipt invalid: %',c;end if;
 if public.command_receipt(org,req,'automation.configure',p||'{"enabled":true}'::jsonb)->>'status'<>'conflict' then raise exception 'payload mismatch accepted';end if;
 if public.command_receipt(org,req,'automation.run',p)->>'status'<>'conflict' then raise exception 'action mismatch accepted';end if;
 if public.command_receipt(org,req)->>'status'<>'confirmed' then raise exception 'manual lookup failed';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 if public.command_receipt(org,req)->>'status'<>'not_confirmed' then raise exception 'same tenant actor leak';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.command_receipt(org,req);raise exception 'cross tenant receipt exposed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
end $check$;
reset role;
select 'PASS: command receipt exact payload, actor ownership, tenant isolation and non-disclosure' as result;
rollback;
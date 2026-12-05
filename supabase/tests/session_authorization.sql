begin;
insert into auth.users(id,email) values ('a8000000-0000-4000-8000-000000000001','session-a@example.invalid'),('a8000000-0000-4000-8000-000000000002','session-b@example.invalid');
insert into public.organizations(id,name) values ('b8000000-0000-4000-8000-000000000001','Session fixture');
insert into public.memberships(organization_id,user_id,role) values ('b8000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000001','owner');
insert into auth.sessions(id,user_id,created_at,updated_at,not_after,user_agent) values
('c8000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000001',now(),now(),null,'CI current'),
('c8000000-0000-4000-8000-000000000002','a8000000-0000-4000-8000-000000000001',now(),now(),null,'CI second'),
('c8000000-0000-4000-8000-000000000003','a8000000-0000-4000-8000-000000000002',now(),now(),null,'CI unrelated'),
('c8000000-0000-4000-8000-000000000004','a8000000-0000-4000-8000-000000000001',now(),now(),now()-interval '1 minute','CI expired');
set local role authenticated;
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"c8000000-0000-4000-8000-000000000001"}',true);
do $$ declare r jsonb; denied boolean;begin
 if not private.has_role('b8000000-0000-4000-8000-000000000001',array['owner']) then raise exception 'FAIL active session';end if;
 r:=public.account_sessions();
 if (r->>'count')::int<>2 or (r->'sessions'->0->>'current')::boolean is not true or r::text like '%CI unrelated%' or r::text like '%CI expired%' or r::text like '%c8000000%' then raise exception 'FAIL session metadata isolation';end if;
 perform set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"c8000000-0000-4000-8000-000000000003"}',true);
 if private.live_session() then raise exception 'FAIL foreign session id';end if;
 perform set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"c8000000-0000-4000-8000-000000000004"}',true);
 if private.live_session() then raise exception 'FAIL expired session';end if;
 perform set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
 if private.live_session() then raise exception 'FAIL missing session claim';end if;
 perform set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"invalid"}',true);
 if private.live_session() then raise exception 'FAIL malformed session claim';end if;
 perform set_config('request.jwt.claims','{"sub":"a8000000-0000-4000-8000-000000000001","role":"authenticated","session_id":"c8000000-0000-4000-8000-000000000001"}',true);
end $$;
reset role;
delete from auth.sessions where id='c8000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ declare denied boolean:=false;begin
 if private.live_session() or private.has_role('b8000000-0000-4000-8000-000000000001',array['owner']) then raise exception 'FAIL revoked JWT';end if;
 if exists(select 1 from public.memberships where organization_id='b8000000-0000-4000-8000-000000000001') then raise exception 'FAIL revoked membership read';end if;
 begin perform public.admin_overview('b8000000-0000-4000-8000-000000000001');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL revoked RPC';end if;
 denied:=false;begin perform public.account_sessions();exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'FAIL revoked session list';end if;
end $$;
reset role;
select 'PASS: live sessions, account metadata isolation, missing and foreign claims, expired and revoked access' as result;
rollback;
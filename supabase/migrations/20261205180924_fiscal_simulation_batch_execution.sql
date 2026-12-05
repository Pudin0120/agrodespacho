create function private.fiscal_simulation_batch(org uuid,req uuid,items jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; item jsonb; jid uuid; expected int; j public.fiscal_simulation_jobs%rowtype; q public.document_dispatch_queue%rowtype; outcome jsonb; results jsonb:='[]'::jsonb; seen uuid[]:='{}'; payload jsonb; answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(items) is distinct from 'array' then raise exception 'invalid batch' using errcode='22023';end if;
 if jsonb_array_length(items) not between 1 and 20 or octet_length(items::text)>8192 then raise exception 'invalid batch size' using errcode='22023';end if;
 payload:=jsonb_build_object('items',items);
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'simulation.batch.run' or prior.payload<>payload then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 for item in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(item) is distinct from 'object' or (item-array['id','attempt_count'])<>'{}'::jsonb or jsonb_typeof(item->'id') is distinct from 'string' or coalesce(item->>'attempt_count','') !~ '^[0-2]$' or jsonb_typeof(item->'attempt_count') is distinct from 'number' then raise exception 'invalid batch item' using errcode='22023';end if;
  jid:=(item->>'id')::uuid;expected:=(item->>'attempt_count')::int;
  if jid=any(seen) then raise exception 'duplicate batch item' using errcode='22023';end if;seen:=array_append(seen,jid);
  select * into j from public.fiscal_simulation_jobs where organization_id=org and id=jid;
  if not found then results:=results||jsonb_build_array(jsonb_build_object('id',jid,'status','skipped','code','not_available'));continue;end if;
  select * into q from public.document_dispatch_queue where organization_id=org and id=j.queue_id;
  if not found or q.status<>'awaiting_adapter' or q.environment<>'sandbox' or j.attempt_count<>expected or j.status not in ('ready','retry_wait') or (j.status='retry_wait' and j.next_attempt_at>clock_timestamp()) then
   results:=results||jsonb_build_array(jsonb_build_object('id',jid,'status','skipped','code','state_changed'));continue;
  end if;
  if q.payload_sha256<>j.payload_sha256 or encode(sha256(convert_to(q.payload::text,'UTF8')),'hex')<>j.payload_sha256 then
   results:=results||jsonb_build_array(jsonb_build_object('id',jid,'status','skipped','code','integrity_failed'));continue;
  end if;
  outcome:=private.fiscal_simulation_command(org,gen_random_uuid(),'simulation.run',jsonb_build_object('id',jid));
  results:=results||jsonb_build_array(outcome);
 end loop;
 answer:=jsonb_build_object('id',req,'results',results);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'simulation.batch.run',payload,answer);
 return answer;
end $$;
revoke all on function private.fiscal_simulation_batch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_simulation_batch(uuid,uuid,jsonb) to authenticated;
create function public.fiscal_simulation_batch(org uuid,req uuid,items jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_simulation_batch(org,req,items)$$;
revoke all on function public.fiscal_simulation_batch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_simulation_batch(uuid,uuid,jsonb) to authenticated;

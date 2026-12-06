create function private.command_receipt(org uuid,req uuid,act text default null,p jsonb default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();r private.command_requests%rowtype;result_id text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or ((act is null)<>(p is null)) or (act is not null and (length(act)>120 or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1000000)) then raise exception 'invalid command receipt request' using errcode='22023';end if;
 select * into r from private.command_requests c where c.organization_id=org and c.request_id=req and c.actor_id=actor;
 if not found or r.result is null then return jsonb_build_object('status','not_confirmed');end if;
 if act is not null and (r.action is distinct from act or r.payload is distinct from p) then return jsonb_build_object('status','conflict');end if;
 if jsonb_typeof(r.result->'id')='string' then result_id:=r.result->>'id';end if;
 return jsonb_build_object('status','confirmed','request_id',r.request_id,'action',r.action,'result_id',result_id,'recorded_at',r.created_at);
end $$;
revoke all on function private.command_receipt(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.command_receipt(uuid,uuid,text,jsonb) to authenticated;
create function public.command_receipt(org uuid,req uuid,act text default null,p jsonb default null) returns jsonb
language sql stable security invoker set search_path='' as $$select private.command_receipt(org,req,act,p)$$;
revoke all on function public.command_receipt(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.command_receipt(uuid,uuid,text,jsonb) to authenticated;

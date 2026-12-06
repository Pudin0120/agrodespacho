create function private.field_photo_receipt(org uuid,req uuid,expected_actor uuid,target uuid,category_value text,sha text,byte_count int,captured date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;e public.evidence_files%rowtype;expected jsonb;
begin
 if actor is null or actor is distinct from expected_actor or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or target is null or coalesce(category_value,'') not in ('dispatch_photo','delivery_proof') or coalesce(sha,'')!~'^[0-9a-f]{64}$' or byte_count is null or byte_count not between 4 and 1048576 or captured is null then raise exception 'invalid field photograph' using errcode='22023';end if;
 expected:=jsonb_build_object('category',category_value,'target_id',target,'previous_id',null,'original_name','campo-'||req::text||'.jpg','mime_type','image/jpeg','byte_size',byte_count,'sha256',sha,'captured_on',captured,'expires_on',null,'purpose','Captura de campo');
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if not found then return jsonb_build_object('status','unknown');end if;
 if prior.actor_id<>actor or prior.action<>'evidence.reserve' or prior.payload<>expected then raise exception 'idempotency key conflict' using errcode='23505';end if;
 select * into strict e from public.evidence_files where organization_id=org and id=(prior.result->>'id')::uuid;
 if e.created_by<>actor or e.dispatch_id is distinct from target or e.category<>category_value or e.declared_sha256<>sha or e.byte_size<>byte_count or e.captured_on<>captured or e.mime_type<>'image/jpeg' then raise exception 'idempotency key conflict' using errcode='23505';end if;
 if e.status in ('submitted','approved','rejected') and e.verified_at is not null then return jsonb_build_object('status','committed','id',e.id,'review_status',e.status);end if;
 if e.status='abandoned' or (e.status='reserved' and e.upload_until<=statement_timestamp()) then return jsonb_build_object('status','expired','id',e.id);end if;
 return jsonb_build_object('status','reserved');
end $$;
revoke all on function private.field_photo_receipt(uuid,uuid,uuid,uuid,text,text,int,date) from public,anon,authenticated;
grant execute on function private.field_photo_receipt(uuid,uuid,uuid,uuid,text,text,int,date) to authenticated;
create function public.field_photo_receipt(org uuid,req uuid,expected_actor uuid,target uuid,category_value text,sha text,byte_count int,captured date) returns jsonb
language sql stable security invoker set search_path='' as $$select private.field_photo_receipt(org,req,expected_actor,target,category_value,sha,byte_count,captured)$$;
revoke all on function public.field_photo_receipt(uuid,uuid,uuid,uuid,text,text,int,date) from public,anon,authenticated;
grant execute on function public.field_photo_receipt(uuid,uuid,uuid,uuid,text,text,int,date) to authenticated;

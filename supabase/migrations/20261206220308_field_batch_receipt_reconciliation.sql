-- Read-only reconciliation; never creates a dispatch, delivery or evidence.
create function public.field_reconcile_batch(org uuid,expected_actor uuid,requests jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare x jsonb;k text;req uuid;result jsonb;outcomes jsonb:='[]'::jsonb;seen uuid[]:='{}';
begin
 if auth.uid() is null or auth.uid() is distinct from expected_actor or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if jsonb_typeof(requests) is distinct from 'array' or jsonb_array_length(requests) not between 1 and 25 or octet_length(requests::text)>100000 then raise exception 'invalid field reconciliation batch' using errcode='22023';end if;
 for x in select value from jsonb_array_elements(requests) loop
  if jsonb_typeof(x) is distinct from 'object' or coalesce(x->>'req','')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'invalid field receipt key' using errcode='22023';end if;
  req:=(x->>'req')::uuid;k:=x->>'kind';
  if req=any(seen) then raise exception 'duplicate field receipt key' using errcode='22023';end if;
  seen:=array_append(seen,req);
  begin
   case k
    when 'delivery' then
     if (x-array['req','kind','item_id'])<>'{}'::jsonb or x->>'item_id' is null then raise exception 'invalid receipt' using errcode='22023';end if;
     result:=public.field_receipt(org,req,expected_actor,(x->>'item_id')::uuid);
    when 'dispatch' then
     if (x-array['req','kind','payload'])<>'{}'::jsonb then raise exception 'invalid receipt' using errcode='22023';end if;
     result:=public.field_dispatch_command(org,req,expected_actor,x->'payload',true);
    when 'photo' then
     if (x-array['req','kind','dispatch_id','category','sha256','size','captured_on'])<>'{}'::jsonb then raise exception 'invalid receipt' using errcode='22023';end if;
     result:=public.field_photo_receipt(org,req,expected_actor,(x->>'dispatch_id')::uuid,x->>'category',x->>'sha256',(x->>'size')::integer,(x->>'captured_on')::date);
    else raise exception 'invalid receipt kind' using errcode='22023';
   end case;
   if coalesce(result->>'status','') not in ('unknown','committed','reserved','expired') then result:=jsonb_build_object('status','uncertain');end if;
  exception when unique_violation then result:=jsonb_build_object('status','conflict');
   when no_data_found or sqlstate '22023' or invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then result:=jsonb_build_object('status','invalid');
  end;
  outcomes:=outcomes||jsonb_build_array(result||jsonb_build_object('req',req,'kind',k));
 end loop;
 return jsonb_build_object('version',1,'results',outcomes);
end $$;
revoke all on function public.field_reconcile_batch(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.field_reconcile_batch(uuid,uuid,jsonb) to authenticated;

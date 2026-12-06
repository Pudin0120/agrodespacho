-- Only the validated command may write price observations.
revoke insert on public.daily_prices from authenticated;
-- The original home action now delegates product registration to a validated command.
revoke insert,update on public.products from authenticated;
create function private.product_register(org uuid,req uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;rid uuid;sku_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 or (p-array['sku','name','family','variety','grade'])<>'{}'::jsonb then raise exception 'invalid product' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'product.register' or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 sku_value:=upper(private.catalog_text(p->>'sku',60,true));
 if exists(select 1 from public.products where organization_id=org and upper(trim(sku))=sku_value) then raise exception 'duplicate product SKU' using errcode='23505';end if;
 insert into public.products(organization_id,sku,name,family,variety,grade)
 values(org,sku_value,private.catalog_text(p->>'name',180,true),private.catalog_text(p->>'family',100,true),private.catalog_text(p->>'variety',100),private.catalog_text(p->>'grade',100)) returning id into rid;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'product.register',p,answer);
 return answer;
end $$;
create function public.product_register(org uuid,req uuid,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.product_register(org,req,p)$$;
revoke all on function private.product_register(uuid,uuid,jsonb),public.product_register(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.product_register(uuid,uuid,jsonb),public.product_register(uuid,uuid,jsonb) to authenticated;

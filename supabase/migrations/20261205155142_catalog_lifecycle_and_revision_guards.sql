-- Lifecycle changes use the same tenant lock as commercial transactions.
alter table public.parties add column revision bigint not null default 1 check(revision>0);
alter table public.driver_profiles add column revision bigint not null default 1 check(revision>0);
alter table public.vehicles add column revision bigint not null default 1 check(revision>0);
alter table public.presentations add column revision bigint not null default 1 check(revision>0);
create function private.bump_catalog_revision() returns trigger language plpgsql set search_path='' as $$
begin new.revision:=old.revision+1;return new;end $$;
revoke all on function private.bump_catalog_revision() from public,anon,authenticated;
create trigger catalog_revision before update on public.parties for each row execute function private.bump_catalog_revision();
create trigger catalog_revision before update on public.driver_profiles for each row execute function private.bump_catalog_revision();
create trigger catalog_revision before update on public.vehicles for each row execute function private.bump_catalog_revision();
create trigger catalog_revision before update on public.presentations for each row execute function private.bump_catalog_revision();
revoke insert,update,delete on public.parties,public.party_roles,public.driver_profiles,public.vehicles,public.presentations from public,anon,authenticated;
create function private.catalog_maintain(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; fingerprint jsonb; answer jsonb; rid uuid; expected bigint; active_value boolean; actual bigint; a public.parties%rowtype; v public.vehicles%rowtype; d public.driver_profiles%rowtype; pr public.presentations%rowtype; kg numeric; owner_key uuid; email_value text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('party.edit','party.status','driver.status','vehicle.edit','presentation.status') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid catalog request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act in ('party.edit','party.status') then array['owner','admin'] when act='presentation.status' then array['owner','admin','commercial'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 if (p->>'expected_revision') is null or (p->>'expected_revision')!~'^[1-9][0-9]{0,15}$' then raise exception 'invalid catalog revision' using errcode='22023';end if;
 expected:=(p->>'expected_revision')::bigint;rid:=(p->>'id')::uuid;
 if rid is null then raise exception 'invalid catalog identifier' using errcode='22023';end if;
 fingerprint:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>fingerprint then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act<>'party.edit' then
  if jsonb_typeof(p->'active') is distinct from 'boolean' then raise exception 'invalid catalog state' using errcode='22023';end if;
  active_value:=(p->>'active')::boolean;
 end if;
 if act in ('party.edit','party.status') then
  select * into strict a from public.parties where organization_id=org and id=rid;
  if a.revision<>expected then raise exception 'catalog revision conflict';end if;
  if act='party.edit' then
   if (p-array['id','expected_revision','display_name','phone','email','municipality'])<>'{}'::jsonb then raise exception 'immutable party identity' using errcode='22023';end if;
   email_value:=lower(private.catalog_text(p->>'email',254));
   if email_value is not null and email_value!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'invalid party email' using errcode='22023';end if;
   if a.display_name is distinct from private.catalog_text(p->>'display_name',180,true) and exists(select 1 from public.dispatches where organization_id=org and driver_id=rid and status in ('reserved','in_transit')) then raise exception 'catalog has active operations';end if;
   update public.parties set display_name=private.catalog_text(p->>'display_name',180,true),phone=private.catalog_text(p->>'phone',40),email=email_value,municipality=private.catalog_text(p->>'municipality',120) where organization_id=org and id=rid returning revision into actual;
  else
   if not active_value and a.active and (
    exists(select 1 from public.purchase_orders where organization_id=org and supplier_id=rid and status='open') or
    exists(select 1 from public.sale_orders where organization_id=org and customer_id=rid and status='open') or
    exists(select 1 from public.dispatches t where t.organization_id=org and t.status in ('reserved','in_transit') and (t.driver_id=rid or exists(select 1 from public.dispatch_stops s where s.organization_id=org and s.dispatch_id=t.id and s.customer_id=rid))) or
    exists(select 1 from public.vehicles where organization_id=org and owner_party_id=rid and active) or
    exists(select 1 from public.producer_settlements where organization_id=org and supplier_id=rid and status='draft') or
    exists(select 1 from public.producer_balances where organization_id=org and supplier_id=rid and amount_due>0) or
    exists(select 1 from public.producer_advance_balances where organization_id=org and supplier_id=rid and available>0) or
    exists(select 1 from public.customer_receivables where organization_id=org and customer_id=rid and status='draft') or
    exists(select 1 from public.customer_balances where organization_id=org and customer_id=rid and amount_due>0) or
    exists(select 1 from public.transport_contracts where organization_id=org and beneficiary_id=rid and status in ('draft','authorized','settlement_draft')) or
    exists(select 1 from public.transport_balances where organization_id=org and beneficiary_id=rid and (amount_due>0 or amount_recoverable>0))
   ) then raise exception 'catalog has active operations';end if;
   update public.parties set active=active_value where organization_id=org and id=rid returning revision into actual;
  end if;
 elsif act='driver.status' then
  select * into strict d from public.driver_profiles where organization_id=org and party_id=rid;
  if d.revision<>expected then raise exception 'catalog revision conflict';end if;
  if not active_value and exists(select 1 from public.dispatches where organization_id=org and driver_id=rid and status in ('reserved','in_transit')) then raise exception 'catalog has active operations';end if;
  if active_value and (not exists(select 1 from public.parties where organization_id=org and id=rid and active) or d.license_expires_on is null or d.license_expires_on<(now() at time zone (select timezone from public.organizations where id=org))::date) then raise exception 'driver license or party unavailable';end if;
  update public.driver_profiles set active=active_value where organization_id=org and party_id=rid returning revision into actual;
 elsif act='vehicle.edit' then
  select * into strict v from public.vehicles where organization_id=org and id=rid;
  if v.revision<>expected then raise exception 'catalog revision conflict';end if;
  if (p-array['id','expected_revision','active','vehicle_type','brand','model_year','capacity_kg','owner_party_id'])<>'{}'::jsonb then raise exception 'immutable vehicle plate' using errcode='22023';end if;
  if exists(select 1 from public.dispatches where organization_id=org and vehicle_id=rid and status in ('reserved','in_transit')) then raise exception 'catalog has active operations';end if;
  if (p->>'capacity_kg') is null or (p->>'capacity_kg')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid vehicle capacity or plate' using errcode='22023';end if;
  kg:=(p->>'capacity_kg')::numeric;if kg<=0 then raise exception 'invalid vehicle capacity or plate' using errcode='22023';end if;
  owner_key:=(nullif(p->>'owner_party_id',''))::uuid;
  if owner_key is not null and not exists(select 1 from public.parties a join public.party_roles r on a.organization_id=r.organization_id and a.id=r.party_id where a.organization_id=org and a.id=owner_key and a.active and r.role='vehicle_owner') then raise exception 'invalid vehicle owner' using errcode='22023';end if;
  update public.vehicles set vehicle_type=private.catalog_text(p->>'vehicle_type',80,true),brand=private.catalog_text(p->>'brand',80),model_year=(nullif(p->>'model_year',''))::smallint,capacity_kg=kg,owner_party_id=owner_key,active=active_value where organization_id=org and id=rid returning revision into actual;
 else
  select * into strict pr from public.presentations where organization_id=org and id=rid;
  if pr.revision<>expected then raise exception 'catalog revision conflict';end if;
  if not active_value and pr.active and (
   exists(select 1 from public.stock_lots where organization_id=org and presentation_id=rid and on_hand_qty>0) or
   exists(select 1 from public.purchase_lines l join public.purchase_orders o on o.organization_id=l.organization_id and o.id=l.purchase_id where l.organization_id=org and l.presentation_id=rid and o.status='open') or
   exists(select 1 from public.sale_lines l join public.sale_orders o on o.organization_id=l.organization_id and o.id=l.sale_id where l.organization_id=org and l.presentation_id=rid and o.status='open') or
   exists(select 1 from public.dispatch_items i join public.dispatches t on t.organization_id=i.organization_id and t.id=i.dispatch_id where i.organization_id=org and i.presentation_id=rid and t.status in ('reserved','in_transit'))
  ) then raise exception 'catalog has active operations';end if;
  if active_value and not exists(select 1 from public.products where organization_id=org and id=pr.product_id and active) then raise exception 'invalid presentation product or unit' using errcode='22023';end if;
  update public.presentations set active=active_value where organization_id=org and id=rid returning revision into actual;
 end if;
 answer:=jsonb_build_object('id',rid,'revision',actual);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,fingerprint,answer);
 return answer;
end $$;
revoke all on function private.catalog_maintain(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.catalog_maintain(uuid,uuid,text,jsonb) to authenticated;
create function public.catalog_maintain(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.catalog_maintain(org,req,act,p)$$;
revoke all on function public.catalog_maintain(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.catalog_maintain(uuid,uuid,text,jsonb) to authenticated;
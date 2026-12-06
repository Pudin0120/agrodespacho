-- Reviewed provenance for daily market observations, not a fiscal or inventory price.
create function private.price_record(org uuid,req uuid,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; curr char(3); today date; day_value date; prod uuid; pres uuid; kind_value text; market_value text; source_value text; amount_value numeric; rid uuid; answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','commercial']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 or (p-array['product_id','presentation_id','market','price_date','price_type','amount','source'])<>'{}'::jsonb then raise exception 'invalid price observation' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into strict curr,today from public.organizations where id=org for update;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>'price.record' or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 prod:=(p->>'product_id')::uuid;pres:=(p->>'presentation_id')::uuid;day_value:=(p->>'price_date')::date;kind_value:=p->>'price_type';market_value:=trim(p->>'market');source_value:=trim(p->>'source');
 if day_value is null or day_value>today or kind_value is null or kind_value not in ('purchase','sale','reference') or length(coalesce(market_value,'')) not between 2 and 120 or length(coalesce(source_value,'')) not between 3 and 300 or (p->>'amount') is null or (p->>'amount')!~'^[0-9]{1,12}(\.[0-9]{1,4})?$' then raise exception 'invalid price observation' using errcode='22023';end if;
 amount_value:=(p->>'amount')::numeric;
 if amount_value<=0 then raise exception 'positive observation required';end if;
 if not exists(select 1 from public.presentations ps join public.products pr on pr.organization_id=ps.organization_id and pr.id=ps.product_id where ps.organization_id=org and ps.id=pres and ps.product_id=prod and ps.active and pr.active) then raise exception 'invalid active product presentation';end if;
 insert into public.daily_prices(organization_id,product_id,presentation_id,market,price_date,price_type,amount,currency_code,source,created_by)
 values(org,prod,pres,market_value,day_value,kind_value,amount_value,curr,source_value,actor) returning id into rid;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,'price.record',p,answer);
 return answer;
end $$;
revoke all on function private.price_record(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.price_record(uuid,uuid,jsonb) to authenticated;
create function public.price_record(org uuid,req uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.price_record(org,req,p)$$;
revoke all on function public.price_record(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.price_record(uuid,uuid,jsonb) to authenticated;
create or replace view public.bi_price_history with(security_invoker=true) as
with latest as (
 select distinct on(organization_id,product_id,presentation_id,market,price_date,price_type,currency_code)
 organization_id,product_id,presentation_id,market,price_date,price_type,currency_code,amount,source,id,created_at
 from public.daily_prices where private.has_role(organization_id,array['owner','admin','commercial','accountant'])
 order by organization_id,product_id,presentation_id,market,price_date,price_type,currency_code,created_at desc,id desc
)
select l.organization_id,l.product_id,l.presentation_id,l.market,l.price_date,l.currency_code,
 max(l.amount) filter(where l.price_type='purchase') purchase_price,
 max(l.amount) filter(where l.price_type='sale') sale_price,
 max(l.amount) filter(where l.price_type='reference') reference_price,
 max(l.source) filter(where l.price_type='reference') reference_source,
 max(l.amount) filter(where l.price_type='sale')-max(l.amount) filter(where l.price_type='purchase') price_spread,
 round(100*(max(l.amount) filter(where l.price_type='sale')-max(l.amount) filter(where l.price_type='purchase'))/nullif(max(l.amount) filter(where l.price_type='purchase'),0),2) markup_percent
from latest l group by l.organization_id,l.product_id,l.presentation_id,l.market,l.price_date,l.currency_code;

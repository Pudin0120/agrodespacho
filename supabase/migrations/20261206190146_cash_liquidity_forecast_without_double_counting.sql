create function private.cash_forecast(org uuid,horizon int default 30) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date;currency char(3);opening numeric;incoming_unlinked numeric;outgoing_unlinked numeric;result jsonb;
begin
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if horizon is null or horizon not between 1 and 90 then raise exception 'invalid forecast horizon' using errcode='22023';end if;
 select (statement_timestamp() at time zone timezone)::date,currency_code into strict today,currency from public.organizations where id=org;
 select coalesce(sum(balance),0) into opening from public.cash_account_balances where organization_id=org and currency_code=currency;
 select coalesce(sum(amount) filter(where direction='in'),0),coalesce(sum(amount) filter(where direction='out'),0) into incoming_unlinked,outgoing_unlinked from public.unposted_financial_cash where organization_id=org and currency_code=currency;
 with positions as materialized(select * from public.finance_position_schedule where organization_id=org and currency_code=currency),
 flows as (
 select greatest(planned_date,today) day_value,direction,scheduled_amount amount from positions where scheduled_amount>0
 union all select greatest(due_date,today),direction,unscheduled_amount from positions where due_date is not null and unscheduled_amount>0
 ), daily as (
 select today+n day_value,coalesce(sum(f.amount) filter(where f.direction='in'),0) inflow,coalesce(sum(f.amount) filter(where f.direction='out'),0) outflow
 from generate_series(0,horizon-1)n left join flows f on f.day_value=today+n group by n
 ), curve as (
 select *,opening+incoming_unlinked-outgoing_unlinked+sum(inflow-outflow) over(order by day_value) projected_balance from daily
 )
 select jsonb_build_object('today',today,'currency_code',currency,'recorded_cash',opening,'unlinked_in',incoming_unlinked,'unlinked_out',outgoing_unlinked,
 'adjusted_start',opening+incoming_unlinked-outgoing_unlinked,
 'undated_in',coalesce((select sum(unscheduled_amount) from positions where direction='in' and due_date is null),0),
 'undated_out',coalesce((select sum(unscheduled_amount) from positions where direction='out' and due_date is null),0),
 'later_in',coalesce((select sum(amount) from flows where direction='in' and day_value>=today+horizon),0),
 'later_out',coalesce((select sum(amount) from flows where direction='out' and day_value>=today+horizon),0),
 'minimum_balance',(select min(projected_balance) from curve),
 'first_shortfall',(select min(day_value) from curve where projected_balance<0),
 'aging',coalesce((select jsonb_agg(to_jsonb(a) order by a.direction,a.aging_bucket) from (select direction,aging_bucket,sum(amount_due) amount from positions group by direction,aging_bucket)a),'[]'),
 'days',(select jsonb_agg(to_jsonb(c) order by day_value) from curve)) into result;
 return result;
end $$;
revoke all on function private.cash_forecast(uuid,int) from public,anon,authenticated;
grant execute on function private.cash_forecast(uuid,int) to authenticated;
create function public.cash_forecast(org uuid,horizon int default 30) returns jsonb language sql stable security invoker set search_path='' as $$select private.cash_forecast(org,horizon)$$;
revoke all on function public.cash_forecast(uuid,int) from public,anon,authenticated;
grant execute on function public.cash_forecast(uuid,int) to authenticated;

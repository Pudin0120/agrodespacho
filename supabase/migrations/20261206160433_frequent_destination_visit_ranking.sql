create index dispatch_stops_destination_history_idx on public.dispatch_stops(organization_id,customer_id,lower(trim(destination)),dispatch_id);
create view public.dispatch_destination_usage with(security_invoker=true) as
select d.*,coalesce(h.completed_visits_90d,0) completed_visits_90d,h.last_completed_on
from public.dispatch_destination_status d
join public.organizations o on o.id=d.organization_id
left join lateral(
 select count(distinct t.id) completed_visits_90d,max(t.scheduled_date) last_completed_on
 from public.dispatch_stops s join public.dispatches t on t.organization_id=s.organization_id and t.id=s.dispatch_id
 where s.organization_id=d.organization_id and s.customer_id=d.customer_id and lower(trim(s.destination))=lower(trim(d.destination))
 and t.status in ('delivered','delivered_with_exceptions')
 and t.scheduled_date between (statement_timestamp() at time zone o.timezone)::date-89 and (statement_timestamp() at time zone o.timezone)::date
) h on true
where d.usable;
revoke all on public.dispatch_destination_usage from public,anon,authenticated;
grant select on public.dispatch_destination_usage to authenticated;

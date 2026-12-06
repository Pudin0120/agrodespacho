create view public.transport_cost_variances with(security_invoker=true) as
select a.organization_id,a.dispatch_id,a.id actual_review_id,p.id planned_review_id,
 a.efficient_cost-p.efficient_cost efficient_cost_change,a.freight_amount-p.freight_amount freight_change,a.vehicle_payment-p.vehicle_payment vehicle_payment_change,
 a.loading_minutes-p.loading_minutes loading_change_minutes,a.unloading_minutes-p.unloading_minutes unloading_change_minutes,
 a.loading_wait_minutes-p.loading_wait_minutes loading_wait_change_minutes,a.unloading_wait_minutes-p.unloading_wait_minutes unloading_wait_change_minutes,
 a.loading_minutes+a.unloading_minutes-p.loading_minutes-p.unloading_minutes total_logistics_change_minutes
from public.transport_cost_reviews a join public.transport_cost_reviews p on p.organization_id=a.organization_id and p.dispatch_id=a.dispatch_id and p.packet_id=a.packet_id and p.packet_hash=a.packet_hash and p.schedule_revision=a.schedule_revision and p.phase='planned' and p.status='approved'
where a.phase='actual' and a.status='approved';
revoke all on public.transport_cost_variances from public,anon,authenticated;
grant select on public.transport_cost_variances to authenticated;

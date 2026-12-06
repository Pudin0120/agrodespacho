create or replace view public.sipsa_latest with(security_invoker=true) as
select distinct on (o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date)
o.id,o.organization_id,o.import_id,o.product_code,o.product_name,o.market_code,o.market_name,o.price_date,o.min_cop_kg,o.max_cop_kg,o.avg_cop_kg,b.source_scope,b.source_url,b.declared_sha256,b.reviewed_at
from public.sipsa_observations o join public.sipsa_imports b on b.organization_id=o.organization_id and b.id=o.import_id
left join public.sipsa_acquisition_batches link on link.organization_id=b.organization_id and link.import_id=b.id
left join public.sipsa_acquisition_status a on a.organization_id=link.organization_id and a.id=link.acquisition_id
where b.status='approved' and (link.acquisition_id is null or (a.approved_batches=a.batch_count and a.linked_batches=a.batch_count))
order by o.organization_id,b.source_scope,o.product_code,o.market_code,o.price_date,b.reviewed_at desc,b.created_at desc,b.id desc;
create view public.sipsa_acquisition_freshness with(security_invoker=true) as
select a.organization_id,a.profile_id,max(a.publication_date) latest_staged_date,
 max(a.publication_date) filter(where a.approved_batches=a.batch_count and a.linked_batches=a.batch_count) latest_reviewed_date,
 count(*) filter(where a.draft_batches>0) acquisitions_pending,
 count(*) filter(where a.rejected_batches>0) acquisitions_with_rejection
from public.sipsa_acquisition_status a group by a.organization_id,a.profile_id;
revoke all on public.sipsa_acquisition_freshness from public,anon,authenticated;
grant select on public.sipsa_acquisition_freshness to authenticated;

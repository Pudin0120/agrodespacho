create view public.fiscal_provider_capability_summary with (security_invoker=true) as
select p.organization_id,p.environment,c.document_kind,count(*) as reviewed_profiles
from public.fiscal_provider_profiles p cross join lateral unnest(p.capabilities) as c(document_kind)
where p.status='reviewed' and private.has_role(p.organization_id,array['owner','admin','accountant'])
group by p.organization_id,p.environment,c.document_kind;
revoke all on public.fiscal_provider_capability_summary from public,anon,authenticated;
grant select on public.fiscal_provider_capability_summary to authenticated;

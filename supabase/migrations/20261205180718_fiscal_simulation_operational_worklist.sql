create view public.fiscal_simulation_worklist with (security_invoker=true) as
select q.organization_id,q.id as queue_id,q.document_id,d.internal_reference,d.document_kind,
 q.created_at,j.id as job_id,j.scenario,j.attempt_count,j.next_attempt_at,
 case when q.status<>'awaiting_adapter' then 'source_cancelled'
      when j.id is null then 'not_started'
      when j.status='retry_wait' and j.next_attempt_at<=statement_timestamp() then 'retry_due'
      else j.status end as work_status,
 case when q.status<>'awaiting_adapter' then 90
      when j.status='needs_reconciliation' then 10
      when j.status='retry_wait' and j.next_attempt_at<=statement_timestamp() then 20
      when j.status='ready' then 30
      when j.id is null then 40
      when j.status in ('simulated_rejected','exhausted') then 50
      when j.status='retry_wait' then 60 else 90 end as priority
from public.document_dispatch_queue q
join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id
left join public.fiscal_simulation_jobs j on j.organization_id=q.organization_id and j.queue_id=q.id
where q.environment='sandbox' and private.has_role(q.organization_id,array['owner','admin','accountant']);
revoke all on public.fiscal_simulation_worklist from public,anon,authenticated;
grant select on public.fiscal_simulation_worklist to authenticated;
create view public.fiscal_simulation_worklist_counts with (security_invoker=true) as
select organization_id,work_status,count(*) as total
from public.fiscal_simulation_worklist group by organization_id,work_status;
revoke all on public.fiscal_simulation_worklist_counts from public,anon,authenticated;
grant select on public.fiscal_simulation_worklist_counts to authenticated;
create index fiscal_worklist_queue_idx on public.document_dispatch_queue(organization_id,created_at,id) where environment='sandbox';

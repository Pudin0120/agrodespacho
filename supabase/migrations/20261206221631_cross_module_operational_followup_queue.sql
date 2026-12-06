-- Operational follow-up is separate from accounting postings and workflow execution.
create view public.cross_module_followup with(security_invoker=true) as
with work as (
 select x.organization_id,'rndc_regularization'::text task_kind,x.packet_id source_id,x.dispatch_id, (x.restored_at at time zone 'America/Bogota')::date business_date,
 case when x.readiness in ('overdue','reported_late') then 'blocking' when x.readiness='review_pending' then 'review' else 'external' end priority,
 coalesce(x.reference,x.dispatch_id::text) label,x.readiness state
 from public.rndc_contingency_worklist x where x.readiness in ('overdue','reported_late','review_pending','awaiting_report','outage_active')
 union all
 select x.organization_id,'transport_cost',x.id,x.dispatch_id,x.consulted_on,
 case when x.source_status='changed' or x.contract_comparison in ('changed','difference') then 'blocking' else 'review' end,
 coalesce(x.reference,x.dispatch_id::text),case when x.source_status='changed' then 'source_changed' when x.contract_comparison in ('changed','difference') then 'contract_changed' else 'review_pending' end
 from public.transport_cost_status x where x.status in ('draft','approved') and (x.status='draft' or x.source_status='changed' or x.contract_comparison in ('changed','difference'))
 union all
 select x.organization_id,'weighing_review',x.id,x.dispatch_id,x.measured_on,
 case when not x.within_tolerance then 'blocking' else 'review' end,x.ticket_reference,coalesce(x.review_status,'pending')
 from public.weighing_ticket_status x where x.current_ticket and (x.review_status is null or x.review_status='pending')
 union all
 select x.organization_id,'fiscal_calculation',x.document_id,null::uuid,x.document_date,
 case when x.readiness in ('missing_product_rule','missing_original_calculation','multi_line_adjustment_pending','support_tax_review_pending') then 'blocking' else 'review' end,
 coalesce(x.internal_reference,x.document_id::text),x.readiness
 from public.document_fiscal_readiness x where x.readiness not in ('tax_reviewed','unsupported_kind')
 union all
 select x.organization_id,'external_fiscal_review',x.id,null::uuid,x.issued_on,
 case when x.reconciliation<>'matched' then 'blocking' else 'review' end,x.fiscal_number,x.reconciliation
 from public.external_fiscal_status x where x.status='draft' or (x.status='approved' and x.reconciliation<>'matched')
 union all
 select x.organization_id,'fiscal_contingency',x.id,null::uuid,(x.issued_at at time zone 'America/Bogota')::date,
 case when x.readiness in ('overdue','transmitted_after_reference') then 'blocking' when x.readiness='draft' then 'review' else 'external' end,
 coalesce(x.internal_reference,x.document_id::text),x.readiness
 from public.fiscal_outage_worklist x where x.readiness in ('draft','awaiting_restoration','awaiting_external_validation','overdue','transmitted_after_reference')
 union all
 select q.organization_id,'communication_followup',q.id,case when q.event_kind in ('dispatch_reserved','dispatch_departed','dispatch_completed') then q.source_id end,
 (q.created_at at time zone 'America/Bogota')::date,
 case when q.status='uncertain' then 'blocking' when q.status='draft' then 'review' else 'external' end,
 q.event_kind||' · '||q.channel,q.status
 from public.communication_outbox q where q.status in ('draft','ready','uncertain','failed')
 union all
 select x.organization_id,'sipsa_review',x.id,null::uuid,x.publication_date,
 case when x.rejected_batches>0 then 'blocking' else 'review' end,'Anexo SIPSA · '||x.publication_date::text,
 case when x.rejected_batches>0 then 'rejected_batches' else 'review_pending' end
 from public.sipsa_acquisition_status x where x.draft_batches>0 or (x.rejected_batches>0 and not exists(select 1 from public.sipsa_current_acquisitions c where c.organization_id=x.organization_id and c.source_url=x.source_url and c.source_scope=x.profile_snapshot->>'scope' and c.completed_review_at>x.created_at))
)
select organization_id,task_kind,source_id,dispatch_id,business_date,priority,label,state
from work where private.has_role(organization_id,array['owner','admin','accountant']);
revoke all on public.cross_module_followup from public,anon,authenticated;
grant select on public.cross_module_followup to authenticated;

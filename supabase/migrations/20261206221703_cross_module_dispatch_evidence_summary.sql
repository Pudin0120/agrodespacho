create function public.dispatch_integration_summary(org uuid,dispatch_key uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare trace jsonb;answer jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 trace:=public.dispatch_trace(org,dispatch_key);
 if trace is null then raise exception 'dispatch unavailable' using errcode='22023';end if;
 with docs as (select (x->>'id')::uuid id from jsonb_array_elements(trace->'documents') x),
 contracts as (select (x->>'id')::uuid id from jsonb_array_elements(trace->'transport_contracts') x),
 settlements as (select (x->>'id')::uuid id from jsonb_array_elements(trace->'producer_settlements') x),
 receipts as (select w.id,w.source_kind,w.source_id,w.ticket_reference,w.net_kg,w.difference_kg,w.review_status,w.within_tolerance,
 exists(select 1 from public.scale_capture_evidence s where s.organization_id=w.organization_id and s.ticket_id=w.id) electronic_capture
 from public.weighing_ticket_status w
 where w.organization_id=org and w.current_ticket and (w.dispatch_id=dispatch_key or w.delivery_id in (select d.id from public.delivery_results d where d.organization_id=org and d.dispatch_id=dispatch_key))),
 fiscal as (select f.id,f.document_id,f.document_kind,f.internal_reference,f.fiscal_number,f.status,f.reconciliation,f.posted_vouchers from public.external_fiscal_status f where f.organization_id=org and f.document_id in(select id from docs)),
 messages as (select q.id,q.event_kind,q.source_id,q.channel,q.status,q.created_at from public.communication_outbox q where q.organization_id=org and ((q.event_kind in ('dispatch_reserved','dispatch_departed','dispatch_completed') and q.source_id=dispatch_key) or (q.event_kind='producer_approved' and q.source_id in(select id from settlements)) or (q.event_kind='transport_settled' and q.source_id in(select id from contracts)))),
 evidence as (select e.id,e.category,e.status,e.verified_at is not null verified,e.dispatch_id,e.business_document_id,e.transport_contract_id from public.evidence_files e where e.organization_id=org and (e.dispatch_id=dispatch_key or e.business_document_id in(select id from docs) or e.transport_contract_id in(select id from contracts))),
 costs as (select c.id,c.phase,c.status,c.source_status,c.contract_comparison,c.freight_margin,c.vehicle_margin from public.transport_cost_status c where c.organization_id=org and c.dispatch_id=dispatch_key and c.status in ('draft','approved'))
 select jsonb_build_object(
 'trace',trace,
 'scope','Only related records visible to the authorized role; no certification of legal or accounting closure.',
 'compliance',(select to_jsonb(c) - array['driver_name_snapshot','vehicle_plate_snapshot','packet_creator','closure_creator','manifest_reference'] from public.transport_compliance_status c where c.organization_id=org and c.dispatch_id=dispatch_key),
 'costs',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (select * from costs order by id limit 100)x),
 'cost_count',(select count(*) from costs),
 'weighings',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (select * from receipts order by id limit 100)x),
 'weighing_count',(select count(*) from receipts),
 'fiscal',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (select * from fiscal order by id limit 100)x),
 'fiscal_count',(select count(*) from fiscal),
 'communications',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (select * from messages order by id limit 100)x),
 'communication_count',(select count(*) from messages),
 'evidence',(select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from (select * from evidence order by id limit 100)x),
 'evidence_count_visible',(select count(*) from evidence),
 'attestation_count_visible',(select count(*) from public.document_attestations a where a.organization_id=org and a.evidence_id in(select id from evidence) and a.status='signed')
 ) into answer;
 return answer;
end $$;
revoke all on function public.dispatch_integration_summary(uuid,uuid) from public,anon,authenticated;
grant execute on function public.dispatch_integration_summary(uuid,uuid) to authenticated;

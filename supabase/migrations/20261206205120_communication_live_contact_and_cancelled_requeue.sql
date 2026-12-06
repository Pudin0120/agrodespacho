alter table public.communication_outbox drop constraint communication_outbox_organization_id_event_kind_source_id_e_key;
create unique index communication_event_dedup on public.communication_outbox(organization_id,event_kind,source_id,event_version,party_id,channel) where status<>'cancelled';
create or replace function private.communication_ready(org uuid,message_id uuid) returns public.communication_outbox language plpgsql stable security invoker set search_path='' as $$
declare q public.communication_outbox%rowtype;c public.communication_consents%rowtype;t public.communication_templates%rowtype;src jsonb;
begin
 select * into strict q from public.communication_outbox where organization_id=org and id=message_id;
 select * into strict c from public.communication_consents where organization_id=org and id=q.consent_id;
 select * into strict t from public.communication_templates where organization_id=org and id=q.template_id;
 if c.status<>'granted' or c.revision<>q.consent_revision or c.address<>q.recipient_address then raise exception 'communication consent changed or revoked' using errcode='22023';end if;
 if not exists(select 1 from public.parties x where x.organization_id=org and x.id=q.party_id and x.active and (case when q.channel='whatsapp' then x.phone else x.email end)=c.address) then raise exception 'communication contact changed' using errcode='22023';end if;
 if t.status<>'approved' then raise exception 'communication template not approved' using errcode='22023';end if;
 src:=private.communication_source(org,q.event_kind,q.source_id,q.party_id);
 if src->>'version'<>q.event_version or src->'parameters' is distinct from q.parameters then raise exception 'communication source state changed' using errcode='22023';end if;
 return q;
end $$;
revoke all on function private.communication_ready(uuid,uuid) from public,anon,authenticated;
create view public.communication_candidates with(security_invoker=true) as
select d.organization_id,d.id source_id,d.driver_id party_id,case d.status when 'reserved' then 'dispatch_reserved' when 'in_transit' then 'dispatch_departed' else 'dispatch_completed' end event_kind,coalesce(d.reference,d.id::text) label,d.scheduled_date business_date from public.dispatches d where d.status in ('reserved','in_transit','delivered','delivered_with_exceptions')
union
select d.organization_id,d.id,s.customer_id,case d.status when 'reserved' then 'dispatch_reserved' when 'in_transit' then 'dispatch_departed' else 'dispatch_completed' end,coalesce(d.reference,d.id::text),d.scheduled_date from public.dispatches d join public.dispatch_stops s on s.organization_id=d.organization_id and s.dispatch_id=d.id where d.status in ('reserved','in_transit','delivered','delivered_with_exceptions')
union all
select organization_id,id,supplier_id,'producer_approved',coalesce(reference,id::text),business_date from public.producer_settlements where status='approved'
union all
select organization_id,id,beneficiary_id,'transport_settled',id::text,(approved_at at time zone 'America/Bogota')::date from public.transport_contracts where status='settled';
revoke all on public.communication_candidates from public,anon,authenticated;
grant select on public.communication_candidates to authenticated;

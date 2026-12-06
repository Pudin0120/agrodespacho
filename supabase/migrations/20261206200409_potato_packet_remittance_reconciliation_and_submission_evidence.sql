create or replace view public.potato_collection_register with(security_invoker=true) as SELECT a.organization_id,
    a.id AS assessment_id,
    a.source_id,
    s.id AS settlement_id,
    a.party_id,
    a.product_id,
    a.lot_id,
    b.lot_code,
    pr.name AS product_name,
    pr.variety,
    p.display_name AS supplier_name,
    p.document_type,
    p.document_number,
    p.phone,
    po.business_date AS purchase_date,
    a.business_date AS assessment_date,
        CASE
            WHEN a.decision = 'applicable'::text THEN f.business_date
            ELSE po.business_date
        END AS collection_date,
    b.received_kg AS quantity_kg,
    a.original_base AS purchase_value,
    a.decision,
    a.amount AS assessed_amount,
    a.evidence_reference AS assessment_evidence,
    f.obligation_id,
    f.due_date,
    f.amount_due,
    f.remitted,
    f.posted,
    f.status AS obligation_status,
    COALESCE(x.unposted, 0::numeric) AS unposted_remittances,
    d.id AS detail_id,
    d.status AS detail_status,
    d.origin_municipality_code,
    d.origin_municipality,
    d.supplier_address,
    d.evidence_reference AS detail_evidence,
        CASE
            WHEN l.id IS NULL OR s.id IS NULL OR b.id IS NULL OR a.source_kind <> 'producer_line'::text OR s.modality <> 'direct'::text OR l.source_kind <> 'receipt'::text OR b.purchase_line_id IS NULL OR l.quantity <> b.received_qty OR po.id IS NULL THEN 'unsupported_source'::text
            WHEN a.decision = 'applicable'::text AND (a.rate_percent <> 1::numeric OR a.taxable_base <> a.original_base OR a.amount <> round(a.original_base * 0.01, 2) OR NOT a.origin_confirmed OR NOT a.collection_stage_confirmed OR NOT a.prior_collection_checked) THEN 'rate_or_base_review'::text
            WHEN a.decision = 'applicable'::text AND (f.obligation_id IS NULL OR f.status <> 'approved'::text OR NOT f.posted) THEN 'obligation_pending'::text
            WHEN a.decision = 'applicable'::text AND date_trunc('month'::text, po.business_date::timestamp with time zone) <> date_trunc('month'::text, f.business_date::timestamp with time zone) THEN 'period_mismatch'::text
            WHEN a.decision <> ALL (ARRAY['applicable'::text, 'prior_collected'::text]) THEN 'scope_review'::text
            WHEN NULLIF(TRIM(BOTH FROM pr.variety), ''::text) IS NULL OR NULLIF(TRIM(BOTH FROM p.document_number), ''::text) IS NULL OR NULLIF(TRIM(BOTH FROM p.phone), ''::text) IS NULL THEN 'catalog_incomplete'::text
            WHEN d.status IS DISTINCT FROM 'approved'::text THEN 'detail_pending'::text
            ELSE 'ready'::text
        END AS readiness
   FROM tax_assessments a
     LEFT JOIN producer_settlement_lines l ON l.organization_id = a.organization_id AND l.id = a.source_id AND a.source_kind = 'producer_line'::text AND NOT l.released
     LEFT JOIN producer_settlements s ON s.organization_id = l.organization_id AND s.id = l.settlement_id AND s.status = 'approved'::text
     LEFT JOIN stock_lots b ON b.organization_id = l.organization_id AND b.id = l.lot_id
     LEFT JOIN purchase_lines pl ON pl.organization_id = b.organization_id AND pl.id = b.purchase_line_id
     LEFT JOIN purchase_orders po ON po.organization_id = pl.organization_id AND po.id = pl.purchase_id
     LEFT JOIN products pr ON pr.organization_id = a.organization_id AND pr.id = a.product_id
     JOIN parties p ON p.organization_id = a.organization_id AND p.id = a.party_id
     LEFT JOIN fiscal_obligation_balances f ON f.organization_id = a.organization_id AND f.assessment_id = a.id AND f.status <> 'rejected'::text
     LEFT JOIN potato_collection_details d ON d.organization_id = a.organization_id AND d.assessment_id = a.id AND (d.status = ANY (ARRAY['draft'::text, 'approved'::text]))
     LEFT JOIN LATERAL ( SELECT sum(r.amount) AS unposted
           FROM fiscal_remittances r
          WHERE r.organization_id = f.organization_id AND r.obligation_id = f.obligation_id AND NOT (EXISTS ( SELECT 1
                   FROM ledger_vouchers v
                  WHERE v.organization_id = r.organization_id AND v.source_kind = 'treasury'::text AND v.source_id = r.event_id AND v.status = 'posted'::text))) x ON true
  WHERE a.tax_kind = 'potato_levy'::text AND a.status = 'approved'::text AND private.has_role(a.organization_id, ARRAY['owner'::text, 'admin'::text, 'accountant'::text]);
create table public.potato_packet_submissions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,packet_id uuid not null,
 submitted_on date not null,external_reference text not null check(length(external_reference) between 3 and 150),evidence_reference text not null check(length(evidence_reference) between 5 and 300),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,packet_id) references public.potato_monthly_packets(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create unique index potato_submission_active on public.potato_packet_submissions(organization_id,packet_id) where status in ('draft','approved');
create unique index potato_submission_ref on public.potato_packet_submissions(organization_id,external_reference) where status<>'rejected';
create index potato_submission_actor on public.potato_packet_submissions(created_by);
create index potato_submission_reviewer on public.potato_packet_submissions(reviewed_by);
alter table public.potato_packet_submissions enable row level security;
revoke all on public.potato_packet_submissions from public,anon,authenticated;
grant select on public.potato_packet_submissions to authenticated;
create policy potato_submission_read on public.potato_packet_submissions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger potato_submission_audit after insert or update on public.potato_packet_submissions for each row execute function private.audit_change();
create view public.potato_packet_status with(security_invoker=true) as
select j.id,j.organization_id,j.month_start,j.due_date,j.row_count,j.purchase_value,j.levy_total,j.status,j.created_at,j.created_by,j.review_note,j.payload_sha256,
coalesce(x.remitted,0) remitted,coalesce(x.outstanding,0) outstanding,coalesce(x.unposted,0) unposted_remittances,
case when j.status<>'approved' then 'review_pending' when coalesce(x.outstanding,0)>0 then 'payment_pending' when coalesce(x.unposted,0)>0 then 'payment_posting_pending' else 'payment_reconciled' end payment_state,
s.id submission_id,s.status submission_status,s.submitted_on,s.external_reference,s.evidence_reference,
case when s.status='approved' then case when s.submitted_on<=j.due_date then 'submitted_on_time' else 'submitted_late' end when (statement_timestamp() at time zone o.timezone)::date>j.due_date then 'deadline_passed' else 'pending_submission' end submission_state
from public.potato_monthly_packets j join public.organizations o on o.id=j.organization_id
left join public.potato_packet_submissions s on s.organization_id=j.organization_id and s.packet_id=j.id and s.status in ('draft','approved')
left join lateral(select sum(r.remitted) remitted,sum(r.amount_due) outstanding,sum(r.unposted_remittances) unposted from jsonb_array_elements(j.payload->'rows') x join public.potato_collection_register r on r.organization_id=j.organization_id and r.assessment_id=(x->>'assessment_id')::uuid and r.obligation_id=(x->>'obligation_id')::uuid)x on true;
revoke all on public.potato_packet_status from public,anon,authenticated;
grant select on public.potato_packet_status to authenticated;
create function private.potato_submission_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;j public.potato_monthly_packets%rowtype;s public.potato_packet_submissions%rowtype;rid uuid;today date;day_value date;ref_value text;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('potato.submit_record','potato.submit_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid potato submission' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='potato.submit_record' then
  if (p-array['packet_id','submitted_on','external_reference','evidence_reference','confirmed_external_submission'])<>'{}'::jsonb or p->'confirmed_external_submission' is distinct from 'true'::jsonb then raise exception 'actual external submission confirmation required' using errcode='22023';end if;
  select * into strict j from public.potato_monthly_packets where organization_id=org and id=(p->>'packet_id')::uuid and status='approved';
  if private.potato_packet_payload(org,j.month_start,j.due_date,j.payload->'collector',j.payload->>'scope_note') is distinct from j.payload then raise exception 'approved packet differs from live register; manual correction required' using errcode='22023';end if;
  day_value:=(p->>'submitted_on')::date;ref_value:=upper(private.catalog_text(p->>'external_reference',150,true));note_value:=private.catalog_text(p->>'evidence_reference',300,true);
  if day_value is null or day_value<j.month_start+interval '1 month' or day_value>today then raise exception 'invalid submission date' using errcode='22023';end if;
  insert into public.potato_packet_submissions(organization_id,packet_id,submitted_on,external_reference,evidence_reference,created_by) values(org,j.id,day_value,ref_value,note_value,actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid submission review' using errcode='22023';end if;
  select * into strict s from public.potato_packet_submissions where organization_id=org and id=(p->>'id')::uuid and status='draft';
  if s.created_by=actor then raise exception 'independent potato review required' using errcode='42501';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'review note required' using errcode='22023';end if;
  select * into strict j from public.potato_monthly_packets where organization_id=org and id=s.packet_id and status='approved';
  if p->>'decision'='approved' and private.potato_packet_payload(org,j.month_start,j.due_date,j.payload->'collector',j.payload->>'scope_note') is distinct from j.payload then raise exception 'approved packet differs from live register; manual correction required' using errcode='22023';end if;
  rid:=s.id;update public.potato_packet_submissions set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.potato_submission_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.potato_submission_command(uuid,uuid,text,jsonb) to authenticated;
create function public.potato_submission_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.potato_submission_command(org,req,act,p)$$;
revoke all on function public.potato_submission_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.potato_submission_command(uuid,uuid,text,jsonb) to authenticated;

create table public.potato_collection_details(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,assessment_id uuid not null,
 origin_municipality_code text not null check(origin_municipality_code~'^[0-9]{5}$'),origin_municipality text not null check(length(origin_municipality) between 2 and 120),
 supplier_address text not null check(length(supplier_address) between 3 and 200),evidence_reference text not null check(length(evidence_reference) between 5 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,assessment_id) references public.tax_assessments(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create unique index potato_detail_active on public.potato_collection_details(organization_id,assessment_id) where status in ('draft','approved');
create index potato_detail_actor on public.potato_collection_details(created_by);
create index potato_detail_reviewer on public.potato_collection_details(reviewed_by);
alter table public.potato_collection_details enable row level security;
revoke all on public.potato_collection_details from public,anon,authenticated;
grant select on public.potato_collection_details to authenticated;
create policy potato_detail_read on public.potato_collection_details for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger potato_detail_audit after insert or update on public.potato_collection_details for each row execute function private.audit_change();

create view public.potato_collection_register with(security_invoker=true) as
select a.organization_id,a.id assessment_id,a.source_id,s.id settlement_id,a.party_id,a.product_id,a.lot_id,b.lot_code,pr.name product_name,pr.variety,
 p.display_name supplier_name,p.document_type,p.document_number,p.phone,
 po.business_date purchase_date,a.business_date assessment_date,
 case when a.decision='applicable' then f.business_date else po.business_date end collection_date,
 b.received_kg quantity_kg,a.original_base purchase_value,a.decision,a.amount assessed_amount,a.evidence_reference assessment_evidence,
 f.obligation_id,f.due_date,f.amount_due,f.remitted,f.posted,f.status obligation_status,
 coalesce(x.unposted,0) unposted_remittances,
 d.id detail_id,d.status detail_status,d.origin_municipality_code,d.origin_municipality,d.supplier_address,d.evidence_reference detail_evidence,
 case when a.source_kind<>'producer_line' or s.modality<>'direct' or l.source_kind<>'receipt' or b.purchase_line_id is null or l.quantity<>b.received_qty or po.id is null then 'unsupported_source'
 when a.decision='applicable' and (a.rate_percent<>1 or a.taxable_base<>a.original_base or a.amount<>round(a.original_base*0.01,2) or not a.origin_confirmed or not a.collection_stage_confirmed or not a.prior_collection_checked) then 'rate_or_base_review'
 when a.decision='applicable' and (f.obligation_id is null or f.status<>'approved' or not f.posted) then 'obligation_pending'
 when a.decision='applicable' and date_trunc('month',po.business_date)<>date_trunc('month',f.business_date) then 'period_mismatch'
 when a.decision not in ('applicable','prior_collected') then 'scope_review'
 when nullif(trim(pr.variety),'') is null or nullif(trim(p.document_number),'') is null or nullif(trim(p.phone),'') is null then 'catalog_incomplete'
 when d.status is distinct from 'approved' then 'detail_pending' else 'ready' end readiness
from public.tax_assessments a
left join public.producer_settlement_lines l on l.organization_id=a.organization_id and l.id=a.source_id and a.source_kind='producer_line' and not l.released
left join public.producer_settlements s on s.organization_id=l.organization_id and s.id=l.settlement_id and s.status='approved'
left join public.stock_lots b on b.organization_id=l.organization_id and b.id=l.lot_id
left join public.purchase_lines pl on pl.organization_id=b.organization_id and pl.id=b.purchase_line_id
left join public.purchase_orders po on po.organization_id=pl.organization_id and po.id=pl.purchase_id
left join public.products pr on pr.organization_id=a.organization_id and pr.id=a.product_id
join public.parties p on p.organization_id=a.organization_id and p.id=a.party_id
left join public.fiscal_obligation_balances f on f.organization_id=a.organization_id and f.assessment_id=a.id and f.status<>'rejected'
left join public.potato_collection_details d on d.organization_id=a.organization_id and d.assessment_id=a.id and d.status in ('draft','approved')
left join lateral(select sum(r.amount) unposted from public.fiscal_remittances r where r.organization_id=f.organization_id and r.obligation_id=f.obligation_id and not exists(select 1 from public.ledger_vouchers v where v.organization_id=r.organization_id and v.source_kind='treasury' and v.source_id=r.event_id and v.status='posted'))x on true
where a.tax_kind='potato_levy' and a.status='approved' and private.has_role(a.organization_id,array['owner','admin','accountant']);
revoke all on public.potato_collection_register from public,anon,authenticated;
grant select on public.potato_collection_register to authenticated;

create table public.potato_monthly_packets(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),month_start date not null check(extract(day from month_start)=1),
 due_date date not null check(due_date>month_start+interval '1 month'-interval '1 day' and due_date<month_start+interval '2 months'),
 row_count integer not null check(row_count between 1 and 500),purchase_value numeric not null check(purchase_value>=0),levy_total numeric not null check(levy_total>=0),
 payload jsonb not null check(jsonb_typeof(payload)='object'),payload_sha256 text not null check(payload_sha256~'^[0-9a-f]{64}$'),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create unique index potato_packet_active on public.potato_monthly_packets(organization_id,month_start) where status in ('draft','approved');
create index potato_packet_actor on public.potato_monthly_packets(created_by);
create index potato_packet_reviewer on public.potato_monthly_packets(reviewed_by);
alter table public.potato_monthly_packets enable row level security;
revoke all on public.potato_monthly_packets from public,anon,authenticated;
grant select on public.potato_monthly_packets to authenticated;
create policy potato_packet_read on public.potato_monthly_packets for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger potato_packet_audit after insert or update on public.potato_monthly_packets for each row execute function private.audit_change();

create function private.potato_packet_payload(org uuid,month_value date,due_value date,collector jsonb,scope_note text) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare rows_value jsonb;n int;total numeric;levy numeric;
begin
 if jsonb_typeof(collector) is distinct from 'object' or (collector-array['name','identification','municipality_code','address','phone','calendar_reference'])<>'{}'::jsonb or coalesce(collector->>'identification','')!~'^[0-9-]{3,20}$' or coalesce(collector->>'municipality_code','')!~'^[0-9]{5}$' then raise exception 'invalid collector details' using errcode='22023';end if;
 perform private.catalog_text(collector->>'name',160,true);perform private.catalog_text(collector->>'address',200,true);perform private.catalog_text(collector->>'phone',40,true);perform private.catalog_text(collector->>'calendar_reference',300,true);
 -- Deliberately only snapshot the assessed, supported direct receipt population.
 if exists(select 1 from public.potato_collection_register r where r.organization_id=org and coalesce(r.purchase_date,r.assessment_date)>=month_value and coalesce(r.purchase_date,r.assessment_date)<month_value+interval '1 month' and r.readiness<>'ready') then raise exception 'potato register contains unresolved assessments' using errcode='22023';end if;
 if exists(select 1 from public.tax_assessments a where a.organization_id=org and a.tax_kind='potato_levy' and a.status='draft' and a.business_date>=month_value and a.business_date<month_value+interval '1 month') then raise exception 'potato assessment review pending' using errcode='22023';end if;
 if exists(select 1 from public.potato_collection_register r where r.organization_id=org and r.purchase_date>=month_value and r.purchase_date<month_value+interval '1 month' and r.decision='applicable' and r.due_date is distinct from due_value) then raise exception 'levy due dates differ from reviewed deadline' using errcode='22023';end if;
 select count(*),coalesce(sum(purchase_value),0),coalesce(sum(assessed_amount),0),jsonb_agg(jsonb_build_object('assessment_id',assessment_id,'obligation_id',obligation_id,'detail_id',detail_id,'lot_code',lot_code,'supplier_name',supplier_name,'supplier_document',document_number,'supplier_document_type',document_type,'supplier_phone',phone,'supplier_address',supplier_address,'variety',variety,'origin_municipality_code',origin_municipality_code,'origin_municipality',origin_municipality,'purchase_date',purchase_date,'collection_date',collection_date,'quantity_kg',quantity_kg::text,'purchase_value',purchase_value::text,'report_base',case when decision='prior_collected' then '0' else purchase_value::text end,'levy',assessed_amount::text,'decision',decision,'evidence',detail_evidence,'assessment_evidence',assessment_evidence) order by assessment_id)
 into n,total,levy,rows_value from public.potato_collection_register where organization_id=org and purchase_date>=month_value and purchase_date<month_value+interval '1 month' and readiness='ready';
 if n not between 1 and 500 then raise exception 'monthly packet requires 1 to 500 supported rows' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_monthly_reconciliation','official_submission',false,'month_start',month_value,'reviewed_deadline',due_value,'collector',collector,'scope_note',scope_note,'row_count',n,'purchase_value',total::text,'levy_total',levy::text,'rows',rows_value);
end $$;
revoke all on function private.potato_packet_payload(uuid,date,date,jsonb,text) from public,anon,authenticated;
create function private.potato_collection_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;r public.potato_collection_register%rowtype;d public.potato_collection_details%rowtype;j public.potato_monthly_packets%rowtype;rid uuid;today date;m date;due date;note_value text;packet jsonb;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('potato.detail','potato.detail_review','potato.packet','potato.packet_review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid potato command' using errcode='22023';end if;
 select (clock_timestamp() at time zone timezone)::date into strict today from public.organizations where id=org and currency_code='COP' for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='potato.detail' then
  if (p-array['assessment_id','origin_municipality_code','origin_municipality','supplier_address','evidence_reference'])<>'{}'::jsonb then raise exception 'invalid potato detail' using errcode='22023';end if;
  select * into strict r from public.potato_collection_register where organization_id=org and assessment_id=(p->>'assessment_id')::uuid;
  if r.readiness not in ('detail_pending','catalog_incomplete') then raise exception 'potato source not ready for detail' using errcode='22023';end if;
  insert into public.potato_collection_details(organization_id,assessment_id,origin_municipality_code,origin_municipality,supplier_address,evidence_reference,created_by) values(org,r.assessment_id,p->>'origin_municipality_code',private.catalog_text(p->>'origin_municipality',120,true),private.catalog_text(p->>'supplier_address',200,true),private.catalog_text(p->>'evidence_reference',300,true),actor) returning id into rid;
 elsif act='potato.packet' then
  if (p-array['month_start','due_date','collector','scope_note','scope_confirmed'])<>'{}'::jsonb or p->'scope_confirmed' is distinct from 'true'::jsonb then raise exception 'explicit register scope confirmation required' using errcode='22023';end if;
  m:=(p->>'month_start')::date;due:=(p->>'due_date')::date;note_value:=private.catalog_text(p->>'scope_note',500,true);
  if m is null or extract(day from m)<>1 or m>=date_trunc('month',today)::date or due is null or due<m+interval '1 month' or due>=m+interval '2 months' or length(note_value)<5 then raise exception 'invalid monthly packet period or deadline' using errcode='22023';end if;
  packet:=private.potato_packet_payload(org,m,due,p->'collector',note_value);
  insert into public.potato_monthly_packets(organization_id,month_start,due_date,row_count,purchase_value,levy_total,payload,payload_sha256,created_by) values(org,m,due,(packet->>'row_count')::int,(packet->>'purchase_value')::numeric,(packet->>'levy_total')::numeric,packet,encode(sha256(convert_to(packet::text,'UTF8')),'hex'),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid potato review' using errcode='22023';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'review note required' using errcode='22023';end if;
  if act='potato.detail_review' then
   select * into strict d from public.potato_collection_details where organization_id=org and id=(p->>'id')::uuid and status='draft';rid:=d.id;
   if d.created_by=actor then raise exception 'independent potato review required' using errcode='42501';end if;
   update public.potato_collection_details set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   select * into strict j from public.potato_monthly_packets where organization_id=org and id=(p->>'id')::uuid and status='draft';rid:=j.id;
   if j.created_by=actor then raise exception 'independent potato review required' using errcode='42501';end if;
   if p->>'decision'='approved' and private.potato_packet_payload(org,j.month_start,j.due_date,j.payload->'collector',j.payload->>'scope_note') is distinct from j.payload then raise exception 'monthly packet changed; reject and prepare again' using errcode='22023';end if;
   update public.potato_monthly_packets set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.potato_collection_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.potato_collection_command(uuid,uuid,text,jsonb) to authenticated;
create function public.potato_collection_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.potato_collection_command(org,req,act,p)$$;
revoke all on function public.potato_collection_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.potato_collection_command(uuid,uuid,text,jsonb) to authenticated;

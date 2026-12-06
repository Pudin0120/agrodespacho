create table public.external_fiscal_reviews(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,calculation_id uuid not null,
 document_kind text not null check(document_kind in ('sale_invoice','support_document','credit_note','debit_note','support_adjustment')),
 fiscal_number text not null check(fiscal_number~'^[A-Z0-9-]{1,80}$' and fiscal_number not like 'INT-%'),
 fiscal_code text not null check(fiscal_code~'^[0-9a-f]{96}$'),
 code_kind text not null check(code_kind in ('CUFE','CUDE','CUDS')),
 issuer_document text not null check(issuer_document~'^[0-9A-Z-]{3,32}$'),
 party_document text not null check(party_document~'^[0-9A-Z-]{3,32}$'),
 issued_on date not null,validated_at timestamptz not null,consulted_at timestamptz not null,
 validation_reference text not null check(length(trim(validation_reference)) between 5 and 300),
 original_review_id uuid,original_fiscal_code text check(original_fiscal_code~'^[0-9a-f]{96}$'),
 evidence_id uuid not null,evidence_sha256 text not null check(evidence_sha256~'^[0-9a-f]{64}$'),
 calculation_sha256 text not null check(calculation_sha256~'^[0-9a-f]{64}$'),
 declared_net numeric(20,2) not null check(declared_net>=0),declared_vat numeric(20,2) not null check(declared_vat>=0),
 declared_total numeric(20,2) not null check(declared_total>0 and declared_total=declared_net+declared_vat),
 expected_net numeric(20,2) not null,expected_vat numeric(20,2) not null,expected_total numeric(20,2) not null,
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 note text not null check(length(trim(note)) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),
 foreign key(organization_id,document_id) references public.business_documents(organization_id,id),
 foreign key(organization_id,calculation_id) references public.document_fiscal_calculations(organization_id,id),
 foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 foreign key(organization_id,original_review_id) references public.external_fiscal_reviews(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((document_kind in ('credit_note','debit_note','support_adjustment'))=(original_review_id is not null and original_fiscal_code is not null)),
 check(code_kind=case document_kind when 'sale_invoice' then 'CUFE' when 'support_document' then 'CUDS' when 'support_adjustment' then 'CUDS' else 'CUDE' end),
 check(status<>'approved' or (declared_net=expected_net and declared_vat=expected_vat and declared_total=expected_total))
);
create unique index external_fiscal_active_doc on public.external_fiscal_reviews(organization_id,document_id) where status in ('draft','approved');
create unique index external_fiscal_active_code on public.external_fiscal_reviews(organization_id,fiscal_code) where status in ('draft','approved');
create unique index external_fiscal_active_number on public.external_fiscal_reviews(organization_id,issuer_document,document_kind,fiscal_number) where status in ('draft','approved');
create index external_fiscal_calculation on public.external_fiscal_reviews(organization_id,calculation_id);
create index external_fiscal_evidence on public.external_fiscal_reviews(organization_id,evidence_id);
create index external_fiscal_original on public.external_fiscal_reviews(organization_id,original_review_id);
create index external_fiscal_creator on public.external_fiscal_reviews(created_by);
create index external_fiscal_reviewer on public.external_fiscal_reviews(reviewed_by);
alter table public.external_fiscal_reviews enable row level security;
revoke all on public.external_fiscal_reviews from public,anon,authenticated;
grant select on public.external_fiscal_reviews to authenticated;
create policy external_fiscal_read on public.external_fiscal_reviews for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger external_fiscal_audit after insert or update on public.external_fiscal_reviews for each row execute function private.audit_change();
create function private.external_fiscal_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;d public.business_documents%rowtype;c public.document_fiscal_calculations%rowtype;e public.evidence_files%rowtype;r public.external_fiscal_reviews%rowtype;o public.external_fiscal_reviews%rowtype;rid uuid;today date;tz text;v text;k text;day_value date;validated timestamptz;consulted timestamptz;issuer text;party text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('external_fiscal.prepare','external_fiscal.review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid external fiscal command' using errcode='22023';end if;
 select timezone into strict tz from public.organizations where id=org and currency_code='COP' for update;
 today:=(clock_timestamp() at time zone tz)::date;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='external_fiscal.prepare' then
  if (p-array['document_id','calculation_id','fiscal_number','fiscal_code','issuer_document','party_document','issued_on','validated_at','consulted_at','validation_reference','original_fiscal_code','evidence_id','declared_net','declared_vat','declared_total','note'])<>'{}'::jsonb then raise exception 'invalid external fiscal fields' using errcode='22023';end if;
  select * into strict d from public.business_documents where organization_id=org and id=(p->>'document_id')::uuid and status='prepared' and document_kind in ('sale_invoice','support_document','credit_note','debit_note','support_adjustment');
  select * into strict c from public.document_fiscal_calculations where organization_id=org and id=(p->>'calculation_id')::uuid and document_id=d.id and status='approved';
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'evidence_id')::uuid and business_document_id=d.id and category='invoice_original' and status='approved' and verified_at is not null;
  issuer:=upper(trim(p->>'issuer_document'));party:=upper(trim(p->>'party_document'));
  if party is distinct from upper(trim(d.party_snapshot->>'document_number')) then raise exception 'external fiscal counterparty differs' using errcode='22023';end if;
  if coalesce(p->>'issued_on','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid external issue date' using errcode='22023';end if;
  day_value:=(p->>'issued_on')::date;
  if day_value<d.source_date or day_value>today then raise exception 'invalid external issue date' using errcode='22023';end if;
  foreach k in array array['validated_at','consulted_at'] loop
   if coalesce(p->>k,'')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'explicit timestamp offset required' using errcode='22023';end if;
  end loop;
  validated:=(p->>'validated_at')::timestamptz;consulted:=(p->>'consulted_at')::timestamptz;
  if (validated at time zone tz)::date<day_value or consulted<validated or consulted>clock_timestamp() then raise exception 'invalid external validation chronology' using errcode='22023';end if;
  foreach v in array array[p->>'declared_net',p->>'declared_vat',p->>'declared_total'] loop
   if coalesce(v,'')!~'^[0-9]{1,15}([.][0-9]{1,2})?$' then raise exception 'invalid external fiscal amount' using errcode='22023';end if;
  end loop;
  if d.original_id is not null then
   select * into strict o from public.external_fiscal_reviews where organization_id=org and document_id=d.original_id and status='approved';
   if o.fiscal_code is distinct from lower(trim(p->>'original_fiscal_code')) or o.issuer_document<>issuer or o.party_document<>party or day_value<o.issued_on then raise exception 'external fiscal original mismatch' using errcode='22023';end if;
  elsif nullif(trim(p->>'original_fiscal_code'),'') is not null then raise exception 'original fiscal reference not applicable' using errcode='22023';end if;
  insert into public.external_fiscal_reviews(organization_id,document_id,calculation_id,document_kind,fiscal_number,fiscal_code,code_kind,issuer_document,party_document,issued_on,validated_at,consulted_at,validation_reference,original_review_id,original_fiscal_code,evidence_id,evidence_sha256,calculation_sha256,declared_net,declared_vat,declared_total,expected_net,expected_vat,expected_total,note,created_by)
  values(org,d.id,c.id,d.document_kind,upper(trim(p->>'fiscal_number')),lower(trim(p->>'fiscal_code')),case d.document_kind when 'sale_invoice' then 'CUFE' when 'support_document' then 'CUDS' when 'support_adjustment' then 'CUDS' else 'CUDE' end,issuer,party,day_value,validated,consulted,private.catalog_text(p->>'validation_reference',300,true),o.id,o.fiscal_code,e.id,e.declared_sha256,c.payload_sha256,(p->>'declared_net')::numeric,(p->>'declared_vat')::numeric,(p->>'declared_total')::numeric,c.net_amount,c.vat_amount,c.commercial_total,private.catalog_text(p->>'note',500,true),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid external fiscal review' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict r from public.external_fiscal_reviews where organization_id=org and id=rid and status='draft';
  if r.created_by=actor then raise exception 'independent external fiscal review required' using errcode='42501';end if;
  if p->>'decision'='approved' then
   if not exists(select 1 from public.document_fiscal_calculations x where x.organization_id=org and x.id=r.calculation_id and x.document_id=r.document_id and x.status='approved' and x.payload_sha256=r.calculation_sha256 and x.net_amount=r.expected_net and x.vat_amount=r.expected_vat and x.commercial_total=r.expected_total) then raise exception 'external fiscal calculation changed' using errcode='22023';end if;
   if not exists(select 1 from public.evidence_files x where x.organization_id=org and x.id=r.evidence_id and x.business_document_id=r.document_id and x.status='approved' and x.verified_at is not null and x.declared_sha256=r.evidence_sha256) then raise exception 'external fiscal evidence changed' using errcode='22023';end if;
   if r.declared_net<>r.expected_net or r.declared_vat<>r.expected_vat or r.declared_total<>r.expected_total then raise exception 'external fiscal amount mismatch' using errcode='22023';end if;
  end if;
  update public.external_fiscal_reviews set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.external_fiscal_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.external_fiscal_command(uuid,uuid,text,jsonb) to authenticated;
create function public.external_fiscal_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.external_fiscal_command(org,req,act,p)$$;
revoke all on function public.external_fiscal_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.external_fiscal_command(uuid,uuid,text,jsonb) to authenticated;
create view public.external_fiscal_status with(security_invoker=true) as
select r.*,d.internal_reference,r.declared_net-r.expected_net net_difference,r.declared_vat-r.expected_vat vat_difference,r.declared_total-r.expected_total total_difference,
 case when c.status is distinct from 'approved' or c.payload_sha256 is distinct from r.calculation_sha256 then 'calculation_changed' when e.status is distinct from 'approved' or e.declared_sha256 is distinct from r.evidence_sha256 then 'evidence_changed' when r.declared_net<>r.expected_net or r.declared_vat<>r.expected_vat or r.declared_total<>r.expected_total then 'amount_difference' else 'matched' end reconciliation,
 (select count(*) from public.sales_tax_posting_status p where p.organization_id=r.organization_id and p.calculation_id=r.calculation_id and p.status='posted') posted_vouchers
from public.external_fiscal_reviews r join public.business_documents d on d.organization_id=r.organization_id and d.id=r.document_id
left join public.document_fiscal_calculations c on c.organization_id=r.organization_id and c.id=r.calculation_id
left join public.evidence_files e on e.organization_id=r.organization_id and e.id=r.evidence_id;
revoke all on public.external_fiscal_status from public,anon,authenticated;
grant select on public.external_fiscal_status to authenticated;

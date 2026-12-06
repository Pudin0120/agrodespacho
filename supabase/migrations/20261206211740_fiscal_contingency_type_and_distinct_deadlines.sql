alter table public.external_fiscal_reviews drop constraint external_fiscal_reviews_check4;
alter table public.external_fiscal_reviews add constraint external_fiscal_code_document_kind check((document_kind='sale_invoice' and code_kind in ('CUFE','CUDE')) or (document_kind in ('support_document','support_adjustment') and code_kind='CUDS') or (document_kind in ('credit_note','debit_note') and code_kind='CUDE'));
create or replace function private.external_fiscal_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;d public.business_documents%rowtype;c public.document_fiscal_calculations%rowtype;e public.evidence_files%rowtype;r public.external_fiscal_reviews%rowtype;o public.external_fiscal_reviews%rowtype;rid uuid;today date;tz text;v text;k text;day_value date;transmitted timestamptz;validated timestamptz;consulted timestamptz;issuer text;party text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('external_fiscal.prepare','external_fiscal.review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid external fiscal command' using errcode='22023';end if;
 select timezone into strict tz from public.organizations where id=org and currency_code='COP' for update;
 today:=(clock_timestamp() at time zone tz)::date;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='external_fiscal.prepare' then
  if (p-array['document_id','calculation_id','fiscal_number','fiscal_code','code_kind','issuer_document','party_document','issued_on','transmitted_at','transmission_reference','validated_at','consulted_at','validation_reference','original_fiscal_code','original_fiscal_number','original_issued_on','evidence_id','declared_net','declared_vat','declared_total','note'])<>'{}'::jsonb then raise exception 'invalid external fiscal fields' using errcode='22023';end if;
  select * into strict d from public.business_documents where organization_id=org and id=(p->>'document_id')::uuid and status='prepared' and document_kind in ('sale_invoice','support_document','credit_note','debit_note','support_adjustment');
  select * into strict c from public.document_fiscal_calculations where organization_id=org and id=(p->>'calculation_id')::uuid and document_id=d.id and status='approved';
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'evidence_id')::uuid and business_document_id=d.id and category='invoice_original' and status='approved' and verified_at is not null;
  issuer:=upper(trim(p->>'issuer_document'));party:=upper(trim(p->>'party_document'));
  if party is distinct from upper(trim(d.party_snapshot->>'document_number')) then raise exception 'external fiscal counterparty differs' using errcode='22023';end if;
  if coalesce(p->>'issued_on','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid external issue date' using errcode='22023';end if;
  day_value:=(p->>'issued_on')::date;
  if day_value<d.source_date or day_value>today then raise exception 'invalid external issue date' using errcode='22023';end if;
  foreach k in array array['transmitted_at','validated_at','consulted_at'] loop
   if coalesce(p->>k,'')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'explicit timestamp offset required' using errcode='22023';end if;
  end loop;
  transmitted:=(p->>'transmitted_at')::timestamptz;validated:=(p->>'validated_at')::timestamptz;consulted:=(p->>'consulted_at')::timestamptz;
  if (transmitted at time zone tz)::date<day_value or transmitted>validated or consulted<validated or consulted>clock_timestamp() then raise exception 'invalid external validation chronology' using errcode='22023';end if;
  foreach v in array array[p->>'declared_net',p->>'declared_vat',p->>'declared_total'] loop
   if coalesce(v,'')!~'^[0-9]{1,15}([.][0-9]{1,2})?$' then raise exception 'invalid external fiscal amount' using errcode='22023';end if;
  end loop;
  if d.original_id is not null then
   select * into strict o from public.external_fiscal_reviews where organization_id=org and document_id=d.original_id and status='approved';
   if d.document_kind in ('credit_note','debit_note') and o.code_kind<>'CUFE' then raise exception 'notes on transcribed invoices require separate technical review' using errcode='22023';end if;
   if o.fiscal_code is distinct from lower(trim(p->>'original_fiscal_code')) or o.fiscal_number is distinct from upper(trim(p->>'original_fiscal_number')) or o.issued_on is distinct from (p->>'original_issued_on')::date or o.issuer_document<>issuer or o.party_document<>party or day_value<o.issued_on then raise exception 'external fiscal original mismatch' using errcode='22023';end if;
  elsif nullif(trim(p->>'original_fiscal_code'),'') is not null or nullif(trim(p->>'original_fiscal_number'),'') is not null or nullif(trim(p->>'original_issued_on'),'') is not null then raise exception 'original fiscal reference not applicable' using errcode='22023';end if;
  insert into public.external_fiscal_reviews(organization_id,document_id,calculation_id,document_kind,fiscal_number,fiscal_code,code_kind,issuer_document,party_document,issued_on,transmitted_at,transmission_reference,validated_at,consulted_at,validation_reference,original_review_id,original_fiscal_code,original_fiscal_number,original_issued_on,evidence_id,evidence_sha256,calculation_sha256,declared_net,declared_vat,declared_total,expected_net,expected_vat,expected_total,note,created_by)
  values(org,d.id,c.id,d.document_kind,upper(trim(p->>'fiscal_number')),lower(trim(p->>'fiscal_code')),p->>'code_kind',issuer,party,day_value,transmitted,private.catalog_text(p->>'transmission_reference',300,true),validated,consulted,private.catalog_text(p->>'validation_reference',300,true),o.id,o.fiscal_code,o.fiscal_number,o.issued_on,e.id,e.declared_sha256,c.payload_sha256,(p->>'declared_net')::numeric,(p->>'declared_vat')::numeric,(p->>'declared_total')::numeric,c.net_amount,c.vat_amount,c.commercial_total,private.catalog_text(p->>'note',500,true),actor) returning id into rid;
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
create or replace function private.fiscal_external_identity_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare i public.fiscal_issuer_identities%rowtype;f public.fiscal_outage_cases%rowtype;
begin
 if new.status='rejected' then return new;end if;
 select * into strict i from public.fiscal_issuer_identities where organization_id=new.organization_id and status='approved' and nit=new.issuer_document and new.issued_on between valid_from and valid_to;
 if tg_op='UPDATE' and old.issuer_identity_id is distinct from i.id then raise exception 'reviewed issuer identity changed' using errcode='22023';end if;
 new.issuer_identity_id:=i.id;
 select * into f from public.fiscal_outage_cases where organization_id=new.organization_id and document_id=new.document_id and status in ('draft','approved');
 if found then
  if f.status<>'approved' or f.restored_at is null or f.issuer_identity_id<>i.id or new.transmitted_at<f.restored_at or new.issued_on<>(f.issued_at at time zone 'America/Bogota')::date then raise exception 'reviewed restored fiscal outage required' using errcode='22023';end if;
  if f.cause='dian_technology' and new.fiscal_number<>f.contingency_number then raise exception 'contingency invoice number mismatch' using errcode='22023';end if;
  new.outage_id:=f.id;
 end if;
 if new.code_kind is distinct from (case when new.document_kind='sale_invoice' and f.cause='issuer_technology' then 'CUDE' when new.document_kind='sale_invoice' then 'CUFE' when new.document_kind in ('support_document','support_adjustment') then 'CUDS' else 'CUDE' end) then raise exception 'external fiscal code type mismatch' using errcode='22023';end if;
 return new;
end $$;
create or replace view public.fiscal_outage_worklist with(security_invoker=true) as
select f.*,d.internal_reference,(case when f.cause='dian_technology' then (((f.restored_at at time zone 'America/Bogota')::date+1)::timestamp at time zone 'America/Bogota')+interval '48 hours' else f.restored_at+interval '48 hours' end) deadline_at,r.id external_review_id,r.validated_at,
case when f.status<>'approved' then f.status when f.restored_at is null then 'awaiting_restoration' when r.status='approved' then case when r.transmitted_at<=(case when f.cause='dian_technology' then (((f.restored_at at time zone 'America/Bogota')::date+1)::timestamp at time zone 'America/Bogota')+interval '48 hours' else f.restored_at+interval '48 hours' end) then 'transmitted_within_reference' else 'transmitted_after_reference' end when clock_timestamp()>(case when f.cause='dian_technology' then (((f.restored_at at time zone 'America/Bogota')::date+1)::timestamp at time zone 'America/Bogota')+interval '48 hours' else f.restored_at+interval '48 hours' end) then 'overdue' else 'awaiting_external_validation' end readiness,r.transmitted_at
from public.fiscal_outage_cases f join public.business_documents d on d.organization_id=f.organization_id and d.id=f.document_id
left join public.external_fiscal_reviews r on r.organization_id=f.organization_id and r.outage_id=f.id and r.status='approved';

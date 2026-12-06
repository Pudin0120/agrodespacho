create table public.fiscal_issuer_identities(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 nit text not null check(nit~'^[0-9]{5,15}$'),legal_name text not null check(length(trim(legal_name)) between 3 and 180),
 evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 valid_from date not null,valid_to date not null check(valid_to>=valid_from),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create table public.fiscal_outage_cases(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,issuer_identity_id uuid not null,
 cause text not null check(cause in ('issuer_technology','dian_technology')),
 started_at timestamptz not null,issued_at timestamptz not null check(issued_at>=started_at),
 source_reference text not null check(length(trim(source_reference)) between 5 and 300),
 delivery_reference text not null check(length(trim(delivery_reference)) between 5 and 300),
 contingency_number text not null check(contingency_number~'^[A-Z0-9-]{1,80}$' and contingency_number not like 'INT-%'),
 authorization_reference text,
 evidence_id uuid not null,evidence_sha256 text not null check(evidence_sha256~'^[0-9a-f]{64}$'),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 restored_at timestamptz,restoration_reference text,restored_by uuid references auth.users(id),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),
 foreign key(organization_id,document_id) references public.business_documents(organization_id,id),
 foreign key(organization_id,issuer_identity_id) references public.fiscal_issuer_identities(organization_id,id),
 foreign key(organization_id,evidence_id) references public.evidence_files(organization_id,id),
 check((cause='issuer_technology')=(authorization_reference is not null)),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((restored_at is null and restoration_reference is null and restored_by is null) or (restored_at>=issued_at and restoration_reference is not null and restored_by is not null and status='approved'))
);
create unique index fiscal_outage_active_document on public.fiscal_outage_cases(organization_id,document_id) where status in ('draft','approved');
create unique index fiscal_outage_active_number on public.fiscal_outage_cases(organization_id,issuer_identity_id,cause,contingency_number) where status in ('draft','approved');
create index fiscal_outage_identity on public.fiscal_outage_cases(organization_id,issuer_identity_id);
create index fiscal_outage_evidence on public.fiscal_outage_cases(organization_id,evidence_id);
create index fiscal_outage_actor on public.fiscal_outage_cases(created_by);
create index fiscal_outage_reviewer on public.fiscal_outage_cases(reviewed_by);
create index fiscal_outage_restorer on public.fiscal_outage_cases(restored_by);
create index fiscal_issuer_creator on public.fiscal_issuer_identities(created_by);
create index fiscal_issuer_reviewer on public.fiscal_issuer_identities(reviewed_by);
do $$declare t text;begin
 foreach t in array array['fiscal_issuer_identities','fiscal_outage_cases'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy fiscal_evidence_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger fiscal_evidence_audit after insert or update on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
alter table public.external_fiscal_reviews add column issuer_identity_id uuid;
alter table public.external_fiscal_reviews add foreign key(organization_id,issuer_identity_id) references public.fiscal_issuer_identities(organization_id,id);
create index external_fiscal_identity on public.external_fiscal_reviews(organization_id,issuer_identity_id);
alter table public.external_fiscal_reviews add column outage_id uuid;
alter table public.external_fiscal_reviews add foreign key(organization_id,outage_id) references public.fiscal_outage_cases(organization_id,id);
create index external_fiscal_outage on public.external_fiscal_reviews(organization_id,outage_id);
create function private.fiscal_external_identity_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare i public.fiscal_issuer_identities%rowtype;f public.fiscal_outage_cases%rowtype;
begin
 if new.status='rejected' then return new;end if;
 select * into strict i from public.fiscal_issuer_identities where organization_id=new.organization_id and status='approved' and nit=new.issuer_document and new.issued_on between valid_from and valid_to;
 if tg_op='UPDATE' and old.issuer_identity_id is distinct from i.id then raise exception 'reviewed issuer identity changed' using errcode='22023';end if;
 new.issuer_identity_id:=i.id;
 select * into f from public.fiscal_outage_cases where organization_id=new.organization_id and document_id=new.document_id and status in ('draft','approved');
 if found then
  if f.status<>'approved' or f.restored_at is null or f.issuer_identity_id<>i.id or new.validated_at<f.restored_at or new.issued_on<>(f.issued_at at time zone 'America/Bogota')::date then raise exception 'reviewed restored fiscal outage required' using errcode='22023';end if;
  if f.cause='dian_technology' and new.fiscal_number<>f.contingency_number then raise exception 'contingency invoice number mismatch' using errcode='22023';end if;
  new.outage_id:=f.id;
 end if;
 return new;
end $$;
revoke all on function private.fiscal_external_identity_guard() from public,anon,authenticated;
create trigger fiscal_external_identity_guard before insert or update of status on public.external_fiscal_reviews for each row execute function private.fiscal_external_identity_guard();
create function private.fiscal_contingency_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;i public.fiscal_issuer_identities%rowtype;f public.fiscal_outage_cases%rowtype;d public.business_documents%rowtype;e public.evidence_files%rowtype;rid uuid;k text;a timestamptz;b timestamptz;answer jsonb;note_value text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fiscal_identity.prepare','fiscal_identity.review','fiscal_outage.prepare','fiscal_outage.review','fiscal_outage.restore') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid fiscal continuity command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org and currency_code='COP' for update;
 if not found or not private.has_role(org,case when act like 'fiscal_identity.%' or act='fiscal_outage.restore' then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='fiscal_identity.prepare' then
  if (p-array['nit','legal_name','evidence_reference','valid_from','valid_to'])<>'{}'::jsonb then raise exception 'invalid issuer identity fields' using errcode='22023';end if;
  insert into public.fiscal_issuer_identities(organization_id,nit,legal_name,evidence_reference,valid_from,valid_to,created_by)
  values(org,trim(p->>'nit'),private.catalog_text(p->>'legal_name',180,true),private.catalog_text(p->>'evidence_reference',300,true),(p->>'valid_from')::date,(p->>'valid_to')::date,actor) returning id into rid;
 elsif act='fiscal_identity.review' then
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid issuer identity review' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict i from public.fiscal_issuer_identities where organization_id=org and id=rid and status='draft';
  if i.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  if p->>'decision'='approved' and exists(select 1 from public.fiscal_issuer_identities x where x.organization_id=org and x.status='approved' and daterange(x.valid_from,x.valid_to,'[]')&&daterange(i.valid_from,i.valid_to,'[]')) then raise exception 'overlapping approved issuer identity' using errcode='22023';end if;
  update public.fiscal_issuer_identities set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
 elsif act='fiscal_outage.prepare' then
  if (p-array['document_id','cause','started_at','issued_at','source_reference','delivery_reference','contingency_number','authorization_reference','evidence_id'])<>'{}'::jsonb then raise exception 'invalid fiscal outage fields' using errcode='22023';end if;
  foreach k in array array['started_at','issued_at'] loop
   if coalesce(p->>k,'')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'explicit timestamp offset required' using errcode='22023';end if;
  end loop;
  a:=(p->>'started_at')::timestamptz;b:=(p->>'issued_at')::timestamptz;
  if b<a or b>clock_timestamp() then raise exception 'invalid fiscal outage chronology' using errcode='22023';end if;
  select * into strict d from public.business_documents where organization_id=org and id=(p->>'document_id')::uuid and status='prepared' and document_kind='sale_invoice';
  if (b at time zone 'America/Bogota')::date<d.source_date or exists(select 1 from public.external_fiscal_reviews x where x.organization_id=org and x.document_id=d.id and x.status in ('draft','approved')) then raise exception 'fiscal outage source already reconciled or invalid date' using errcode='22023';end if;
  select * into strict i from public.fiscal_issuer_identities where organization_id=org and status='approved' and (b at time zone 'America/Bogota')::date between valid_from and valid_to;
  select * into strict e from public.evidence_files where organization_id=org and id=(p->>'evidence_id')::uuid and business_document_id=d.id and status='approved' and category='invoice_original' and verified_at is not null;
  insert into public.fiscal_outage_cases(organization_id,document_id,issuer_identity_id,cause,started_at,issued_at,source_reference,delivery_reference,contingency_number,authorization_reference,evidence_id,evidence_sha256,created_by)
  values(org,d.id,i.id,p->>'cause',a,b,private.catalog_text(p->>'source_reference',300,true),private.catalog_text(p->>'delivery_reference',300,true),upper(trim(p->>'contingency_number')),case when p->>'cause'='issuer_technology' then private.catalog_text(p->>'authorization_reference',300,true) end,e.id,e.declared_sha256,actor) returning id into rid;
 elsif act='fiscal_outage.review' then
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid fiscal outage review' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict f from public.fiscal_outage_cases where organization_id=org and id=rid and status='draft';
  if f.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  if p->>'decision'='approved' and not exists(select 1 from public.evidence_files x where x.organization_id=org and x.id=f.evidence_id and x.status='approved' and x.verified_at is not null and x.declared_sha256=f.evidence_sha256) then raise exception 'fiscal outage evidence changed' using errcode='22023';end if;
  update public.fiscal_outage_cases set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=private.catalog_text(p->>'note',500,true) where id=rid;
 else
  if (p-array['id','restored_at','restoration_reference'])<>'{}'::jsonb or coalesce(p->>'restored_at','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(Z|[+-][0-9]{2}:[0-9]{2})$' then raise exception 'invalid fiscal restoration fields' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict f from public.fiscal_outage_cases where organization_id=org and id=rid and status='approved' and restored_at is null;
  a:=(p->>'restored_at')::timestamptz;
  if a<f.issued_at or a>clock_timestamp() then raise exception 'invalid fiscal outage chronology' using errcode='22023';end if;
  update public.fiscal_outage_cases set restored_at=a,restoration_reference=private.catalog_text(p->>'restoration_reference',300,true),restored_by=actor where id=rid;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.fiscal_contingency_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_contingency_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_contingency_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_contingency_command(org,req,act,p)$$;
revoke all on function public.fiscal_contingency_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_contingency_command(uuid,uuid,text,jsonb) to authenticated;
create view public.fiscal_outage_worklist with(security_invoker=true) as
select f.*,d.internal_reference,f.restored_at+interval '48 hours' deadline_at,r.id external_review_id,r.validated_at,
case when f.status<>'approved' then f.status when f.restored_at is null then 'awaiting_restoration' when r.status='approved' then case when r.validated_at<=f.restored_at+interval '48 hours' then 'validation_within_reference' else 'validation_after_reference' end when clock_timestamp()>f.restored_at+interval '48 hours' then 'overdue' else 'awaiting_external_validation' end readiness
from public.fiscal_outage_cases f join public.business_documents d on d.organization_id=f.organization_id and d.id=f.document_id
left join public.external_fiscal_reviews r on r.organization_id=f.organization_id and r.outage_id=f.id and r.status='approved';
revoke all on public.fiscal_outage_worklist from public,anon,authenticated;
grant select on public.fiscal_outage_worklist to authenticated;

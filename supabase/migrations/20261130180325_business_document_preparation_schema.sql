-- Internal electronic-document preparation. Internal identifiers are NOT DIAN-authorized numbers.
create table public.document_series(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 document_kind text not null check(document_kind in ('sale_invoice','supplier_invoice','support_document','commission_invoice','credit_note','debit_note','support_adjustment')),
 prefix text not null check(prefix ~ '^[A-Z][A-Z0-9-]{1,15}$'), first_number bigint not null check(first_number>0),
 last_number bigint not null check(last_number>=first_number and last_number<1000000000000),next_number bigint not null,
 valid_from date not null,valid_to date not null check(valid_to>=valid_from),
 authorization_reference text check(length(authorization_reference)<=300),
 status text not null default 'draft' check(status in ('draft','approved','rejected','retired')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(organization_id,prefix),
 check(next_number between first_number and last_number+1),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create table public.business_documents(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 document_kind text not null check(document_kind in ('sale_invoice','supplier_invoice','support_document','commission_invoice','credit_note','debit_note','support_adjustment')),
 source_kind text,source_id uuid,original_id uuid,party_id uuid not null,
 source_date date not null,document_date date not null check(document_date>=source_date),
 currency_code char(3) not null check(currency_code='COP'),
 base_amount numeric(24,2) not null check(base_amount>0),
 party_snapshot jsonb not null check(jsonb_typeof(party_snapshot)='object'),
 issuer_snapshot jsonb not null check(jsonb_typeof(issuer_snapshot)='object'),
 source_snapshot jsonb not null check(jsonb_typeof(source_snapshot)='object'),
 tax_snapshot jsonb not null check(jsonb_typeof(tax_snapshot)='array'),
 evidence_reference text not null check(length(trim(evidence_reference)) between 3 and 300),
 external_number text check(length(trim(external_number)) between 1 and 100),
 external_issue_date date,
 note_direction text check(note_direction in ('increase','decrease')),reason text check(length(trim(reason)) between 3 and 500),
 series_id uuid,internal_number bigint,internal_reference text,
 status text not null default 'draft' check(status in ('draft','prepared','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(organization_id,series_id,internal_number),unique(organization_id,internal_reference),
 foreign key(organization_id,original_id) references public.business_documents(organization_id,id),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,series_id) references public.document_series(organization_id,id),
 check((source_id is null)=(source_kind is null)),
 check((document_kind in ('credit_note','debit_note','support_adjustment') and original_id is not null and source_id is null and note_direction is not null and reason is not null) or (document_kind not in ('credit_note','debit_note','support_adjustment') and original_id is null and source_id is not null and note_direction is null)),
 check((document_kind='supplier_invoice' and external_number is not null and external_issue_date is not null) or (document_kind<>'supplier_invoice' and external_number is null and external_issue_date is null)),
 check((status='prepared' and series_id is not null and internal_number is not null and internal_reference is not null) or (status<>'prepared' and series_id is null and internal_number is null and internal_reference is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index business_document_source_once on public.business_documents(organization_id,source_kind,source_id) where source_id is not null and status<>'rejected';
create unique index supplier_invoice_number_once on public.business_documents(organization_id,party_id,external_number) where document_kind='supplier_invoice' and status<>'rejected';
create index business_documents_original_idx on public.business_documents(organization_id,original_id);
create index business_documents_party_idx on public.business_documents(organization_id,party_id);
create index business_documents_date_idx on public.business_documents(organization_id,document_date);
create table public.document_lines(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,
 line_no integer not null check(line_no>0),description text not null check(length(trim(description)) between 1 and 500),
 quantity numeric(18,3) not null check(quantity>0),unit text not null check(length(unit) between 1 and 20),
 unit_price numeric(24,6) not null check(unit_price>=0),base_amount numeric(24,2) not null check(base_amount>=0),
 source_line_id uuid,product_id uuid,
 unique(organization_id,document_id,line_no),
 foreign key(organization_id,document_id) references public.business_documents(organization_id,id),
 foreign key(organization_id,product_id) references public.products(organization_id,id)
);
create index document_lines_product_idx on public.document_lines(organization_id,product_id);
create table public.document_dispatch_queue(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,
 environment text not null default 'sandbox' check(environment='sandbox'),
 status text not null default 'awaiting_adapter' check(status in ('awaiting_adapter','cancelled')),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 payload_sha256 text not null check(payload_sha256 ~ '^[0-9a-f]{64}$'),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),cancelled_by uuid references auth.users(id),cancelled_at timestamptz,cancellation_reason text,
 unique(organization_id,id),
 foreign key(organization_id,document_id) references public.business_documents(organization_id,id),
 check((status='awaiting_adapter' and cancelled_by is null and cancelled_at is null and cancellation_reason is null) or (status='cancelled' and cancelled_by is not null and cancelled_at is not null and length(trim(cancellation_reason))>=3))
);
create unique index document_queue_active_once on public.document_dispatch_queue(organization_id,document_id) where status='awaiting_adapter';
create index document_queue_document_idx on public.document_dispatch_queue(organization_id,document_id);
do $$ declare t text;begin
 foreach t in array array['document_series','business_documents','document_lines','document_dispatch_queue'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy finance_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
do $$ declare t text;c text;begin
 foreach t in array array['document_series','business_documents','document_dispatch_queue'] loop
 foreach c in array array['created_by','reviewed_by','cancelled_by'] loop
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name=t and column_name=c) then
 execute format('create index %I on public.%I(%I)',t||'_'||c||'_idx',t,c);
 end if;
 end loop;end loop;
end $$;
create view public.business_document_candidates with(security_invoker=true) as
 select d.organization_id,d.source_kind,d.source_id,d.party_id,d.business_date,d.currency_code,d.label,
 case when d.source_kind='commission' then d.commission_amount when d.source_kind='transport' then d.net_amount else d.gross_amount end as base_amount,
 case when d.source_kind='commission' then 'commission_invoice'
 when d.source_kind='receivable' then 'sale_invoice'
 when q.document_route='review_support_document' then 'support_document'
 when q.document_route='review_supplier_invoice' then 'supplier_invoice' end as document_kind,
 case when q.document_route='review_profile' then 'review_profile' else 'ready' end as readiness
 from public.tax_source_documents d join public.tax_document_review_queue q on q.organization_id=d.organization_id and q.source_kind=d.source_kind and q.source_id=d.source_id
 where d.currency_code='COP' and private.has_role(d.organization_id,array['owner','admin','accountant'])
 and (d.source_kind<>'receivable' or exists(select 1 from public.customer_receivables r join public.dispatch_items i on i.organization_id=r.organization_id and i.id=r.dispatch_item_id join public.stock_lots l on l.organization_id=i.organization_id and l.id=i.lot_id join public.purchase_lines p on p.organization_id=l.organization_id and p.id=l.purchase_line_id join public.purchase_orders o on o.organization_id=p.organization_id and o.id=p.purchase_id where r.organization_id=d.organization_id and r.id=d.source_id and o.modality='direct'))
 and (d.source_kind<>'producer' or exists(select 1 from public.producer_settlements s where s.organization_id=d.organization_id and s.id=d.source_id and s.modality='direct' and s.adjustments_amount=0))
 and (case when d.source_kind='commission' then d.commission_amount when d.source_kind='transport' then d.net_amount else d.gross_amount end)>0
 and not exists(select 1 from public.business_documents b where b.organization_id=d.organization_id and b.source_kind=d.source_kind and b.source_id=d.source_id and b.status<>'rejected');
revoke all on public.business_document_candidates from public,anon,authenticated;
grant select on public.business_document_candidates to authenticated;

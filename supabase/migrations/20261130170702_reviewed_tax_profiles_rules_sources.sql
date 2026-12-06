-- Reviewed fiscal parameters; no automatic tax rates or legal applicability assumptions.
create table public.tax_profiles (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),party_id uuid,
 valid_from date not null,valid_to date,regime text not null check(regime in ('ordinary','simple','other','unknown')),
 vat_status text not null check(vat_status in ('responsible','not_responsible','unknown')),
 invoice_status text not null check(invoice_status in ('obligated','not_obligated','unknown')),
 withholding_agent text not null check(withholding_agent in ('yes','no','unknown')),
 self_withholder text not null check(self_withholder in ('yes','no','unknown')),
 municipality_code text check(municipality_code ~ '^[0-9]{5}$'),
 responsibilities text[] not null default '{}',evidence_reference text not null check(length(trim(evidence_reference)) between 3 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,party_id) references public.parties(organization_id,id),
 check(valid_to is null or valid_to>=valid_from),check(cardinality(responsibilities)<=50),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create index tax_profiles_party_idx on public.tax_profiles(organization_id,party_id,valid_from);
create index tax_profiles_creator_idx on public.tax_profiles(created_by);
create index tax_profiles_reviewer_idx on public.tax_profiles(reviewed_by);
create table public.tax_reference_units (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 tax_year integer not null check(tax_year between 2000 and 2200),unit_code text not null check(unit_code='UVT'),
 amount_cop numeric(18,2) not null check(amount_cop>0),legal_reference text not null check(length(trim(legal_reference)) between 3 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index tax_reference_unit_active on public.tax_reference_units(organization_id,tax_year,unit_code) where status<>'rejected';
create index tax_units_creator_idx on public.tax_reference_units(created_by);
create index tax_units_reviewer_idx on public.tax_reference_units(reviewed_by);
create table public.tax_rules (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 code text not null check(code ~ '^[A-Z0-9][A-Z0-9_.-]{0,39}$'),name text not null check(length(trim(name)) between 3 and 150),
 tax_kind text not null check(tax_kind in ('vat','income_withholding','ica_withholding','potato_levy','other')),
 jurisdiction text not null check(jurisdiction ~ '^[A-Z0-9][A-Z0-9_.-]{0,39}$'),
 source_kind text not null check(source_kind in ('producer','producer_line','receivable','transport','commission')),
 product_id uuid,valid_from date not null,valid_to date,
 base_kind text not null check(base_kind in ('gross','net','commission')),
 rate_percent numeric(9,6) not null check(rate_percent between 0 and 100),
 threshold numeric(18,4) not null default 0 check(threshold>=0),threshold_unit text not null check(threshold_unit in ('COP','UVT')),
 threshold_mode text not null check(threshold_mode in ('full','excess')),rounding_scale integer not null check(rounding_scale in (0,2)),
 legal_reference text not null check(length(trim(legal_reference)) between 3 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,product_id) references public.products(organization_id,id),
 check(valid_to is null or valid_to>=valid_from),check(reviewed_by is null or reviewed_by<>created_by),
 check(product_id is null or source_kind in ('producer_line','receivable')),
 check(tax_kind<>'potato_levy' or (source_kind='producer_line' and product_id is not null and base_kind='gross' and jurisdiction='CO' and threshold=0 and threshold_mode='full')),
 check(base_kind<>'commission' or source_kind in ('producer','producer_line','commission')),
 check(base_kind<>'net' or source_kind in ('producer','transport')),
 check(source_kind<>'commission' or base_kind='commission'),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create index tax_rules_scope_idx on public.tax_rules(organization_id,code,source_kind,valid_from);
create index tax_rules_product_idx on public.tax_rules(organization_id,product_id);
create index tax_rules_creator_idx on public.tax_rules(created_by);
create index tax_rules_reviewer_idx on public.tax_rules(reviewed_by);
create table public.tax_assessments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 rule_id uuid not null,organization_profile_id uuid not null,party_profile_id uuid not null,reference_unit_id uuid,
 source_kind text not null check(source_kind in ('producer','producer_line','receivable','transport','commission')),source_id uuid not null,
 party_id uuid not null,product_id uuid,lot_id uuid,business_date date not null,currency_code char(3) not null check(currency_code='COP'),
 tax_kind text not null,jurisdiction text not null,decision text not null check(decision in ('applicable','excluded','prior_collected')),
 original_base numeric(24,2) not null check(original_base>=0),threshold_cop numeric(24,4) not null check(threshold_cop>=0),
 taxable_base numeric(24,4) not null check(taxable_base>=0),rate_percent numeric(9,6) not null check(rate_percent between 0 and 100),
 amount numeric(24,2) not null check(amount>=0),
 origin_confirmed boolean not null default false,collection_stage_confirmed boolean not null default false,
 prior_collection_checked boolean not null default false,evidence_reference text not null check(length(trim(evidence_reference)) between 3 and 300),
 decision_reason text not null check(length(trim(decision_reason)) between 3 and 500),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,rule_id) references public.tax_rules(organization_id,id),
 foreign key(organization_id,organization_profile_id) references public.tax_profiles(organization_id,id),
 foreign key(organization_id,party_profile_id) references public.tax_profiles(organization_id,id),
 foreign key(organization_id,reference_unit_id) references public.tax_reference_units(organization_id,id),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,product_id) references public.products(organization_id,id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 check(reviewed_by is null or reviewed_by<>created_by),
 check(decision='applicable' or (amount=0 and taxable_base=0)),
 check(decision<>'prior_collected' or tax_kind='potato_levy'),
 check(tax_kind<>'potato_levy' or (lot_id is not null and product_id is not null and prior_collection_checked and (decision<>'applicable' or (origin_confirmed and collection_stage_confirmed)))),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index tax_assessment_source_once on public.tax_assessments(organization_id,source_kind,source_id,tax_kind,jurisdiction) where status<>'rejected';
create index tax_assessments_period_idx on public.tax_assessments(organization_id,business_date,tax_kind);
create index tax_assessments_rule_idx on public.tax_assessments(organization_id,rule_id);
create index tax_assessments_org_profile_idx on public.tax_assessments(organization_id,organization_profile_id);
create index tax_assessments_party_profile_idx on public.tax_assessments(organization_id,party_profile_id);
create index tax_assessments_unit_idx on public.tax_assessments(organization_id,reference_unit_id);
create index tax_assessments_party_idx on public.tax_assessments(organization_id,party_id);
create index tax_assessments_product_idx on public.tax_assessments(organization_id,product_id);
create index tax_assessments_lot_idx on public.tax_assessments(organization_id,lot_id);
create index tax_assessments_creator_idx on public.tax_assessments(created_by);
create index tax_assessments_reviewer_idx on public.tax_assessments(reviewed_by);
do $$ declare t text;begin
 foreach t in array array['tax_profiles','tax_reference_units','tax_rules','tax_assessments'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy finance_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create view public.tax_source_documents with(security_invoker=true) as
 select s.organization_id,'producer'::text as source_kind,s.id as source_id,s.supplier_id as party_id,null::uuid as product_id,null::uuid as lot_id,s.business_date,s.currency_code,s.gross_amount,s.net_amount,s.commission_amount,'Liquidación productor'::text as label
 from public.producer_settlements s where s.status='approved'
 union all
 select s.organization_id,'producer_line',l.id,s.supplier_id,b.product_id,b.id,s.business_date,s.currency_code,l.gross_amount,l.gross_amount-l.commission_amount,l.commission_amount,'Lote: '||b.lot_code
 from public.producer_settlement_lines l join public.producer_settlements s on s.organization_id=l.organization_id and s.id=l.settlement_id
 join public.stock_lots b on b.organization_id=l.organization_id and b.id=l.lot_id where s.status='approved' and not l.released
 union all
 select r.organization_id,'receivable',r.id,r.customer_id,i.product_id,i.lot_id,r.business_date,r.currency_code,r.gross_amount,r.gross_amount,0::numeric,'Cartera cliente'
 from public.customer_receivables r join public.dispatch_items i on i.organization_id=r.organization_id and i.id=r.dispatch_item_id where r.status='approved'
 union all
 select c.organization_id,'transport',c.id,c.beneficiary_id,null::uuid,null::uuid,(c.approved_at at time zone o.timezone)::date,c.currency_code,c.base_amount,c.final_amount,0::numeric,'Liquidación transporte'
 from public.transport_contracts c join public.organizations o on o.id=c.organization_id where c.status='settled'
 union all
 select s.organization_id,'commission',s.id,s.supplier_id,null::uuid,null::uuid,s.business_date,s.currency_code,s.gross_amount,s.net_amount,s.commission_amount,'Comisión comercial'
 from public.producer_settlements s where s.status='approved' and s.modality<>'direct' and s.commission_amount>0;
revoke all on public.tax_source_documents from public,anon,authenticated;
grant select on public.tax_source_documents to authenticated;

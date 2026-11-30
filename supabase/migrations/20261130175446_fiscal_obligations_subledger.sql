-- Financial execution of independently reviewed producer deductions.
-- Scope: direct purchases with no pre-existing manual adjustments.
create table public.fiscal_obligations (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 assessment_id uuid not null,settlement_id uuid not null,authority_party_id uuid not null,
 tax_kind text not null check(tax_kind in ('income_withholding','ica_withholding','potato_levy')),
 jurisdiction text not null,amount numeric(24,2) not null check(amount>0),currency_code char(3) not null check(currency_code='COP'),
 business_date date not null,due_date date not null check(due_date>=business_date),
 evidence_reference text not null check(length(trim(evidence_reference)) between 3 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,assessment_id) references public.tax_assessments(organization_id,id),
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id),
 foreign key(organization_id,authority_party_id) references public.parties(organization_id,id),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index fiscal_assessment_once on public.fiscal_obligations(organization_id,assessment_id) where status<>'rejected';
create index fiscal_obligations_settlement_idx on public.fiscal_obligations(organization_id,settlement_id);
create index fiscal_obligations_authority_idx on public.fiscal_obligations(organization_id,authority_party_id,due_date);
create index fiscal_obligations_creator_idx on public.fiscal_obligations(created_by);
create index fiscal_obligations_reviewer_idx on public.fiscal_obligations(reviewed_by);
create table public.fiscal_remittances (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 obligation_id uuid not null,event_id uuid not null,amount numeric(24,2) not null check(amount>0),
 evidence_reference text not null check(length(trim(evidence_reference)) between 3 and 300),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,event_id),
 foreign key(organization_id,obligation_id) references public.fiscal_obligations(organization_id,id),
 foreign key(organization_id,event_id) references public.treasury_events(organization_id,id)
);
create index fiscal_remittances_obligation_idx on public.fiscal_remittances(organization_id,obligation_id);
create index fiscal_remittances_creator_idx on public.fiscal_remittances(created_by);
do $$ declare t text;begin
 foreach t in array array['fiscal_obligations','fiscal_remittances'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy finance_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
alter table public.treasury_events drop constraint treasury_events_kind_check;
alter table public.treasury_events add constraint treasury_events_kind_check check(kind in ('opening','transfer','customer_receipt','producer_advance','producer_payment','transport_cash','advance_refund','fiscal_remittance'));
alter table public.ledger_rules drop constraint ledger_rules_purpose_check;
alter table public.ledger_rules add constraint ledger_rules_purpose_check check(purpose in ('opening_equity','customer_ar','direct_sales','consignment_clearing','purchase_clearing','producer_ap','producer_advance','transport_ap','transport_advance','transport_expense','inventory_asset','cost_of_sales','inventory_loss','commission_income','income_withholding_ap','ica_withholding_ap','potato_levy_ap'));
alter table public.ledger_vouchers drop constraint ledger_vouchers_source_kind_check;
alter table public.ledger_vouchers add constraint ledger_vouchers_source_kind_check check(source_kind in ('manual','treasury','receivable','producer','advance_application','transport','reversal','inventory_capital','inventory_sale','inventory_loss','commission_income','fiscal_obligation'));
create or replace view public.producer_balances with(security_invoker=true) as
 select s.organization_id,s.id as settlement_id,s.purchase_id,s.supplier_id,s.currency_code,s.status,s.net_amount,
 coalesce(p.paid,0)+coalesce(a.applied,0)+coalesce(f.withheld,0) as paid,
 case when s.status='approved' then s.net_amount-coalesce(p.paid,0)-coalesce(a.applied,0)-coalesce(f.withheld,0) end as amount_due,
 coalesce(p.paid,0) as cash_paid,coalesce(a.applied,0) as advances_applied,coalesce(f.withheld,0) as fiscal_withheld
 from public.producer_settlements s left join lateral(select sum(amount) paid from public.producer_payments p where p.organization_id=s.organization_id and p.settlement_id=s.id)p on true
 left join lateral(select sum(amount) applied from public.advance_allocations a where a.organization_id=s.organization_id and a.settlement_id=s.id)a on true
 left join lateral(select sum(amount) withheld from public.fiscal_obligations f where f.organization_id=s.organization_id and f.settlement_id=s.id and f.status='approved')f on true;
create or replace function private.guard_producer_payment() returns trigger language plpgsql set search_path='' as $$
declare due numeric;begin
 perform 1 from public.producer_settlements where organization_id=new.organization_id and id=new.settlement_id and status='approved' for update;
 if not found then raise exception 'approved settlement required';end if;
 select amount_due into strict due from public.producer_balances where organization_id=new.organization_id and settlement_id=new.settlement_id;
 if new.amount>due then raise exception 'payment exceeds approved balance';end if;
 return new;
end $$;
create view public.fiscal_obligation_balances with(security_invoker=true) as
 select f.organization_id,f.id as obligation_id,f.settlement_id,f.assessment_id,f.authority_party_id,f.tax_kind,f.jurisdiction,f.amount,f.currency_code,f.business_date,f.due_date,f.status,
 coalesce(p.paid,0) as remitted,case when f.status='approved' then f.amount-coalesce(p.paid,0) end as amount_due,
 exists(select 1 from public.ledger_vouchers v where v.organization_id=f.organization_id and v.source_kind='fiscal_obligation' and v.source_id=f.id and v.status='posted') as posted
 from public.fiscal_obligations f left join lateral(select sum(amount) paid from public.fiscal_remittances p where p.organization_id=f.organization_id and p.obligation_id=f.id)p on true;
create view public.fiscal_deduction_candidates with(security_invoker=true) as
 select a.organization_id,a.id as assessment_id,s.id as settlement_id,s.supplier_id,a.tax_kind,a.jurisdiction,a.amount,a.business_date,
 b.amount_due as producer_due,
 case when exists(select 1 from public.producer_settlement_adjustments x where x.organization_id=s.organization_id and x.settlement_id=s.id) then 'manual_adjustments'
 when b.amount_due<a.amount then 'insufficient_payable'
 when not exists(select 1 from public.ledger_vouchers v where v.organization_id=s.organization_id and v.source_kind='producer' and v.source_id=s.id and v.status='posted') then 'producer_not_posted'
 else 'ready' end as readiness
 from public.tax_assessments a
 join public.producer_settlements s on s.organization_id=a.organization_id and s.id=case when a.source_kind='producer' then a.source_id else (select l.settlement_id from public.producer_settlement_lines l where l.organization_id=a.organization_id and l.id=a.source_id and not l.released) end
 join public.producer_balances b on b.organization_id=s.organization_id and b.settlement_id=s.id
 where a.status='approved' and a.decision='applicable' and a.amount>0 and a.tax_kind in ('income_withholding','ica_withholding','potato_levy')
 and a.source_kind in ('producer','producer_line') and s.status='approved' and s.modality='direct'
 and private.has_role(a.organization_id,array['owner','admin','accountant'])
 and not exists(select 1 from public.fiscal_obligations f where f.organization_id=a.organization_id and f.assessment_id=a.id and f.status<>'rejected');
revoke all on public.fiscal_obligation_balances,public.fiscal_deduction_candidates from public,anon,authenticated;
grant select on public.fiscal_obligation_balances,public.fiscal_deduction_candidates to authenticated;

-- Treasury: actual cash postings, customer receivables, producer advances and reconciliation.
create table public.cash_accounts (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 branch_id uuid,name text not null check(length(trim(name)) between 2 and 120),
 account_kind text not null check(account_kind in ('cash','bank')),
 currency_code char(3) not null,active boolean not null default true,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,name),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id)
);
create index cash_accounts_branch_idx on public.cash_accounts(organization_id,branch_id);
create index cash_accounts_actor_idx on public.cash_accounts(created_by);
create table public.customer_receivables (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 customer_id uuid not null,sale_id uuid not null,dispatch_item_id uuid not null,
 valuation_id uuid,quantity numeric(14,3) not null check(quantity>0),
 unit_price numeric(18,4) not null check(unit_price>=0),currency_code char(3) not null,
 gross_amount numeric(24,2) generated always as(round(quantity*unit_price,2)) stored,
 business_date date not null,due_date date not null check(due_date>=business_date),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),
 foreign key(organization_id,customer_id) references public.parties(organization_id,id),
 foreign key(organization_id,sale_id,customer_id) references public.sale_orders(organization_id,id,customer_id),
 foreign key(organization_id,dispatch_item_id) references public.dispatch_items(organization_id,id),
 foreign key(organization_id,valuation_id) references public.commercial_valuations(organization_id,id),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft')=(reviewed_by is null and reviewed_at is null))
);
create unique index receivable_source_once on public.customer_receivables(organization_id,dispatch_item_id) where status<>'rejected';
create index receivable_customer_idx on public.customer_receivables(organization_id,customer_id,due_date);
create index receivable_sale_idx on public.customer_receivables(organization_id,sale_id,customer_id);
create index receivable_source_idx on public.customer_receivables(organization_id,dispatch_item_id);
create index receivable_valuation_idx on public.customer_receivables(organization_id,valuation_id);
create index receivable_creator_idx on public.customer_receivables(created_by);
create index receivable_reviewer_idx on public.customer_receivables(reviewed_by);
create table public.treasury_events (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 kind text not null check(kind in ('opening','transfer','customer_receipt','producer_advance','producer_payment','transport_cash','advance_refund')),
 currency_code char(3) not null,amount numeric(24,2) not null check(amount>0),
 business_date date not null,external_reference text not null check(length(trim(external_reference)) between 3 and 150),
 notes text,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 producer_payment_id uuid,transport_cash_id uuid,
 unique(organization_id,id),unique(organization_id,external_reference),
 unique(organization_id,producer_payment_id),unique(organization_id,transport_cash_id),
 check((kind='producer_payment')=(producer_payment_id is not null)),
 check((kind='transport_cash')=(transport_cash_id is not null))
);
-- Existing subledger records have a globally unique PK; tenant match is checked by composite FK.
alter table public.producer_payments add constraint producer_payments_tenant_id unique(organization_id,id);
alter table public.transport_cash_entries add constraint transport_cash_tenant_id unique(organization_id,id);
alter table public.treasury_events add foreign key(organization_id,producer_payment_id) references public.producer_payments(organization_id,id);
alter table public.treasury_events add foreign key(organization_id,transport_cash_id) references public.transport_cash_entries(organization_id,id);
create index treasury_events_actor_idx on public.treasury_events(created_by);
create table public.cash_movements (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,event_id uuid not null,account_id uuid not null,
 direction text not null check(direction in ('in','out')),amount numeric(24,2) not null check(amount>0),
 unique(organization_id,id),unique(organization_id,event_id,account_id),
 foreign key(organization_id,event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id)
);
create index cash_movements_account_idx on public.cash_movements(organization_id,account_id);
create table public.receipt_allocations (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,event_id uuid not null,receivable_id uuid not null,
 amount numeric(24,2) not null check(amount>0),
 unique(organization_id,event_id,receivable_id),
 foreign key(organization_id,event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,receivable_id) references public.customer_receivables(organization_id,id)
);
create index receipt_allocations_receivable_idx on public.receipt_allocations(organization_id,receivable_id);
create table public.producer_advances (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,purchase_id uuid not null,event_id uuid not null,
 supplier_id uuid not null,amount numeric(24,2) not null check(amount>0),
 unique(organization_id,id),unique(organization_id,event_id),
 foreign key(organization_id,purchase_id) references public.purchase_orders(organization_id,id),
 foreign key(organization_id,supplier_id) references public.parties(organization_id,id),
 foreign key(organization_id,event_id) references public.treasury_events(organization_id,id)
);
create index producer_advances_purchase_idx on public.producer_advances(organization_id,purchase_id);
create index producer_advances_supplier_idx on public.producer_advances(organization_id,supplier_id);
create table public.advance_allocations (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,advance_id uuid not null,settlement_id uuid,
 refund_event_id uuid,amount numeric(24,2) not null check(amount>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 check(num_nonnulls(settlement_id,refund_event_id)=1),
 unique(organization_id,refund_event_id),
 foreign key(organization_id,advance_id) references public.producer_advances(organization_id,id),
 foreign key(organization_id,settlement_id) references public.producer_settlements(organization_id,id),
 foreign key(organization_id,refund_event_id) references public.treasury_events(organization_id,id)
);
create index advance_allocations_advance_idx on public.advance_allocations(organization_id,advance_id);
create index advance_allocations_settlement_idx on public.advance_allocations(organization_id,settlement_id);
create index advance_allocations_actor_idx on public.advance_allocations(created_by);
create table public.bank_statement_lines (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,account_id uuid not null,
 external_id text not null check(length(trim(external_id)) between 1 and 150),business_date date not null,
 signed_amount numeric(24,2) not null check(signed_amount<>0),description text not null check(length(trim(description)) between 1 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,account_id,external_id),
 foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id)
);
create index bank_statement_actor_idx on public.bank_statement_lines(created_by);
create table public.bank_matches (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,statement_id uuid not null,movement_id uuid not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,statement_id),unique(organization_id,movement_id),
 foreign key(organization_id,statement_id) references public.bank_statement_lines(organization_id,id),
 foreign key(organization_id,movement_id) references public.cash_movements(organization_id,id)
);
create index bank_matches_actor_idx on public.bank_matches(created_by);
do $$ declare t text; begin
 foreach t in array array['cash_accounts','customer_receivables','treasury_events','cash_movements','receipt_allocations','producer_advances','advance_allocations','bank_statement_lines','bank_matches'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy finance_read on public.%I for select to authenticated using (private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create view public.cash_account_balances with(security_invoker=true) as
 select a.organization_id,a.id as account_id,a.name,a.account_kind,a.currency_code,
 coalesce(sum(case when m.direction='in' then m.amount else -m.amount end),0) as balance
 from public.cash_accounts a left join public.cash_movements m on m.organization_id=a.organization_id and m.account_id=a.id group by a.id;
create view public.customer_balances with(security_invoker=true) as
 select r.organization_id,r.id as receivable_id,r.customer_id,r.currency_code,r.due_date,r.status,r.gross_amount,
 coalesce(x.paid,0) as paid,case when r.status='approved' then r.gross_amount-coalesce(x.paid,0) end as amount_due
 from public.customer_receivables r left join lateral(select sum(a.amount) paid from public.receipt_allocations a where a.organization_id=r.organization_id and a.receivable_id=r.id)x on true;
create view public.producer_advance_balances with(security_invoker=true) as
 select a.organization_id,a.id as advance_id,a.purchase_id,a.supplier_id,a.amount,
 coalesce(x.applied,0) as applied,coalesce(x.refunded,0) as refunded,a.amount-coalesce(x.applied,0)-coalesce(x.refunded,0) as available
 from public.producer_advances a left join lateral(select sum(amount) filter(where settlement_id is not null) applied,sum(amount) filter(where refund_event_id is not null) refunded from public.advance_allocations x where x.organization_id=a.organization_id and x.advance_id=a.id)x on true;
create or replace view public.producer_balances with(security_invoker=true) as
 select s.organization_id,s.id as settlement_id,s.purchase_id,s.supplier_id,s.currency_code,s.status,s.net_amount,
 coalesce(p.paid,0)+coalesce(a.applied,0) as paid,case when s.status='approved' then s.net_amount-coalesce(p.paid,0)-coalesce(a.applied,0) end as amount_due,
 coalesce(p.paid,0) as cash_paid,coalesce(a.applied,0) as advances_applied
 from public.producer_settlements s left join lateral(select sum(amount) paid from public.producer_payments p where p.organization_id=s.organization_id and p.settlement_id=s.id)p on true
 left join lateral(select sum(amount) applied from public.advance_allocations a where a.organization_id=s.organization_id and a.settlement_id=s.id)a on true;
revoke all on public.cash_account_balances,public.customer_balances,public.producer_advance_balances,public.producer_balances from public,anon,authenticated;
grant select on public.cash_account_balances,public.customer_balances,public.producer_advance_balances,public.producer_balances to authenticated;
-- The existing producer.pay command also must account for applied advances.
create function private.guard_producer_payment() returns trigger language plpgsql set search_path='' as $$
declare due numeric;begin
 select net_amount into strict due from public.producer_settlements where organization_id=new.organization_id and id=new.settlement_id and status='approved' for update;
 if new.amount+coalesce((select sum(amount) from public.producer_payments where organization_id=new.organization_id and settlement_id=new.settlement_id),0)+coalesce((select sum(amount) from public.advance_allocations where organization_id=new.organization_id and settlement_id=new.settlement_id),0)>due then raise exception 'payment exceeds approved balance';end if;
 return new;
end $$;
revoke all on function private.guard_producer_payment() from public,anon,authenticated;
create trigger guard_producer_payment before insert on public.producer_payments for each row execute function private.guard_producer_payment();

-- General ledger: configurable chart, monthly periods, immutable posted vouchers.
create table public.ledger_accounts (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 parent_id uuid,code text not null check(code ~ '^[A-Z0-9][A-Z0-9.-]{0,29}$'),
 name text not null check(length(trim(name)) between 2 and 150),
 account_class text not null check(account_class in ('asset','liability','equity','income','expense','cost')),
 normal_side text not null check(normal_side in ('debit','credit')),
 is_postable boolean not null,active boolean not null default true,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,code),
 foreign key(organization_id,parent_id) references public.ledger_accounts(organization_id,id),
 check(parent_id is null or parent_id<>id)
);
create index ledger_accounts_parent_idx on public.ledger_accounts(organization_id,parent_id);
create index ledger_accounts_actor_idx on public.ledger_accounts(created_by);
create table public.cost_centers (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 branch_id uuid,code text not null check(code ~ '^[A-Z0-9][A-Z0-9.-]{0,29}$'),name text not null check(length(trim(name)) between 2 and 150),
 active boolean not null default true,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(organization_id,id),unique(organization_id,code),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id)
);
create index cost_centers_branch_idx on public.cost_centers(organization_id,branch_id);
create index cost_centers_actor_idx on public.cost_centers(created_by);
create table public.ledger_periods (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 month_start date not null check(extract(day from month_start)=1),
 status text not null default 'open' check(status in ('open','closed')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 closed_by uuid references auth.users(id),closed_at timestamptz,close_note text,
 unique(organization_id,id),unique(organization_id,month_start),
 check((status='open' and closed_by is null and closed_at is null) or (status='closed' and closed_by is not null and closed_at is not null))
);
create index ledger_periods_creator_idx on public.ledger_periods(created_by);
create index ledger_periods_closer_idx on public.ledger_periods(closed_by);
create table public.ledger_rules (
 organization_id uuid not null references public.organizations(id),
 purpose text not null check(purpose in ('opening_equity','customer_ar','direct_sales','consignment_clearing','purchase_clearing','producer_ap','producer_advance','transport_ap','transport_advance','transport_expense')),
 account_id uuid not null,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 primary key(organization_id,purpose),
 foreign key(organization_id,account_id) references public.ledger_accounts(organization_id,id)
);
create index ledger_rules_account_idx on public.ledger_rules(organization_id,account_id);
create index ledger_rules_actor_idx on public.ledger_rules(created_by);
create table public.ledger_cash_maps (
 organization_id uuid not null,cash_account_id uuid not null,account_id uuid not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 primary key(organization_id,cash_account_id),unique(organization_id,account_id),
 foreign key(organization_id,cash_account_id) references public.cash_accounts(organization_id,id),
 foreign key(organization_id,account_id) references public.ledger_accounts(organization_id,id)
);
create index ledger_cash_maps_actor_idx on public.ledger_cash_maps(created_by);
create table public.ledger_vouchers (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 period_id uuid not null,business_date date not null,currency_code char(3) not null,
 description text not null check(length(trim(description)) between 3 and 500),
 source_kind text not null check(source_kind in ('manual','treasury','receivable','producer','advance_application','transport','reversal')),
 source_id uuid,reverse_of uuid,
 status text not null default 'draft' check(status in ('draft','posted','rejected')),
 voucher_no bigint,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(organization_id,voucher_no),
 foreign key(organization_id,period_id) references public.ledger_periods(organization_id,id),
 foreign key(organization_id,reverse_of) references public.ledger_vouchers(organization_id,id),
 check((source_kind='manual' and source_id is null and reverse_of is null) or (source_kind='reversal' and source_id is null and reverse_of is not null) or (source_kind not in ('manual','reversal') and source_id is not null and reverse_of is null)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status='posted')=(voucher_no is not null)),
 check((status='draft' and reviewed_by is null and reviewed_at is null) or (status<>'draft' and reviewed_by is not null and reviewed_at is not null))
);
create unique index ledger_source_once on public.ledger_vouchers(organization_id,source_kind,source_id) where status<>'rejected' and source_id is not null;
create unique index ledger_reversal_once on public.ledger_vouchers(organization_id,reverse_of) where status<>'rejected' and reverse_of is not null;
create index ledger_voucher_period_idx on public.ledger_vouchers(organization_id,period_id,business_date);
create index ledger_voucher_creator_idx on public.ledger_vouchers(created_by);
create index ledger_voucher_reviewer_idx on public.ledger_vouchers(reviewed_by);
create index ledger_voucher_reverse_idx on public.ledger_vouchers(organization_id,reverse_of);
create table public.ledger_lines (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,voucher_id uuid not null,
 line_no integer not null check(line_no between 1 and 1000),account_id uuid not null,party_id uuid,cost_center_id uuid,
 debit numeric(24,2) not null default 0 check(debit>=0),credit numeric(24,2) not null default 0 check(credit>=0),
 memo text check(length(memo)<=500),
 check((debit>0 and credit=0) or (credit>0 and debit=0)),
 unique(organization_id,voucher_id,line_no),
 foreign key(organization_id,voucher_id) references public.ledger_vouchers(organization_id,id),
 foreign key(organization_id,account_id) references public.ledger_accounts(organization_id,id),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,cost_center_id) references public.cost_centers(organization_id,id)
);
create index ledger_lines_account_idx on public.ledger_lines(organization_id,account_id);
create index ledger_lines_party_idx on public.ledger_lines(organization_id,party_id);
create index ledger_lines_center_idx on public.ledger_lines(organization_id,cost_center_id);
do $$ declare t text;begin
 foreach t in array array['ledger_accounts','cost_centers','ledger_periods','ledger_rules','ledger_cash_maps','ledger_vouchers','ledger_lines'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy finance_read on public.%I for select to authenticated using (private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger audit_change after insert or update or delete on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create function private.guard_ledger_voucher() returns trigger language plpgsql set search_path='' as $$
declare d numeric;c numeric;n integer;begin
 if tg_op='DELETE' then raise exception 'ledger voucher cannot be deleted';end if;
 if old.status<>'draft' then raise exception 'reviewed voucher is immutable';end if;
 if new.organization_id<>old.organization_id or new.id<>old.id or new.period_id<>old.period_id or new.business_date<>old.business_date or new.currency_code<>old.currency_code or new.source_kind<>old.source_kind or new.source_id is distinct from old.source_id or new.reverse_of is distinct from old.reverse_of or new.created_by<>old.created_by then raise exception 'voucher identity is immutable';end if;
 if new.status='posted' then
  if not exists(select 1 from public.ledger_periods where organization_id=new.organization_id and id=new.period_id and status='open' and month_start=date_trunc('month',new.business_date)::date) then raise exception 'accounting period is not open';end if;
  select count(*),coalesce(sum(debit),0),coalesce(sum(credit),0) into n,d,c from public.ledger_lines where organization_id=new.organization_id and voucher_id=new.id;
  if n<2 or d<>c or d<=0 then raise exception 'voucher is not balanced';end if;
 end if;
 return new;
end $$;
create function private.guard_ledger_line() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'INSERT' then raise exception 'ledger line is immutable';end if;
 if not exists(select 1 from public.ledger_vouchers where organization_id=new.organization_id and id=new.voucher_id and status='draft') then raise exception 'voucher is not draft';end if;
 if not exists(select 1 from public.ledger_accounts where organization_id=new.organization_id and id=new.account_id and active and is_postable) then raise exception 'account not postable';end if;
 if new.cost_center_id is not null and not exists(select 1 from public.cost_centers where organization_id=new.organization_id and id=new.cost_center_id and active) then raise exception 'cost center unavailable';end if;
 return new;
end $$;
revoke all on function private.guard_ledger_voucher(),private.guard_ledger_line() from public,anon,authenticated;
create trigger ledger_voucher_guard before update or delete on public.ledger_vouchers for each row execute function private.guard_ledger_voucher();
create trigger ledger_line_guard before insert or update or delete on public.ledger_lines for each row execute function private.guard_ledger_line();
create view public.ledger_journal with(security_invoker=true) as
 select v.organization_id,v.id as voucher_id,v.voucher_no,v.business_date,v.period_id,v.currency_code,v.description,v.source_kind,v.source_id,v.reverse_of,
 l.id as line_id,l.line_no,l.account_id,a.code,a.name as account_name,a.account_class,a.normal_side,l.party_id,l.cost_center_id,l.debit,l.credit,l.memo
 from public.ledger_vouchers v join public.ledger_lines l on l.organization_id=v.organization_id and l.voucher_id=v.id
 join public.ledger_accounts a on a.organization_id=l.organization_id and a.id=l.account_id where v.status='posted';
create view public.ledger_trial_balance with(security_invoker=true) as
 select organization_id,period_id,account_id,code,account_name,account_class,normal_side,currency_code,sum(debit) as debit,sum(credit) as credit,sum(debit-credit) as net_debit
 from public.ledger_journal group by organization_id,period_id,account_id,code,account_name,account_class,normal_side,currency_code;
revoke all on public.ledger_journal,public.ledger_trial_balance from public,anon,authenticated;
grant select on public.ledger_journal,public.ledger_trial_balance to authenticated;

begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
-- supabase/financial-intelligence/pending/fi_reviewed_account_classification.sql
create table public.fi_account_buckets(
 bucket text primary key,account_class text not null check(account_class in ('asset','liability','equity','income','cost','expense')),
 unique(bucket,account_class)
);
insert into public.fi_account_buckets(bucket,account_class) values
 ('cash','asset'),
 ('trade_receivables','asset'),
 ('producer_advances','asset'),
 ('inventory','asset'),
 ('tax_receivables','asset'),
 ('other_current_assets','asset'),
 ('property_plant_equipment','asset'),
 ('intangible_assets','asset'),
 ('other_noncurrent_assets','asset'),
 ('trade_payables','liability'),
 ('producer_payables','liability'),
 ('transport_payables','liability'),
 ('tax_payables','liability'),
 ('short_term_debt','liability'),
 ('other_current_liabilities','liability'),
 ('long_term_debt','liability'),
 ('other_noncurrent_liabilities','liability'),
 ('contributed_capital','equity'),
 ('retained_earnings','equity'),
 ('other_equity','equity'),
 ('agricultural_sales','income'),
 ('commission_revenue','income'),
 ('other_operating_revenue','income'),
 ('finance_income','income'),
 ('other_income','income'),
 ('agricultural_goods_cost','cost'),
 ('direct_logistics_cost','cost'),
 ('inventory_loss_cost','cost'),
 ('other_direct_cost','cost'),
 ('personnel_expense','expense'),
 ('administrative_expense','expense'),
 ('commercial_expense','expense'),
 ('depreciation_amortization','expense'),
 ('finance_expense','expense'),
 ('income_tax_expense','expense'),
 ('other_expense','expense');
alter table public.fi_account_buckets enable row level security;
revoke all on public.fi_account_buckets from public,anon,authenticated;
grant select on public.fi_account_buckets to authenticated;
create policy fi_bucket_read on public.fi_account_buckets for select to authenticated using(private.live_session());

create table public.fi_classification_versions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 period_id uuid not null,revision integer not null check(revision>0),
 note text not null check(length(trim(note)) between 5 and 500),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,period_id,revision),
 foreign key(organization_id,period_id) references public.ledger_close_snapshots(organization_id,period_id)
);
create index fi_version_creator_idx on public.fi_classification_versions(created_by);
create table public.fi_classification_lines(
 organization_id uuid not null,version_id uuid not null,account_id uuid not null,
 account_class text not null,bucket text not null,account_code text not null,account_name text not null,
 normal_side text not null check(normal_side in ('debit','credit')),
 cumulative_debit numeric not null check(cumulative_debit>=0 and scale(cumulative_debit)<=2),
 cumulative_credit numeric not null check(cumulative_credit>=0 and scale(cumulative_credit)<=2),
 month_debit numeric not null check(month_debit>=0 and month_debit<=cumulative_debit and scale(month_debit)<=2),
 month_credit numeric not null check(month_credit>=0 and month_credit<=cumulative_credit and scale(month_credit)<=2),
 check(cumulative_debit>0 or cumulative_credit>0),
 primary key(organization_id,version_id,account_id),
 foreign key(organization_id,version_id) references public.fi_classification_versions(organization_id,id),
 foreign key(organization_id,account_id) references public.ledger_accounts(organization_id,id),
 foreign key(bucket,account_class) references public.fi_account_buckets(bucket,account_class)
);
create index fi_line_account_idx on public.fi_classification_lines(organization_id,account_id);
create index fi_line_bucket_idx on public.fi_classification_lines(bucket,account_class);
create table public.fi_classification_reviews(
 organization_id uuid not null,version_id uuid not null,decision text not null check(decision in ('approved','rejected')),
 reviewed_by uuid not null references auth.users(id),reviewed_at timestamptz not null default clock_timestamp(),
 note text not null check(length(trim(note)) between 5 and 500),
 primary key(organization_id,version_id),
 foreign key(organization_id,version_id) references public.fi_classification_versions(organization_id,id)
);
create index fi_review_actor_idx on public.fi_classification_reviews(reviewed_by);
do $$
declare t text;
begin
 foreach t in array array['fi_classification_versions','fi_classification_lines','fi_classification_reviews'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy fi_finance_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 end loop;
end $$;
create function private.fi_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'financial classification history is immutable' using errcode='55000';end $$;
revoke all on function private.fi_immutable() from public,anon,authenticated;
create trigger fi_version_immutable before update or delete on public.fi_classification_versions for each row execute function private.fi_immutable();
create trigger fi_line_immutable before update or delete on public.fi_classification_lines for each row execute function private.fi_immutable();
create trigger fi_review_immutable before update or delete on public.fi_classification_reviews for each row execute function private.fi_immutable();

create view public.fi_classification_status with(security_invoker=true) as
select v.organization_id,v.id,v.period_id,v.revision,v.note,v.created_by,v.created_at,
 coalesce(r.decision,'draft') status,r.reviewed_by,r.reviewed_at,r.note review_note
from public.fi_classification_versions v left join public.fi_classification_reviews r
 on r.organization_id=v.organization_id and r.version_id=v.id;
revoke all on public.fi_classification_status from public,anon,authenticated;
grant select on public.fi_classification_status to authenticated;

-- Validate immutable closed-period source and all accounting totals before approval.
create function private.fi_validate_classification(org uuid,vid uuid) returns void language plpgsql security invoker set search_path='' as $$
declare s public.ledger_close_snapshots%rowtype; t record;
begin
 select c.* into strict s from public.fi_classification_versions v join public.ledger_close_snapshots c
 on c.organization_id=v.organization_id and c.period_id=v.period_id where v.organization_id=org and v.id=vid;
 if exists(
  select 1 from public.ledger_journal j left join public.fi_classification_lines l
  on l.organization_id=j.organization_id and l.version_id=vid and l.account_id=j.account_id
  where j.organization_id=org and j.currency_code=s.currency_code and j.business_date<s.month_start+interval '1 month'
  and (l.account_id is null or l.account_class<>j.account_class)
 ) or exists(
  select 1 from public.fi_classification_lines l where l.organization_id=org and l.version_id=vid and not exists(
   select 1 from public.ledger_journal j where j.organization_id=org and j.currency_code=s.currency_code
   and j.business_date<s.month_start+interval '1 month' and j.account_id=l.account_id and j.account_class=l.account_class
  )
 ) then raise exception 'classification does not cover closed journal exactly' using errcode='22023';end if;
 -- Every mapped account must retain exactly the movement frozen at submission.
 if exists(
  select 1 from public.fi_classification_lines l
  join (
   select j.account_id,j.account_class,j.normal_side,j.code,j.account_name,
    sum(j.debit) cumulative_debit,sum(j.credit) cumulative_credit,
    coalesce(sum(j.debit) filter(where j.business_date>=s.month_start),0) month_debit,
    coalesce(sum(j.credit) filter(where j.business_date>=s.month_start),0) month_credit
   from public.ledger_journal j where j.organization_id=org and j.currency_code=s.currency_code and j.business_date<s.month_start+interval '1 month'
   group by j.account_id,j.account_class,j.normal_side,j.code,j.account_name
  ) a on a.account_id=l.account_id
  where l.organization_id=org and l.version_id=vid and
   row(l.account_class,l.normal_side,l.account_code,l.account_name,l.cumulative_debit,l.cumulative_credit,l.month_debit,l.month_credit)
   is distinct from row(a.account_class,a.normal_side,a.code,a.account_name,a.cumulative_debit,a.cumulative_credit,a.month_debit,a.month_credit)
 ) then raise exception 'classification source changed since submission' using errcode='22023';end if;
 select
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='asset'),0) assets,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='liability'),0) liabilities,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='equity'),0) equity,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class in ('income','cost','expense')),0) cumulative_result,
 coalesce(sum(j.credit-j.debit) filter(where j.account_class='income' and j.business_date>=s.month_start),0) monthly_income,
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='cost' and j.business_date>=s.month_start),0) monthly_cost,
 coalesce(sum(j.debit-j.credit) filter(where j.account_class='expense' and j.business_date>=s.month_start),0) monthly_expense,
 coalesce(sum(j.debit) filter(where j.business_date>=s.month_start),0) debit_total,
 coalesce(sum(j.credit) filter(where j.business_date>=s.month_start),0) credit_total,
 count(distinct j.voucher_id) filter(where j.business_date>=s.month_start) voucher_count,
 coalesce(sum(j.debit-j.credit),0) net_debit,
 count(*) filter(where (j.business_date>=s.month_start)<>(j.period_id=s.period_id)) invalid_periods
 into t from public.ledger_journal j where j.organization_id=org and j.currency_code=s.currency_code and j.business_date<s.month_start+interval '1 month';
 if t.assets<>s.assets or t.liabilities<>s.liabilities or t.equity<>s.equity or t.cumulative_result<>s.cumulative_result
 or t.monthly_income<>s.monthly_income or t.monthly_cost<>s.monthly_cost or t.monthly_expense<>s.monthly_expense
 or t.debit_total<>s.debit_total or t.credit_total<>s.credit_total or t.voucher_count<>s.voucher_count
 or t.net_debit<>0 or t.invalid_periods<>0 then raise exception 'closed financial baseline does not reconcile' using errcode='22023';end if;
end $$;
revoke all on function private.fi_validate_classification(uuid,uuid) from public,anon,authenticated;

create function private.fi_classification_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;v public.fi_classification_versions%rowtype;
 s public.ledger_close_snapshots%rowtype; rid uuid; period_value uuid; note_value text; decision_value text;
 item jsonb; rev integer; answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.classification.create','fi.classification.review')
 or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>262144 then raise exception 'invalid financial classification command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 note_value:=trim(p->>'note');
 if note_value is null or length(note_value) not between 5 and 500 then raise exception 'invalid classification note' using errcode='22023';end if;
 if act='fi.classification.create' then
  if (p-'period_id'-'note'-'mappings')<>'{}'::jsonb or jsonb_typeof(p->'mappings') is distinct from 'array' then raise exception 'invalid classification payload' using errcode='22023';end if;
  if jsonb_array_length(p->'mappings')>2000 then raise exception 'classification mapping limit exceeded' using errcode='22023';end if;
  period_value:=(p->>'period_id')::uuid;
  select * into strict s from public.ledger_close_snapshots where organization_id=org and period_id=period_value;
  select coalesce(max(revision),0)+1 into rev from public.fi_classification_versions where organization_id=org and period_id=period_value;
  insert into public.fi_classification_versions(organization_id,period_id,revision,note,created_by) values(org,period_value,rev,note_value,actor) returning id into rid;
  for item in select value from jsonb_array_elements(p->'mappings') loop
   if jsonb_typeof(item) is distinct from 'object' or (item-'account_id'-'bucket')<>'{}'::jsonb
    or jsonb_typeof(item->'account_id') is distinct from 'string' or jsonb_typeof(item->'bucket') is distinct from 'string'
    or (item->>'account_id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   then raise exception 'invalid mapping entry' using errcode='22023';end if;
  end loop;
  if exists(
   select 1 from jsonb_array_elements(p->'mappings') m
   left join public.ledger_accounts a on a.organization_id=org and a.id=(m->>'account_id')::uuid and a.is_postable
   left join public.fi_account_buckets b on b.bucket=m->>'bucket' and b.account_class=a.account_class
   where a.id is null or b.bucket is null
  ) then raise exception 'bucket incompatible with account class' using errcode='22023';end if;
  insert into public.fi_classification_lines(organization_id,version_id,account_id,account_class,bucket,account_code,account_name,normal_side,cumulative_debit,cumulative_credit,month_debit,month_credit)
  select org,rid,j.account_id,j.account_class,m->>'bucket',j.code,j.account_name,j.normal_side,
   sum(j.debit),sum(j.credit),coalesce(sum(j.debit) filter(where j.business_date>=s.month_start),0),
   coalesce(sum(j.credit) filter(where j.business_date>=s.month_start),0)
  from jsonb_array_elements(p->'mappings') m join public.ledger_journal j on j.organization_id=org and j.account_id=(m->>'account_id')::uuid
   and j.currency_code=s.currency_code and j.business_date<s.month_start+interval '1 month'
  group by j.account_id,j.account_class,m->>'bucket',j.code,j.account_name,j.normal_side;
  if (select count(*) from public.fi_classification_lines where organization_id=org and version_id=rid)<>jsonb_array_length(p->'mappings')
  or (select count(distinct (m->>'account_id')::uuid) from jsonb_array_elements(p->'mappings') m)<>jsonb_array_length(p->'mappings')
  then raise exception 'duplicate or inactive historical mapping' using errcode='22023';end if;
  perform private.fi_validate_classification(org,rid);
  answer:=jsonb_build_object('id',rid,'revision',rev,'status','draft');
 else
  if (p-'id'-'decision'-'note')<>'{}'::jsonb then raise exception 'invalid review payload' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;decision_value:=p->>'decision';
  if decision_value is null or decision_value not in ('approved','rejected') then raise exception 'invalid review decision' using errcode='22023';end if;
  select * into strict v from public.fi_classification_versions where organization_id=org and id=rid;
  if v.created_by=actor then raise exception 'independent classification review required' using errcode='42501';end if;
  if decision_value='approved' then
   if exists(select 1 from public.fi_classification_versions newer join public.fi_classification_reviews r on r.organization_id=newer.organization_id and r.version_id=newer.id where newer.organization_id=org and newer.period_id=v.period_id and newer.revision>v.revision and r.decision='approved') then raise exception 'newer classification already approved' using errcode='22023';end if;
   perform private.fi_validate_classification(org,rid);
  end if;
  insert into public.fi_classification_reviews(organization_id,version_id,decision,reviewed_by,note) values(org,rid,decision_value,actor,note_value);
  answer:=jsonb_build_object('id',rid,'revision',v.revision,'status',decision_value);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_classification_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_classification_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_classification_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_classification_command(org,req,act,p)$$;
revoke all on function public.fi_classification_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_classification_command(uuid,uuid,text,jsonb) to authenticated;
-- The approved envelope uses frozen account-level amounts, not the live journal.
create function public.fi_read_approved_baseline(org uuid,period uuid,version uuid default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare s public.ledger_close_snapshots%rowtype; v public.fi_classification_status%rowtype; accounts jsonb; mappings jsonb;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if period is null then raise exception 'closed period required' using errcode='22023';end if;
 select * into v from public.fi_classification_status where organization_id=org and period_id=period
 and status='approved' and (version is null or id=version) order by revision desc limit 1;
 if not found then return null;end if;
 select * into strict s from public.ledger_close_snapshots where organization_id=org and period_id=period;
 select coalesce(jsonb_agg(jsonb_build_object(
 'organization_id',org,'period_id',period,'currency_code',s.currency_code,'account_id',l.account_id,
 'account_class',l.account_class,'normal_side',l.normal_side,'code',l.account_code,'account_name',l.account_name,
 'cumulative_debit',l.cumulative_debit::text,'cumulative_credit',l.cumulative_credit::text,
 'month_debit',l.month_debit::text,'month_credit',l.month_credit::text) order by l.account_id),'[]'::jsonb),
 coalesce(jsonb_agg(jsonb_build_object('organization_id',org,'account_id',l.account_id,'bucket',l.bucket) order by l.account_id),'[]'::jsonb)
 into accounts,mappings from public.fi_classification_lines l where l.organization_id=org and l.version_id=v.id;
 return jsonb_build_object('schema_version',1,'classification',jsonb_build_object('id',v.id,'organization_id',org,'period_id',period,'revision',v.revision,'status','approved','created_by',v.created_by,'reviewed_by',v.reviewed_by,'reviewed_at',v.reviewed_at),
 'snapshot',jsonb_build_object('organization_id',org,'period_id',period,'month_start',s.month_start,'currency_code',s.currency_code,'closed_by',s.closed_by,'closed_at',s.closed_at,
 'assets',s.assets::text,'liabilities',s.liabilities::text,'equity',s.equity::text,'cumulative_result',s.cumulative_result::text,
 'monthly_income',s.monthly_income::text,'monthly_cost',s.monthly_cost::text,'monthly_expense',s.monthly_expense::text,
 'debit_total',s.debit_total::text,'credit_total',s.credit_total::text,'purchase_clearing_balance',s.purchase_clearing_balance::text,'consignment_clearing_balance',s.consignment_clearing_balance::text,'voucher_count',s.voucher_count::text),
 'accounts',accounts,'mappings',mappings);
end $$;
revoke all on function public.fi_read_approved_baseline(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.fi_read_approved_baseline(uuid,uuid,uuid) to authenticated;

-- supabase/financial-intelligence/pending/fi_scenario_revisions.sql
create table public.fi_scenarios(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 classification_version_id uuid not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),
 foreign key(organization_id,classification_version_id) references public.fi_classification_versions(organization_id,id)
);
create index fi_scenario_base_idx on public.fi_scenarios(organization_id,classification_version_id);
create index fi_scenario_actor_idx on public.fi_scenarios(created_by);
create table public.fi_scenario_revisions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,scenario_id uuid not null,
 revision integer not null check(revision between 1 and 10000),
 parent_revision_id uuid,
 title text not null check(length(trim(title)) between 3 and 120),
 note text not null check(length(trim(note)) between 5 and 500),
 months integer not null check(months between 1 and 36),
 engine_version integer not null default 1 check(engine_version=1),
 events jsonb not null check(jsonb_typeof(events)='array' and jsonb_array_length(events)<=2000 and octet_length(events::text)<=460000),
 operating_source jsonb check(operating_source is null or (jsonb_typeof(operating_source)='object' and octet_length(operating_source::text)<=200000)),
 input_sha256 text not null check(input_sha256~'^[0-9a-f]{64}$'),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,scenario_id,id),unique(organization_id,scenario_id,revision),
 foreign key(organization_id,scenario_id) references public.fi_scenarios(organization_id,id),
 foreign key(organization_id,scenario_id,parent_revision_id) references public.fi_scenario_revisions(organization_id,scenario_id,id),
 check((revision=1)=(parent_revision_id is null))
);
create index fi_revision_parent_idx on public.fi_scenario_revisions(organization_id,scenario_id,parent_revision_id);
create index fi_revision_actor_idx on public.fi_scenario_revisions(created_by);
alter table public.fi_scenarios enable row level security;
alter table public.fi_scenario_revisions enable row level security;
revoke all on public.fi_scenarios,public.fi_scenario_revisions from public,anon,authenticated;
grant select on public.fi_scenarios,public.fi_scenario_revisions to authenticated;
create policy fi_scenario_read on public.fi_scenarios for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fi_scenario_revision_read on public.fi_scenario_revisions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fi_scenario_immutable before update or delete on public.fi_scenarios for each row execute function private.fi_immutable();
create trigger fi_scenario_revision_immutable before update or delete on public.fi_scenario_revisions for each row execute function private.fi_immutable();

-- Contract checks are enforced even for callers that bypass the application API.
create function private.fi_event_money(p jsonb,k text,positive boolean) returns numeric
language plpgsql immutable security invoker set search_path='' as $$
declare n numeric;
begin
 if jsonb_typeof(p->k) is distinct from 'string' or (p->>k)!~'^[0-9]{1,22}(\.[0-9]{1,2})?$' then
  raise exception 'invalid projected amount' using errcode='22023';
 end if;
 n:=(p->>k)::numeric;
 if positive and n<=0 then raise exception 'invalid projected amount' using errcode='22023';end if;
 return n;
end $$;
create function private.fi_event_choice(p jsonb,k text,allowed text[]) returns text
language plpgsql immutable security invoker set search_path='' as $$
begin
 if jsonb_typeof(p->k) is distinct from 'string' or not (p->>k=any(allowed)) then raise exception 'invalid projected category' using errcode='22023';end if;
 return p->>k;
end $$;
create function private.fi_event_keys(p jsonb,keys text[]) returns void
language plpgsql immutable security invoker set search_path='' as $$
begin
 if jsonb_typeof(p) is distinct from 'object' or not (p ?& keys) or (p-keys)<>'{}'::jsonb then
  raise exception 'invalid projected event fields' using errcode='22023';
 end if;
end $$;
create function private.fi_validate_scenario_events(events jsonb,start_day date,horizon integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare e jsonb;p jsonb;l jsonb;d date;eid uuid;seq integer;kind text;k text;b text;flow text;n numeric;t numeric;
 total_debit numeric;total_credit numeric;cash numeric;seen_buckets text[];ids uuid[]:='{}';ordering text[]:='{}';ord text;
 normalized jsonb[]:='{}';stop_day date;
begin
 if horizon is null or horizon not between 1 and 36 or start_day is null or jsonb_typeof(events) is distinct from 'array' then raise exception 'invalid scenario horizon or events' using errcode='22023';end if;
 if jsonb_array_length(events)>2000 or octet_length(events::text)>460000 then raise exception 'scenario event limit exceeded' using errcode='22023';end if;
 stop_day:=(start_day+make_interval(months=>horizon))::date;
 if stop_day>=date '10000-01-01' then raise exception 'invalid scenario horizon' using errcode='22023';end if;
 for e in select value from jsonb_array_elements(events) loop
  perform private.fi_event_keys(e,array['id','business_date','sequence','kind','description','payload']);
  if jsonb_typeof(e->'id') is distinct from 'string' or (e->>'id')!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  or jsonb_typeof(e->'business_date') is distinct from 'string' or (e->>'business_date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  or jsonb_typeof(e->'sequence') is distinct from 'number' or (e->>'sequence')!~'^[0-9]+$'
  or jsonb_typeof(e->'description') is distinct from 'string' or length(trim(e->>'description'))<3 or length(e->>'description')>250
  or jsonb_typeof(e->'kind') is distinct from 'string' then raise exception 'invalid projected event' using errcode='22023';end if;
  eid:=(e->>'id')::uuid;d:=(e->>'business_date')::date;
  if to_char(d,'YYYY-MM-DD')<>e->>'business_date' or d<start_day or d>=stop_day or (e->>'sequence')::numeric not between 1 and 1000000 then raise exception 'projected event outside horizon or sequence invalid' using errcode='22023';end if;
  seq:=(e->>'sequence')::integer;ord:=d::text||':'||seq::text;
  if eid=any(ids) or ord=any(ordering) then raise exception 'duplicate projected event or sequence' using errcode='22023';end if;
  ids:=array_append(ids,eid);ordering:=array_append(ordering,ord);
  kind:=e->>'kind';p:=e->'payload';
  case kind
   when 'sale' then
    perform private.fi_event_keys(p,array['revenue_bucket','payment_bucket','net_amount','output_tax']);
    perform private.fi_event_choice(p,'revenue_bucket',array['agricultural_sales','commission_revenue','other_operating_revenue']);
    perform private.fi_event_choice(p,'payment_bucket',array['cash','trade_receivables']);
    perform private.fi_event_money(p,'net_amount',true);perform private.fi_event_money(p,'output_tax',false);
   when 'collection','cost_of_sale','capital_contribution','dividend','debt_reclassification' then
    perform private.fi_event_keys(p,array['amount']);perform private.fi_event_money(p,'amount',true);
   when 'inventory_purchase' then
    perform private.fi_event_keys(p,array['payment_bucket','net_amount','recoverable_tax']);
    perform private.fi_event_choice(p,'payment_bucket',array['cash','trade_payables','producer_payables']);
    perform private.fi_event_money(p,'net_amount',true);perform private.fi_event_money(p,'recoverable_tax',false);
   when 'expense' then
    perform private.fi_event_keys(p,array['expense_bucket','payment_bucket','net_amount','recoverable_tax','cash_flow']);
    k:=private.fi_event_choice(p,'expense_bucket',array['personnel_expense','administrative_expense','commercial_expense','finance_expense','income_tax_expense','other_expense']);
    perform private.fi_event_choice(p,'payment_bucket',array['cash','trade_payables','transport_payables','tax_payables','other_current_liabilities']);
    perform private.fi_event_choice(p,'cash_flow',case when k='finance_expense' then array['operating','financing'] else array['operating'] end);
    perform private.fi_event_money(p,'net_amount',true);perform private.fi_event_money(p,'recoverable_tax',false);
   when 'liability_payment' then
    perform private.fi_event_keys(p,array['liability_bucket','amount','cash_flow']);
    perform private.fi_event_choice(p,'liability_bucket',array['trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']);
    perform private.fi_event_choice(p,'cash_flow',array['operating','investing','financing']);perform private.fi_event_money(p,'amount',true);
   when 'loan_draw' then
    perform private.fi_event_keys(p,array['debt_bucket','amount']);
    perform private.fi_event_choice(p,'debt_bucket',array['short_term_debt','long_term_debt']);perform private.fi_event_money(p,'amount',true);
   when 'loan_repayment' then
    perform private.fi_event_keys(p,array['debt_bucket','principal','interest','interest_cash_flow']);
    perform private.fi_event_choice(p,'debt_bucket',array['short_term_debt','long_term_debt']);
    perform private.fi_event_choice(p,'interest_cash_flow',array['operating','financing']);
    n:=private.fi_event_money(p,'principal',false);t:=private.fi_event_money(p,'interest',false);
    if n+t<=0 then raise exception 'invalid projected amount' using errcode='22023';end if;
   when 'capex' then
    perform private.fi_event_keys(p,array['asset_bucket','payment_bucket','net_amount','recoverable_tax']);
    perform private.fi_event_choice(p,'asset_bucket',array['property_plant_equipment','intangible_assets']);
    perform private.fi_event_choice(p,'payment_bucket',array['cash','trade_payables','other_noncurrent_liabilities']);
    perform private.fi_event_money(p,'net_amount',true);perform private.fi_event_money(p,'recoverable_tax',false);
   when 'depreciation' then
    perform private.fi_event_keys(p,array['asset_bucket','amount']);
    perform private.fi_event_choice(p,'asset_bucket',array['property_plant_equipment','intangible_assets']);perform private.fi_event_money(p,'amount',true);
   when 'manual' then
    perform private.fi_event_keys(p,array['lines','cash_flow']);
    flow:=private.fi_event_choice(p,'cash_flow',array['none','operating','investing','financing']);
    if jsonb_typeof(p->'lines') is distinct from 'array' then raise exception 'invalid projected lines' using errcode='22023';end if;
    if jsonb_array_length(p->'lines') not between 2 and 36 then raise exception 'invalid projected lines' using errcode='22023';end if;
    seen_buckets:='{}';total_debit:=0;total_credit:=0;cash:=0;
    for l in select value from jsonb_array_elements(p->'lines') loop
     perform private.fi_event_keys(l,array['bucket','debit','credit']);
     k:=l->>'bucket';
     if jsonb_typeof(l->'bucket') is distinct from 'string' or not exists(select 1 from public.fi_account_buckets b where b.bucket=k) or k=any(seen_buckets) then raise exception 'invalid or duplicate projected category' using errcode='22023';end if;
     seen_buckets:=array_append(seen_buckets,k);
     n:=private.fi_event_money(l,'debit',false);t:=private.fi_event_money(l,'credit',false);
     if not ((n>0 and t=0) or (t>0 and n=0)) then raise exception 'invalid projected line' using errcode='22023';end if;
     total_debit:=total_debit+n;total_credit:=total_credit+t;
     if k='cash' then cash:=cash+n-t;end if;
    end loop;
    if total_debit<>total_credit or total_debit<=0 then raise exception 'unbalanced projected voucher' using errcode='22023';end if;
    if (cash=0)<>(flow='none') then raise exception 'invalid projected cash flow' using errcode='22023';end if;
   else raise exception 'unsupported projected event' using errcode='22023';
  end case;
  normalized:=array_append(normalized,e||jsonb_build_object('id',eid,'business_date',to_char(d,'YYYY-MM-DD'),'sequence',seq,'description',trim(e->>'description')));
 end loop;
 return (select coalesce(jsonb_agg(value order by value->>'business_date',(value->>'sequence')::integer),'[]'::jsonb) from unnest(normalized) as u(value));
end $$;
revoke all on function private.fi_event_money(jsonb,text,boolean),private.fi_event_choice(jsonb,text,text[]),private.fi_event_keys(jsonb,text[]),private.fi_validate_scenario_events(jsonb,date,integer) from public,anon,authenticated;

-- Validate the source envelope before the independent database compiler runs.
create function private.fi_validate_operating_source(source jsonb,org uuid,base_id uuid,horizon integer) returns void
language plpgsql immutable security invoker set search_path='' as $$
declare plan jsonb;kind text;row_count integer:=0;
begin
 perform private.fi_event_keys(source,array['compiler_version','plan']);
 if source->'compiler_version' is distinct from '1'::jsonb then raise exception 'unsupported operating compiler' using errcode='22023';end if;
 plan:=source->'plan';
 perform private.fi_event_keys(plan,array['id','organization_id','classification_version_id','months','sales','purchases','expenses','opening_settlements']);
 if jsonb_typeof(plan->'id') is distinct from 'string' or (plan->>'id')!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 or plan->>'organization_id' is distinct from org::text or plan->>'classification_version_id' is distinct from base_id::text
 or plan->'months' is distinct from to_jsonb(horizon)
 then raise exception 'operating source scope mismatch' using errcode='22023';end if;
 foreach kind in array array['sales','purchases','expenses','opening_settlements'] loop
  if jsonb_typeof(plan->kind) is distinct from 'array' then raise exception 'invalid operating source rows' using errcode='22023';end if;
  row_count:=row_count+jsonb_array_length(plan->kind);
 end loop;
 if row_count<1 or row_count>240 or octet_length(source::text)>200000 then raise exception 'operating source limit exceeded' using errcode='22023';end if;
end $$;
revoke all on function private.fi_validate_operating_source(jsonb,uuid,uuid,integer) from public,anon,authenticated;

-- Compiler v1: independent SQL reproduction of the persisted operating source.
-- All arithmetic uses exact decimal cents. No user-controlled code or SQL identifiers.
create function private.fi_plan_amount(n numeric) returns text
language plpgsql immutable security invoker set search_path='' as $$
begin
 if n is null or n<0 or n>=10000000000000000000000::numeric or n<>round(n,2) then
  raise exception 'operating plan amount out of range' using errcode='22023';
 end if;
 return (n::numeric(24,2))::text;
end $$;
create function private.fi_plan_int(p jsonb,k text,lo integer,hi integer) returns integer
language plpgsql immutable security invoker set search_path='' as $$
declare n numeric;
begin
 if jsonb_typeof(p->k) is distinct from 'number' then raise exception 'invalid operating plan integer' using errcode='22023';end if;
 n:=(p->>k)::numeric;
 if n<>trunc(n) or n<lo or n>hi then raise exception 'invalid operating plan integer' using errcode='22023';end if;
 return n::integer;
end $$;
create function private.fi_plan_product(p jsonb,price_key text,positive boolean) returns numeric
language plpgsql immutable security invoker set search_path='' as $$
declare qty numeric;n numeric;
begin
 if jsonb_typeof(p->'quantity') is distinct from 'string' or (p->>'quantity')!~'^[0-9]{1,15}(\.[0-9]{1,3})?$' then raise exception 'invalid operating quantity' using errcode='22023';end if;
 qty:=(p->>'quantity')::numeric;
 if qty<=0 then raise exception 'invalid operating quantity' using errcode='22023';end if;
 n:=round(qty*private.fi_event_money(p,price_key,false),2);
 perform private.fi_plan_amount(n);
 if positive and n<=0 then raise exception 'operating net rounds to zero' using errcode='22023';end if;
 return n;
end $$;
create function private.fi_plan_label(v jsonb) returns text
language plpgsql immutable security invoker set search_path='' as $$
declare s text;trimmed text;
-- ECMAScript trim whitespace, not PostgreSQL's default ASCII space only.
 ws text:=chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
 if jsonb_typeof(v) is distinct from 'string' then raise exception 'invalid operating label' using errcode='22023';end if;
 s:=v#>>'{}';trimmed:=btrim(s,ws);
 -- JS counts UTF-16 code units; supplementary code points count twice.
 if (select coalesce(sum(case when ascii(c)>65535 then 2 else 1 end),0) from regexp_split_to_table(s,'') as chars(c))>100
 or (select coalesce(sum(case when ascii(c)>65535 then 2 else 1 end),0) from regexp_split_to_table(trimmed,'') as chars(c))<3
 then raise exception 'invalid operating label' using errcode='22023';end if;
 return trimmed;
end $$;
create function private.fi_plan_maturities(gross numeric,terms jsonb) returns table(lag_days integer,amount numeric)
language plpgsql immutable security invoker set search_path='' as $$
declare item jsonb;lag_value integer;share_value integer;lags integer[]:='{}';total integer:=0;cents numeric;leftover integer;
begin
 if jsonb_typeof(terms) is distinct from 'array' then raise exception 'invalid operating payment terms' using errcode='22023';end if;
 if jsonb_array_length(terms) not between 1 and 12 then raise exception 'invalid operating payment terms' using errcode='22023';end if;
 perform private.fi_plan_amount(gross);
 if gross<=0 then raise exception 'invalid operating gross amount' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(terms) loop
  perform private.fi_event_keys(item,array['lag_days','share_bps']);
  lag_value:=private.fi_plan_int(item,'lag_days',0,730);share_value:=private.fi_plan_int(item,'share_bps',1,10000);
  if lag_value=any(lags) then raise exception 'duplicate operating maturity' using errcode='22023';end if;
  lags:=array_append(lags,lag_value);total:=total+share_value;
 end loop;
 if total<>10000 then raise exception 'operating payment terms must sum to 100 percent' using errcode='22023';end if;
 cents:=gross*100;
 return query
 with shares as (
  select (v->>'lag_days')::integer lag,(v->>'share_bps')::integer share
  from jsonb_array_elements(terms) a(v)
 ),parts as (
  select lag,div(cents*share,10000) whole,mod(cents*share,10000) fraction from shares
 ),ranked as (
  select lag,whole,row_number() over(order by fraction desc,lag) rank_value,cents-sum(whole) over() residual from parts
 )
 select lag,(whole+case when rank_value<=residual then 1 else 0 end)*0.01 from ranked order by lag;
end $$;
create function private.fi_plan_item(row_id text,label_value text,day_value date,phase integer,kind text,stage text,payload jsonb) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('row_id',row_id,'label',label_value,'date',to_char(day_value,'YYYY-MM-DD'),'phase',phase,'kind',kind,'stage',stage,'payload',payload)
$$;
create function private.fi_plan_settlement(row_id text,label_value text,day_value date,bucket text,amount numeric,stage text) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select private.fi_plan_item(row_id,label_value,day_value,case when bucket='trade_receivables' then 50 else 40 end,
 case when bucket='trade_receivables' then 'collection' else 'liability_payment' end,stage,
 case when bucket='trade_receivables' then jsonb_build_object('amount',private.fi_plan_amount(amount))
 else jsonb_build_object('liability_bucket',bucket,'amount',private.fi_plan_amount(amount),'cash_flow','operating') end)
$$;
create function private.fi_compile_operating_source_v1(source jsonb,org uuid,base_id uuid,start_day date,horizon integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare plan jsonb;row_kind text;r jsonb;row_id text;label_value text;day_value date;stop_day date;
 ids text[]:='{}';items jsonb[]:='{}';net numeric;tax numeric;gross numeric;cost numeric;bps integer;
 bucket text;category text;terms jsonb;term record;due date;amount numeric;opening_balance numeric;already numeric;
 scheduled jsonb:='{}';namespace text;item jsonb;event_list jsonb;idx bigint;seq bigint;event_id text;
begin
 perform private.fi_validate_operating_source(source,org,base_id,horizon);
 if start_day is null or horizon not between 1 and 36 then raise exception 'invalid operating horizon' using errcode='22023';end if;
 stop_day:=(start_day+make_interval(months=>horizon))::date;
 if stop_day>=date '10000-01-01' then raise exception 'invalid operating horizon' using errcode='22023';end if;
 plan:=source->'plan';namespace:=plan->>'id';
 foreach row_kind in array array['purchases','sales','expenses','opening_settlements'] loop
  for r in select value from jsonb_array_elements(plan->row_kind) loop
   if jsonb_typeof(r->'id') is distinct from 'string' or (r->>'id')!~'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or (r->>'id')=any(ids)
   or jsonb_typeof(r->'date') is distinct from 'string' or (r->>'date')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid or duplicate operating row' using errcode='22023';end if;
   row_id:=r->>'id';ids:=array_append(ids,row_id);label_value:=private.fi_plan_label(r->'label');
   day_value:=(r->>'date')::date;
   if to_char(day_value,'YYYY-MM-DD')<>r->>'date' or day_value<start_day or day_value>=date '10000-01-01' or
   (row_kind='opening_settlements' and day_value>stop_day+730) or (row_kind<>'opening_settlements' and day_value>=stop_day)
   then raise exception 'operating row outside horizon' using errcode='22023';end if;
   if row_kind='opening_settlements' then
    perform private.fi_event_keys(r,array['id','label','date','bucket','amount']);
    bucket:=private.fi_event_choice(r,'bucket',array['trade_receivables','trade_payables','producer_payables','transport_payables','tax_payables','other_current_liabilities','other_noncurrent_liabilities']);
    amount:=private.fi_event_money(r,'amount',true);
    already:=coalesce((scheduled->>bucket)::numeric,0)+amount;
    select coalesce(sum(case when cl.account_class='asset' then cl.cumulative_debit-cl.cumulative_credit else cl.cumulative_credit-cl.cumulative_debit end),0)
    into opening_balance from public.fi_classification_lines cl where cl.organization_id=org and cl.version_id=base_id and cl.bucket=(r->>'bucket');
    if already>opening_balance then raise exception 'opening settlement exceeds approved balance' using errcode='22023';end if;
    scheduled:=scheduled||jsonb_build_object(bucket,already);
    if day_value<stop_day then items:=array_append(items,private.fi_plan_settlement(row_id,label_value,day_value,bucket,amount,'opening_settlement'));end if;
    continue;
   elsif row_kind='sales' then
    perform private.fi_event_keys(r,array['id','label','date','quantity','unit_price','unit_cost','revenue_bucket','output_tax_bps','collection_terms']);
    category:=private.fi_event_choice(r,'revenue_bucket',array['agricultural_sales','commission_revenue','other_operating_revenue']);
    bucket:='trade_receivables';net:=private.fi_plan_product(r,'unit_price',true);cost:=private.fi_plan_product(r,'unit_cost',false);
    if category<>'agricultural_sales' and cost<>0 then raise exception 'noninventory revenue with inventory cost' using errcode='22023';end if;
    bps:=private.fi_plan_int(r,'output_tax_bps',0,10000);tax:=round(net*bps*0.0001,2);terms:=r->'collection_terms';
    items:=array_append(items,private.fi_plan_item(row_id,label_value,day_value,20,'sale','sale',
     jsonb_build_object('revenue_bucket',category,'payment_bucket',bucket,'net_amount',private.fi_plan_amount(net),'output_tax',private.fi_plan_amount(tax))));
    if cost>0 then items:=array_append(items,private.fi_plan_item(row_id,label_value,day_value,30,'cost_of_sale','cost_of_sale',jsonb_build_object('amount',private.fi_plan_amount(cost))));end if;
   elsif row_kind='purchases' then
    perform private.fi_event_keys(r,array['id','label','date','quantity','unit_cost','recoverable_tax_bps','payable_bucket','payment_terms']);
    bucket:=private.fi_event_choice(r,'payable_bucket',array['trade_payables','producer_payables']);
    net:=private.fi_plan_product(r,'unit_cost',true);bps:=private.fi_plan_int(r,'recoverable_tax_bps',0,10000);tax:=round(net*bps*0.0001,2);terms:=r->'payment_terms';
    items:=array_append(items,private.fi_plan_item(row_id,label_value,day_value,10,'inventory_purchase','purchase',
     jsonb_build_object('payment_bucket',bucket,'net_amount',private.fi_plan_amount(net),'recoverable_tax',private.fi_plan_amount(tax))));
   else
    perform private.fi_event_keys(r,array['id','label','date','amount','expense_bucket','payable_bucket','recoverable_tax_bps','payment_terms']);
    category:=private.fi_event_choice(r,'expense_bucket',array['personnel_expense','administrative_expense','commercial_expense','income_tax_expense','other_expense']);
    bucket:=private.fi_event_choice(r,'payable_bucket',array['trade_payables','transport_payables','tax_payables','other_current_liabilities']);
    net:=private.fi_event_money(r,'amount',true);bps:=private.fi_plan_int(r,'recoverable_tax_bps',0,10000);tax:=round(net*bps*0.0001,2);terms:=r->'payment_terms';
    if category='income_tax_expense' and tax<>0 then raise exception 'income tax cannot have recoverable tax' using errcode='22023';end if;
    items:=array_append(items,private.fi_plan_item(row_id,label_value,day_value,25,'expense','expense',
     jsonb_build_object('expense_bucket',category,'payment_bucket',bucket,'net_amount',private.fi_plan_amount(net),'recoverable_tax',private.fi_plan_amount(tax),'cash_flow','operating')));
   end if;
   gross:=net+tax;perform private.fi_plan_amount(gross);
   for term in select * from private.fi_plan_maturities(gross,terms) loop
    due:=day_value+term.lag_days;
    if due>=date '10000-01-01' then raise exception 'operating maturity date overflow' using errcode='22023';end if;
    if term.amount>0 and due<stop_day then items:=array_append(items,private.fi_plan_settlement(row_id,label_value,due,bucket,term.amount,case when bucket='trade_receivables' then 'collection' else 'payment' end));end if;
   end loop;
   if cardinality(items)>2000 then raise exception 'operating plan event limit exceeded' using errcode='22023';end if;
  end loop;
 end loop;
 if cardinality(items)>2000 then raise exception 'operating plan event limit exceeded' using errcode='22023';end if;
 -- Match JS date/phase/UUID/stage order exactly, independent of DB locale.
 with ordered as (
  select v,row_number() over(order by (v->>'date') collate "C",(v->>'phase')::int,(v->>'row_id') collate "C",(v->>'stage') collate "C") ordinal,
  row_number() over(partition by v->>'date' order by (v->>'phase')::int,(v->>'row_id') collate "C",(v->>'stage') collate "C") sequence_no
  from unnest(items) a(v)
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'id',left(namespace,24)||lpad(to_hex((('x'||right(namespace,12))::bit(48)::bigint)#ordinal),12,'0'),
  'business_date',v->>'date','sequence',sequence_no,'kind',v->>'kind',
  'description',(v->>'label')||' | '||(v->>'stage')||' | '||(v->>'row_id'),'payload',v->'payload') order by ordinal),'[]'::jsonb)
 into event_list from ordered;
 return private.fi_validate_scenario_events(event_list,start_day,horizon);
end $$;
create function private.fi_check_operating_source_events(source jsonb,org uuid,base_id uuid,start_day date,horizon integer,events jsonb) returns void
language plpgsql stable security invoker set search_path='' as $$
declare generated jsonb;
begin
 generated:=private.fi_compile_operating_source_v1(source,org,base_id,start_day,horizon);
 if exists(select 1 from jsonb_array_elements(generated) g(v) where not exists(select 1 from jsonb_array_elements(events) e(v) where e.v=g.v))
 then raise exception 'operating source event mismatch' using errcode='22023';end if;
end $$;
revoke all on function private.fi_plan_amount(numeric),private.fi_plan_int(jsonb,text,integer,integer),private.fi_plan_product(jsonb,text,boolean),private.fi_plan_label(jsonb),private.fi_plan_maturities(numeric,jsonb),private.fi_plan_item(text,text,date,integer,text,text,jsonb),private.fi_plan_settlement(text,text,date,text,numeric,text),private.fi_compile_operating_source_v1(jsonb,uuid,uuid,date,integer),private.fi_check_operating_source_events(jsonb,uuid,uuid,date,integer,jsonb) from public,anon,authenticated;

create function private.fi_scenario_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype; sc public.fi_scenarios%rowtype;
 base public.fi_classification_status%rowtype; snap public.ledger_close_snapshots%rowtype;
 prev public.fi_scenario_revisions%rowtype; sid uuid; rid uuid;parent uuid;selected_base_id uuid;
 revision_no integer;horizon integer;title_value text;note_value text;normalized jsonb;source_value jsonb;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.scenario.create','fi.scenario.revise') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>480000 then raise exception 'invalid scenario command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='fi.scenario.create' then
  perform private.fi_event_keys(p-'operating_source',array['classification_version_id','title','note','months','events']);
  selected_base_id:=(p->>'classification_version_id')::uuid;revision_no:=1;
 else
  perform private.fi_event_keys(p-'operating_source',array['scenario_id','expected_revision_id','title','note','months','events']);
  sid:=(p->>'scenario_id')::uuid;parent:=(p->>'expected_revision_id')::uuid;
  select * into strict sc from public.fi_scenarios where organization_id=org and id=sid;
  select * into strict prev from public.fi_scenario_revisions where organization_id=org and scenario_id=sid order by revision desc limit 1;
  if parent is distinct from prev.id then raise exception 'scenario revision conflict' using errcode='40001';end if;
  if prev.operating_source is not null and not (p ? 'operating_source') then raise exception 'explicit operating source decision required' using errcode='22023';end if;
  selected_base_id:=sc.classification_version_id;revision_no:=prev.revision+1;
 end if;
 if revision_no>10000 or jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'note') is distinct from 'string'
 or length(trim(p->>'title')) not between 3 and 120 or length(trim(p->>'note')) not between 5 and 500
 or jsonb_typeof(p->'months') is distinct from 'number' or (p->>'months')!~'^[0-9]{1,2}$' then raise exception 'invalid scenario metadata' using errcode='22023';end if;
 horizon:=(p->>'months')::integer;title_value:=trim(p->>'title');note_value:=trim(p->>'note');
 select * into strict base from public.fi_classification_status where organization_id=org and id=selected_base_id and status='approved';
 select * into strict snap from public.ledger_close_snapshots where organization_id=org and period_id=base.period_id;
 if snap.purchase_clearing_balance<>0 or snap.consignment_clearing_balance<>0
 or not exists(select 1 from public.fi_classification_lines cl where cl.organization_id=org and cl.version_id=selected_base_id)
 or (select coalesce(sum(cumulative_debit-cumulative_credit),0) from public.fi_classification_lines cl where cl.organization_id=org and cl.version_id=selected_base_id and bucket='cash')<0
 then raise exception 'approved projection baseline blocked' using errcode='22023';end if;
 source_value:=nullif(p->'operating_source','null'::jsonb);
 normalized:=private.fi_validate_scenario_events(p->'events',(snap.month_start+interval '1 month')::date,horizon);
 if source_value is not null then perform private.fi_check_operating_source_events(source_value,org,selected_base_id,(snap.month_start+interval '1 month')::date,horizon,normalized);end if;
 if act='fi.scenario.create' then
  insert into public.fi_scenarios(organization_id,classification_version_id,created_by) values(org,selected_base_id,actor) returning id into sid;
 end if;
 insert into public.fi_scenario_revisions(organization_id,scenario_id,revision,parent_revision_id,title,note,months,events,operating_source,input_sha256,created_by)
 values(org,sid,revision_no,parent,title_value,note_value,horizon,normalized,source_value,encode(sha256(convert_to((jsonb_build_object('engine_version',1,'classification_version_id',selected_base_id,'months',horizon,'events',normalized)||case when source_value is null then '{}'::jsonb else jsonb_build_object('operating_source',source_value) end)::text,'UTF8')),'hex'),actor) returning id into rid;
 answer:=jsonb_build_object('id',rid,'scenario_id',sid,'revision',revision_no,'status','saved_inputs');
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_scenario_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_scenario_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_scenario_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_scenario_command(org,req,act,p)$$;
revoke all on function public.fi_scenario_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_scenario_command(uuid,uuid,text,jsonb) to authenticated;

create view public.fi_scenario_heads with(security_invoker=true) as
select s.organization_id,s.id scenario_id,s.classification_version_id,b.period_id,
 r.id revision_id,r.revision,r.title,r.note,r.months,r.engine_version,jsonb_array_length(r.events) event_count,
 r.input_sha256,r.created_by,r.created_at
from public.fi_scenarios s join public.fi_classification_versions b on b.organization_id=s.organization_id and b.id=s.classification_version_id
join lateral(select * from public.fi_scenario_revisions r where r.organization_id=s.organization_id and r.scenario_id=s.id order by r.revision desc limit 1) r on true;
revoke all on public.fi_scenario_heads from public,anon,authenticated;
grant select on public.fi_scenario_heads to authenticated;
create function public.fi_read_scenario_revision(org uuid,scenario uuid,revision_id uuid default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare sc public.fi_scenarios%rowtype; r public.fi_scenario_revisions%rowtype; period_value uuid; digest_value text;
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into sc from public.fi_scenarios where organization_id=org and id=scenario;
 if not found then return null;end if;
 select sr.* into r from public.fi_scenario_revisions sr where sr.organization_id=org and sr.scenario_id=scenario and (revision_id is null or sr.id=revision_id) order by sr.revision desc limit 1;
 if not found then return null;end if;
 select period_id into strict period_value from public.fi_classification_status where organization_id=org and id=sc.classification_version_id and status='approved';
 digest_value:=encode(sha256(convert_to((jsonb_build_object('engine_version',r.engine_version,'classification_version_id',sc.classification_version_id,'months',r.months,'events',r.events)||case when r.operating_source is null then '{}'::jsonb else jsonb_build_object('operating_source',r.operating_source) end)::text,'UTF8')),'hex');
 if digest_value is distinct from r.input_sha256 then raise exception 'scenario input digest mismatch' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'organization_id',org,'scenario_id',sc.id,'revision_id',r.id,'revision',r.revision,'parent_revision_id',r.parent_revision_id,
 'classification_version_id',sc.classification_version_id,'period_id',period_value,'title',r.title,'note',r.note,'months',r.months,'engine_version',r.engine_version,
 'events',r.events,'operating_source',r.operating_source,'input_sha256',r.input_sha256,'created_by',r.created_by,'created_at',r.created_at,'status','saved_inputs');
end $$;
revoke all on function public.fi_read_scenario_revision(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.fi_read_scenario_revision(uuid,uuid,uuid) to authenticated;

-- supabase/financial-intelligence/pending/fi_z_budget_governance.sql
create table public.fi_budget_proposals(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 scenario_id uuid not null,scenario_revision_id uuid not null,
 replaces_budget_id uuid,
 start_month date not null,end_month_exclusive date not null,
 currency_code char(3) not null check(currency_code~'^[A-Z]{3}$'),
 scenario_input_sha256 text not null check(scenario_input_sha256~'^[0-9a-f]{64}$'),
 title text not null check(length(trim(title)) between 3 and 120),
 note text not null check(length(trim(note)) between 5 and 500),
 proposed_by uuid not null references auth.users(id),proposed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,scenario_revision_id),
 foreign key(organization_id,scenario_id,scenario_revision_id) references public.fi_scenario_revisions(organization_id,scenario_id,id),
 foreign key(organization_id,replaces_budget_id) references public.fi_budget_proposals(organization_id,id),
 check(start_month<end_month_exclusive and extract(day from start_month)=1 and extract(day from end_month_exclusive)=1 and end_month_exclusive<=start_month+interval '36 months'),
 check(replaces_budget_id is distinct from id)
);
create index fi_budget_scope_idx on public.fi_budget_proposals(organization_id,start_month,end_month_exclusive);
create index fi_budget_scenario_idx on public.fi_budget_proposals(organization_id,scenario_id,scenario_revision_id);
create index fi_budget_replace_idx on public.fi_budget_proposals(organization_id,replaces_budget_id);
create index fi_budget_proposer_idx on public.fi_budget_proposals(proposed_by);
create table public.fi_budget_decisions(
 organization_id uuid not null,budget_id uuid not null,
 decision text not null check(decision in ('approved','rejected','withdrawn')),
 decided_by uuid not null references auth.users(id),decided_at timestamptz not null default clock_timestamp(),
 note text not null check(length(trim(note)) between 5 and 500),
 primary key(organization_id,budget_id),
 foreign key(organization_id,budget_id) references public.fi_budget_proposals(organization_id,id)
);
create index fi_budget_decider_idx on public.fi_budget_decisions(decided_by);
alter table public.fi_budget_proposals enable row level security;
alter table public.fi_budget_decisions enable row level security;
revoke all on public.fi_budget_proposals,public.fi_budget_decisions from public,anon,authenticated;
grant select on public.fi_budget_proposals,public.fi_budget_decisions to authenticated;
create policy fi_budget_proposal_read on public.fi_budget_proposals for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fi_budget_decision_read on public.fi_budget_decisions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fi_budget_proposal_immutable before update or delete on public.fi_budget_proposals for each row execute function private.fi_immutable();
create trigger fi_budget_decision_immutable before update or delete on public.fi_budget_decisions for each row execute function private.fi_immutable();

create view public.fi_budget_status with(security_invoker=true) as
select p.*,r.revision scenario_revision,r.created_by scenario_created_by,
 d.decision,d.decided_by,d.decided_at,d.note decision_note,
 successor.id replaced_by_budget_id,
 case when d.decision is null then 'pending'
      when d.decision='approved' and successor.id is not null then 'superseded'
      else d.decision end status
from public.fi_budget_proposals p
join public.fi_scenario_revisions r on r.organization_id=p.organization_id and r.scenario_id=p.scenario_id and r.id=p.scenario_revision_id
left join public.fi_budget_decisions d on d.organization_id=p.organization_id and d.budget_id=p.id
left join lateral(
 select s.id from public.fi_budget_proposals s
 join public.fi_budget_decisions sd on sd.organization_id=s.organization_id and sd.budget_id=s.id and sd.decision='approved'
 where s.organization_id=p.organization_id and s.replaces_budget_id=p.id
 order by sd.decided_at,s.id limit 1
) successor on true;
revoke all on public.fi_budget_status from public,anon,authenticated;
grant select on public.fi_budget_status to authenticated;

create function private.fi_budget_check_scope(org uuid,first_month date,last_month date,cc text,predecessor uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare old public.fi_budget_status%rowtype;
begin
 if predecessor is not null then
  select * into old from public.fi_budget_status where organization_id=org and id=predecessor;
  if not found or old.status<>'approved' then raise exception 'budget predecessor is no longer active' using errcode='40001';end if;
  if old.start_month<>first_month or old.end_month_exclusive<>last_month or old.currency_code<>cc then raise exception 'budget replacement must preserve scope' using errcode='22023';end if;
 end if;
 if exists(select 1 from public.fi_budget_status b where b.organization_id=org and b.status='approved'
 and b.id is distinct from predecessor and b.start_month<last_month and b.end_month_exclusive>first_month)
 then raise exception 'active budget overlaps requested horizon' using errcode='40001';end if;
end $$;
revoke all on function private.fi_budget_check_scope(uuid,date,date,text,uuid) from public,anon,authenticated;

create function private.fi_budget_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;
 proposal public.fi_budget_status%rowtype;sr public.fi_scenario_revisions%rowtype;
 source public.fi_scenarios%rowtype;snap public.ledger_close_snapshots%rowtype;
 revision_key uuid;scenario_key uuid;budget_key uuid;predecessor uuid;
 first_month date;last_month date;decision_value text;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.budget.propose','fi.budget.decide') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8000 then raise exception 'invalid budget command' using errcode='22023';end if;
 -- Serialize all financial governance commands at organization level, including replacement decisions.
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if jsonb_typeof(p->'note') is distinct from 'string' or length(trim(p->>'note')) not between 5 and 500 then raise exception 'budget decision reason required' using errcode='22023';end if;
 note_value:=trim(p->>'note');
 if act='fi.budget.propose' then
  perform private.fi_event_keys(p,array['scenario_id','scenario_revision_id','replaces_budget_id','title','note']);
  if jsonb_typeof(p->'title') is distinct from 'string' or length(trim(p->>'title')) not between 3 and 120 then raise exception 'invalid budget title' using errcode='22023';end if;
  scenario_key:=(p->>'scenario_id')::uuid;revision_key:=(p->>'scenario_revision_id')::uuid;predecessor:=(p->>'replaces_budget_id')::uuid;
  select * into strict sr from public.fi_scenario_revisions where organization_id=org and scenario_id=scenario_key and id=revision_key;
  select * into strict source from public.fi_scenarios where organization_id=org and id=scenario_key;
  select s.* into strict snap from public.ledger_close_snapshots s join public.fi_classification_status c on c.organization_id=s.organization_id and c.period_id=s.period_id
   where c.organization_id=org and c.id=source.classification_version_id and c.status='approved';
  first_month:=(snap.month_start+interval '1 month')::date;
  last_month:=(first_month+make_interval(months=>sr.months))::date;
  perform private.fi_budget_check_scope(org,first_month,last_month,snap.currency_code,predecessor);
  insert into public.fi_budget_proposals(organization_id,scenario_id,scenario_revision_id,replaces_budget_id,start_month,end_month_exclusive,currency_code,scenario_input_sha256,title,note,proposed_by)
   values(org,scenario_key,revision_key,predecessor,first_month,last_month,snap.currency_code,sr.input_sha256,trim(p->>'title'),note_value,actor) returning id into budget_key;
  answer:=jsonb_build_object('id',budget_key,'status','pending');
 else
  perform private.fi_event_keys(p,array['id','decision','note']);
  budget_key:=(p->>'id')::uuid;
  decision_value:=private.fi_event_choice(p,'decision',array['approved','rejected','withdrawn']);
  select * into strict proposal from public.fi_budget_status where organization_id=org and id=budget_key;
  if proposal.status<>'pending' then raise exception 'budget decision already recorded' using errcode='40001';end if;
  if decision_value='withdrawn' then
   if actor<>proposal.proposed_by then raise exception 'only proposer may withdraw' using errcode='42501';end if;
  else
   if not private.has_role(org,array['owner','admin']) or actor=proposal.proposed_by or actor=proposal.scenario_created_by then raise exception 'independent management review required' using errcode='42501';end if;
   if decision_value='approved' then
    perform private.fi_budget_check_scope(org,proposal.start_month,proposal.end_month_exclusive,proposal.currency_code,proposal.replaces_budget_id);
   end if;
  end if;
  insert into public.fi_budget_decisions(organization_id,budget_id,decision,decided_by,note) values(org,budget_key,decision_value,actor,note_value);
  answer:=jsonb_build_object('id',budget_key,'status',decision_value);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_budget_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_budget_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_budget_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_budget_command(org,req,act,p)$$;
revoke all on function public.fi_budget_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_budget_command(uuid,uuid,text,jsonb) to authenticated;

-- supabase/financial-intelligence/pending/fi_zz_sector_references.sql
-- Reviewed external aggregates; never individual company financial records.
-- This pending extension depends on the FI classification foundation.
create table public.fi_sector_references(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 reference_year integer not null check(reference_year between 2000 and 2100),
 country_code text not null default 'CO' check(country_code='CO'),
 ciiu_code text not null check(ciiu_code~'^[0-9]{4}$'),
 company_size text not null check(company_size in ('micro','small','medium','large','all')),
 geography text not null check(length(trim(geography)) between 2 and 160),
 cohort_definition text not null check(length(trim(cohort_definition)) between 10 and 1000),
 publisher text not null check(length(trim(publisher)) between 2 and 180),
 publication_title text not null check(length(trim(publication_title)) between 3 and 240),
 source_url text not null check(length(source_url)<=1000 and source_url~'^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#]|$)' and source_url!~'[[:space:]]'),
 source_locator text not null check(length(trim(source_locator)) between 2 and 200),
 publication_date date not null,
 methodology text not null check(length(trim(methodology)) between 10 and 2000),
 metrics jsonb not null check(jsonb_typeof(metrics)='array' and jsonb_array_length(metrics) between 1 and 4),
 proposed_by uuid not null references auth.users(id),
 proposed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),
 check(publication_date>=make_date(reference_year+1,1,1))
);
create index fi_sector_reference_scope_idx on public.fi_sector_references(organization_id,reference_year,ciiu_code,company_size,proposed_at desc);
create index fi_sector_reference_proposer_idx on public.fi_sector_references(proposed_by);
create table public.fi_sector_reference_decisions(
 organization_id uuid not null,
 reference_id uuid not null,
 decision text not null check(decision in ('approved','rejected','withdrawn')),
 decided_by uuid not null references auth.users(id),
 decided_at timestamptz not null default clock_timestamp(),
 note text not null check(length(trim(note)) between 5 and 1000),
 primary key(organization_id,reference_id),
 foreign key(organization_id,reference_id) references public.fi_sector_references(organization_id,id)
);
create index fi_sector_reference_decider_idx on public.fi_sector_reference_decisions(decided_by);
alter table public.fi_sector_references enable row level security;
alter table public.fi_sector_reference_decisions enable row level security;
revoke all on public.fi_sector_references,public.fi_sector_reference_decisions from public,anon,authenticated;
grant select on public.fi_sector_references,public.fi_sector_reference_decisions to authenticated;
create policy fi_sector_reference_read on public.fi_sector_references for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fi_sector_decision_read on public.fi_sector_reference_decisions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fi_sector_reference_immutable before update or delete on public.fi_sector_references for each row execute function private.fi_immutable();
create trigger fi_sector_reference_decision_immutable before update or delete on public.fi_sector_reference_decisions for each row execute function private.fi_immutable();
create view public.fi_sector_reference_status with(security_invoker=true) as
select r.*,coalesce(d.decision,'pending') status,d.decided_by,d.decided_at,d.note decision_note
from public.fi_sector_references r
left join public.fi_sector_reference_decisions d on d.organization_id=r.organization_id and d.reference_id=r.id;
revoke all on public.fi_sector_reference_status from public,anon,authenticated;
grant select on public.fi_sector_reference_status to authenticated;

create function private.fi_sector_validate_metrics(items jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare row_value jsonb; key_value text; seen text[]:=array[]::text[]; med numeric; lower_value numeric; upper_value numeric;
begin
 if jsonb_typeof(items) is distinct from 'array' then raise exception 'invalid reference metrics' using errcode='22023';end if;
 if jsonb_array_length(items) not between 1 and 4 then raise exception 'invalid reference metrics' using errcode='22023';end if;
 for row_value in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(row_value) is distinct from 'object' then raise exception 'invalid metric object' using errcode='22023';end if;
  if (select count(*) from jsonb_object_keys(row_value))<>5 or not(row_value ?& array['key','median','p25','p75','sample_count']) then raise exception 'invalid metric keys' using errcode='22023';end if;
  key_value:=row_value->>'key';
  if jsonb_typeof(row_value->'key') is distinct from 'string' or key_value not in ('direct_margin','operating_margin','net_margin','liabilities_to_assets') or key_value=any(seen) then raise exception 'invalid metric key' using errcode='22023';end if;
  seen:=array_append(seen,key_value);
  if jsonb_typeof(row_value->'sample_count') is distinct from 'number' or coalesce(row_value->>'sample_count','')!~'^[0-9]{1,9}$' then raise exception 'invalid sample count' using errcode='22023';end if;
  if (row_value->>'sample_count')::integer<5 then raise exception 'sample below minimum disclosure threshold' using errcode='22023';end if;
  if jsonb_typeof(row_value->'median') is distinct from 'string' or coalesce(row_value->>'median','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' then raise exception 'invalid median' using errcode='22023';end if;
  med:=(row_value->>'median')::numeric;
  if key_value='liabilities_to_assets' and med<0 then raise exception 'invalid liabilities ratio' using errcode='22023';end if;
  if row_value->'p25'='null'::jsonb and row_value->'p75'='null'::jsonb then continue;end if;
  if jsonb_typeof(row_value->'p25') is distinct from 'string' or jsonb_typeof(row_value->'p75') is distinct from 'string' or coalesce(row_value->>'p25','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' or coalesce(row_value->>'p75','')!~'^-?[0-9]{1,8}([.][0-9]{1,4})?$' then raise exception 'invalid quartiles' using errcode='22023';end if;
  lower_value:=(row_value->>'p25')::numeric;upper_value:=(row_value->>'p75')::numeric;
  if lower_value>med or med>upper_value or (key_value='liabilities_to_assets' and lower_value<0) then raise exception 'inconsistent quartiles' using errcode='22023';end if;
 end loop;
end $$;
revoke all on function private.fi_sector_validate_metrics(jsonb) from public,anon,authenticated;

create function private.fi_sector_reference_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;reference_row public.fi_sector_reference_status%rowtype;reference_key uuid;yr integer;published date;decision_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.sector.propose','fi.sector.decide') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if act='fi.sector.propose' then
  perform private.fi_event_keys(p,array['reference_year','ciiu_code','company_size','geography','cohort_definition','publisher','publication_title','source_url','source_locator','publication_date','methodology','metrics']);
  if jsonb_typeof(p->'reference_year') is distinct from 'number' or coalesce(p->>'reference_year','')!~'^[0-9]{4}$' then raise exception 'invalid reference year' using errcode='22023';end if;
  yr:=(p->>'reference_year')::integer;
  if yr not between 2000 and 2100 then raise exception 'invalid reference year' using errcode='22023';end if;
  if exists(select 1 from unnest(array['ciiu_code','company_size','geography','cohort_definition','publisher','publication_title','source_url','source_locator','publication_date','methodology']) k where jsonb_typeof(p->k) is distinct from 'string') then raise exception 'invalid reference fields' using errcode='22023';end if;
  if coalesce(p->>'publication_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'invalid publication date' using errcode='22023';end if;
  published:=(p->>'publication_date')::date;
  if published<make_date(yr+1,1,1) or published>current_date then raise exception 'invalid publication date' using errcode='22023';end if;
  perform private.fi_sector_validate_metrics(p->'metrics');
  insert into public.fi_sector_references(organization_id,reference_year,ciiu_code,company_size,geography,cohort_definition,publisher,publication_title,source_url,source_locator,publication_date,methodology,metrics,proposed_by)
  values(org,yr,trim(p->>'ciiu_code'),p->>'company_size',trim(p->>'geography'),trim(p->>'cohort_definition'),trim(p->>'publisher'),trim(p->>'publication_title'),trim(p->>'source_url'),trim(p->>'source_locator'),published,trim(p->>'methodology'),p->'metrics',actor)
  returning id into reference_key;
  answer:=jsonb_build_object('id',reference_key,'status','pending');
 else
  perform private.fi_event_keys(p,array['id','decision','note']);
  reference_key:=(p->>'id')::uuid;
  decision_value:=private.fi_event_choice(p,'decision',array['approved','rejected','withdrawn']);
  if jsonb_typeof(p->'note') is distinct from 'string' or length(trim(p->>'note')) not between 5 and 1000 then raise exception 'review reason required' using errcode='22023';end if;
  select * into strict reference_row from public.fi_sector_reference_status where organization_id=org and id=reference_key;
  if reference_row.status<>'pending' then raise exception 'decision already recorded' using errcode='40001';end if;
  if decision_value='withdrawn' then
   if actor<>reference_row.proposed_by then raise exception 'only proposer may withdraw' using errcode='42501';end if;
  elsif actor=reference_row.proposed_by or not private.has_role(org,array['owner','admin']) then
   raise exception 'independent review required' using errcode='42501';
  end if;
  insert into public.fi_sector_reference_decisions(organization_id,reference_id,decision,decided_by,note) values(org,reference_key,decision_value,actor,trim(p->>'note'));
  answer:=jsonb_build_object('id',reference_key,'status',decision_value);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_sector_reference_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_sector_reference_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_sector_reference_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_sector_reference_command(org,req,act,p)$$;
revoke all on function public.fi_sector_reference_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_sector_reference_command(uuid,uuid,text,jsonb) to authenticated;
commit;

begin;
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
create policy fi_bucket_read on public.fi_account_buckets for select to authenticated using(true);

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
commit;

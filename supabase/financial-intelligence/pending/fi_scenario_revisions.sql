begin;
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
commit;

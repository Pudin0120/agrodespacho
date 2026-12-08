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
 input_sha256 text not null check(input_sha256~'^[0-9a-f]{64}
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

create function private.fi_scenario_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype; sc public.fi_scenarios%rowtype;
 base public.fi_classification_status%rowtype; snap public.ledger_close_snapshots%rowtype;
 prev public.fi_scenario_revisions%rowtype; sid uuid; rid uuid;parent uuid;version_id uuid;
 revision_no integer;horizon integer;title_value text;note_value text;normalized jsonb;answer jsonb;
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
  perform private.fi_event_keys(p,array['classification_version_id','title','note','months','events']);
  version_id:=(p->>'classification_version_id')::uuid;revision_no:=1;
 else
  perform private.fi_event_keys(p,array['scenario_id','expected_revision_id','title','note','months','events']);
  sid:=(p->>'scenario_id')::uuid;parent:=(p->>'expected_revision_id')::uuid;
  select * into strict sc from public.fi_scenarios where organization_id=org and id=sid;
  select * into strict prev from public.fi_scenario_revisions where organization_id=org and scenario_id=sid order by revision desc limit 1;
  if parent is distinct from prev.id then raise exception 'scenario revision conflict' using errcode='40001';end if;
  version_id:=sc.classification_version_id;revision_no:=prev.revision+1;
 end if;
 if revision_no>10000 or jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'note') is distinct from 'string'
 or length(trim(p->>'title')) not between 3 and 120 or length(trim(p->>'note')) not between 5 and 500
 or jsonb_typeof(p->'months') is distinct from 'number' or (p->>'months')!~'^[0-9]{1,2}$' then raise exception 'invalid scenario metadata' using errcode='22023';end if;
 horizon:=(p->>'months')::integer;title_value:=trim(p->>'title');note_value:=trim(p->>'note');
 select * into strict base from public.fi_classification_status where organization_id=org and id=version_id and status='approved';
 select * into strict snap from public.ledger_close_snapshots where organization_id=org and period_id=base.period_id;
 if snap.purchase_clearing_balance<>0 or snap.consignment_clearing_balance<>0
 or not exists(select 1 from public.fi_classification_lines where organization_id=org and version_id=version_id)
 or (select coalesce(sum(cumulative_debit-cumulative_credit),0) from public.fi_classification_lines where organization_id=org and version_id=version_id and bucket='cash')<0
 then raise exception 'approved projection baseline blocked' using errcode='22023';end if;
 normalized:=private.fi_validate_scenario_events(p->'events',(snap.month_start+interval '1 month')::date,horizon);
 if act='fi.scenario.create' then
  insert into public.fi_scenarios(organization_id,classification_version_id,created_by) values(org,version_id,actor) returning id into sid;
 end if;
 insert into public.fi_scenario_revisions(organization_id,scenario_id,revision,parent_revision_id,title,note,months,events,input_sha256,created_by)
 values(org,sid,revision_no,parent,title_value,note_value,horizon,normalized,encode(sha256(convert_to(normalized::text,'UTF8')),'hex'),actor) returning id into rid;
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
commit;
),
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
 normalized jsonb:='[]'::jsonb;stop_day date;
begin
 if horizon not between 1 and 36 or start_day is null or jsonb_typeof(events) is distinct from 'array' then raise exception 'invalid scenario horizon or events' using errcode='22023';end if;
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
  normalized:=normalized||jsonb_build_array(e||jsonb_build_object('id',eid,'business_date',to_char(d,'YYYY-MM-DD'),'sequence',seq,'description',trim(e->>'description')));
 end loop;
 return (select coalesce(jsonb_agg(value order by value->>'business_date',(value->>'sequence')::integer),'[]'::jsonb) from jsonb_array_elements(normalized));
end $$;
revoke all on function private.fi_event_money(jsonb,text,boolean),private.fi_event_choice(jsonb,text,text[]),private.fi_event_keys(jsonb,text[]),private.fi_validate_scenario_events(jsonb,date,integer) from public,anon,authenticated;

create function private.fi_scenario_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype; sc public.fi_scenarios%rowtype;
 base public.fi_classification_status%rowtype; snap public.ledger_close_snapshots%rowtype;
 prev public.fi_scenario_revisions%rowtype; sid uuid; rid uuid;parent uuid;version_id uuid;
 revision_no integer;horizon integer;title_value text;note_value text;normalized jsonb;answer jsonb;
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
  perform private.fi_event_keys(p,array['classification_version_id','title','note','months','events']);
  version_id:=(p->>'classification_version_id')::uuid;revision_no:=1;
 else
  perform private.fi_event_keys(p,array['scenario_id','expected_revision_id','title','note','months','events']);
  sid:=(p->>'scenario_id')::uuid;parent:=(p->>'expected_revision_id')::uuid;
  select * into strict sc from public.fi_scenarios where organization_id=org and id=sid;
  select * into strict prev from public.fi_scenario_revisions where organization_id=org and scenario_id=sid order by revision desc limit 1;
  if parent is distinct from prev.id then raise exception 'scenario revision conflict' using errcode='40001';end if;
  version_id:=sc.classification_version_id;revision_no:=prev.revision+1;
 end if;
 if revision_no>10000 or jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'note') is distinct from 'string'
 or length(trim(p->>'title')) not between 3 and 120 or length(trim(p->>'note')) not between 5 and 500
 or jsonb_typeof(p->'months') is distinct from 'number' or (p->>'months')!~'^[0-9]{1,2}$' then raise exception 'invalid scenario metadata' using errcode='22023';end if;
 horizon:=(p->>'months')::integer;title_value:=trim(p->>'title');note_value:=trim(p->>'note');
 select * into strict base from public.fi_classification_status where organization_id=org and id=version_id and status='approved';
 select * into strict snap from public.ledger_close_snapshots where organization_id=org and period_id=base.period_id;
 if snap.purchase_clearing_balance<>0 or snap.consignment_clearing_balance<>0
 or not exists(select 1 from public.fi_classification_lines where organization_id=org and version_id=version_id)
 or (select coalesce(sum(cumulative_debit-cumulative_credit),0) from public.fi_classification_lines where organization_id=org and version_id=version_id and bucket='cash')<0
 then raise exception 'approved projection baseline blocked' using errcode='22023';end if;
 normalized:=private.fi_validate_scenario_events(p->'events',(snap.month_start+interval '1 month')::date,horizon);
 if act='fi.scenario.create' then
  insert into public.fi_scenarios(organization_id,classification_version_id,created_by) values(org,version_id,actor) returning id into sid;
 end if;
 insert into public.fi_scenario_revisions(organization_id,scenario_id,revision,parent_revision_id,title,note,months,events,created_by)
 values(org,sid,revision_no,parent,title_value,note_value,horizon,normalized,actor) returning id into rid;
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
commit;

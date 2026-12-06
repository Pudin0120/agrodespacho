alter table public.ledger_vouchers drop constraint ledger_vouchers_source_kind_check;
alter table public.ledger_vouchers add constraint ledger_vouchers_source_kind_check check(source_kind in ('manual','treasury','receivable','producer','advance_application','transport','reversal','inventory_capital','inventory_sale','inventory_loss','commission_income','fiscal_obligation','legacy_opening'));
alter table public.treasury_events drop constraint treasury_events_kind_check;
alter table public.treasury_events add constraint treasury_events_kind_check check(kind in ('opening','transfer','customer_receipt','producer_advance','producer_payment','transport_cash','advance_refund','fiscal_remittance','legacy_receipt','legacy_payment'));
create table public.legacy_positions(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,batch_id uuid not null,row_no int not null,
 kind text not null check(kind in ('receivable','payable')),party_id uuid not null,account_id uuid not null,equity_account_id uuid not null,
 cutoff_date date not null,original_date date not null,due_date date not null,external_reference text not null,
 amount numeric(14,2) not null check(amount>0),currency_code char(3) not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,batch_id,row_no),
 foreign key(organization_id,batch_id,row_no) references public.opening_rows(organization_id,batch_id,row_no),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,account_id) references public.ledger_accounts(organization_id,id),
 foreign key(organization_id,equity_account_id) references public.ledger_accounts(organization_id,id),
 check(account_id<>equity_account_id),check(original_date<=cutoff_date and due_date>=original_date)
);
create index legacy_positions_party_idx on public.legacy_positions(organization_id,party_id);
create index legacy_positions_account_idx on public.legacy_positions(organization_id,account_id);
create index legacy_positions_equity_idx on public.legacy_positions(organization_id,equity_account_id);
create index legacy_positions_actor_idx on public.legacy_positions(created_by);
create index legacy_positions_due_idx on public.legacy_positions(organization_id,kind,due_date);
create table public.legacy_settlements(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,position_id uuid not null,
 treasury_event_id uuid not null,cash_ledger_account_id uuid not null,
 amount numeric(14,2) not null check(amount>0),business_date date not null,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,treasury_event_id),
 foreign key(organization_id,position_id) references public.legacy_positions(organization_id,id),
 foreign key(organization_id,treasury_event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,cash_ledger_account_id) references public.ledger_accounts(organization_id,id)
);
create index legacy_settlements_position_idx on public.legacy_settlements(organization_id,position_id);
create index legacy_settlements_cash_idx on public.legacy_settlements(organization_id,cash_ledger_account_id);
create index legacy_settlements_actor_idx on public.legacy_settlements(created_by);
alter table public.legacy_positions enable row level security;
alter table public.legacy_settlements enable row level security;
revoke all on public.legacy_positions,public.legacy_settlements from public,anon,authenticated;
grant select on public.legacy_positions,public.legacy_settlements to authenticated;
create policy legacy_positions_read on public.legacy_positions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy legacy_settlements_read on public.legacy_settlements for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger legacy_positions_audit after insert on public.legacy_positions for each row execute function private.audit_change();
create trigger legacy_settlements_audit after insert on public.legacy_settlements for each row execute function private.audit_change();

create function private.legacy_voucher(org uuid,source_type text,source_key uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.legacy_positions%rowtype;s public.legacy_settlements%rowtype;day_value date;period_key uuid;voucher_key uuid;cash_key uuid;amt numeric;actor uuid:=auth.uid();description_value text;
begin
 if source_type='legacy_opening' then
  select * into strict p from public.legacy_positions where organization_id=org and id=source_key;
  day_value:=p.cutoff_date;amt:=p.amount;cash_key:=p.equity_account_id;description_value:='Saldo histórico de apertura: '||p.external_reference;
 elsif source_type='treasury' then
  select * into strict s from public.legacy_settlements where organization_id=org and treasury_event_id=source_key;
  select * into strict p from public.legacy_positions where organization_id=org and id=s.position_id;
  day_value:=s.business_date;amt:=s.amount;cash_key:=s.cash_ledger_account_id;description_value:='Liquidación de saldo histórico: '||p.external_reference;
 else raise exception 'invalid legacy source' using errcode='22023';end if;
 if exists(select 1 from public.ledger_vouchers where organization_id=org and source_kind=source_type and source_id=source_key and status<>'rejected') then raise exception 'legacy voucher already exists' using errcode='23505';end if;
 select id into strict period_key from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day_value)::date and status='open';
 if (select count(*) from public.ledger_accounts where organization_id=org and id in (cash_key,p.account_id) and active and is_postable)<>2 then raise exception 'legacy ledger account unavailable' using errcode='22023';end if;
 insert into public.ledger_vouchers(organization_id,period_id,business_date,currency_code,description,source_kind,source_id,created_by)
 values(org,period_key,day_value,p.currency_code,description_value,source_type,source_key,actor) returning id into voucher_key;
 if (source_type='legacy_opening' and p.kind='receivable') or (source_type='treasury' and p.kind='payable') then
  perform private.ledger_add(org,voucher_key,p.account_id,amt,0,p.party_id);
  perform private.ledger_add(org,voucher_key,cash_key,0,amt);
 else
  perform private.ledger_add(org,voucher_key,cash_key,amt,0);
  perform private.ledger_add(org,voucher_key,p.account_id,0,amt,p.party_id);
 end if;
 return voucher_key;
end $$;
revoke all on function private.legacy_voucher(uuid,text,uuid) from public,anon,authenticated;

create function private.legacy_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.opening_batches%rowtype;r public.opening_rows%rowtype;
 pos public.legacy_positions%rowtype;acct public.cash_accounts%rowtype;today date;currency char(3);amt numeric;remaining numeric;cash_balance numeric;
 day_value date;event_key uuid;cash_ledger uuid;position_key uuid;equity_key uuid;control_key uuid;voucher_key uuid;note_value text;ref_value text;answer jsonb;source_type text;source_key uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('legacy.activate','legacy.settle','legacy.reissue') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>4096 then raise exception 'invalid legacy request' using errcode='22023';end if;
 if act='legacy.activate' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (clock_timestamp() at time zone timezone)::date,currency_code into strict today,currency from public.organizations where id=org for update;
 if not private.has_role(org,case when act='legacy.activate' then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<10 then raise exception 'legacy note required' using errcode='22023';end if;
 if act='legacy.activate' then
  if (p-array['id','revision','note'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid legacy request' using errcode='22023';end if;
  select * into strict b from public.opening_batches where organization_id=org and id=(p->>'id')::uuid for update;
  if b.status<>'reviewed' or b.kind not in ('receivable','payable') or b.revision<>(p->>'revision')::int then raise exception 'reviewed debt opening required' using errcode='22023';end if;
  if b.created_by=actor then raise exception 'independent opening reviewer required' using errcode='42501';end if;
  if b.cutoff_date>today or not exists(select 1 from public.company_setup_profiles where organization_id=org and migration_mode='legacy_import' and intended_start=b.cutoff_date+1) then raise exception 'opening cutoff changed' using errcode='22023';end if;
  equity_key:=private.ledger_rule(org,'opening_equity');
  for r in select * from public.opening_rows where organization_id=org and batch_id=b.id order by row_no loop
   if not exists(select 1 from public.parties where organization_id=org and id=r.party_id and active) then raise exception 'opening counterparty unavailable' using errcode='22023';end if;
   if b.kind='receivable' then control_key:=private.ledger_rule(org,'customer_ar');
   else
    if exists(select 1 from public.party_roles where organization_id=org and party_id=r.party_id and role in ('supplier','producer')) and exists(select 1 from public.party_roles where organization_id=org and party_id=r.party_id and role in ('carrier','driver')) then raise exception 'ambiguous legacy payable role' using errcode='22023';end if;
    if exists(select 1 from public.party_roles where organization_id=org and party_id=r.party_id and role in ('supplier','producer')) then control_key:=private.ledger_rule(org,'producer_ap');
    elsif exists(select 1 from public.party_roles where organization_id=org and party_id=r.party_id and role in ('carrier','driver')) then control_key:=private.ledger_rule(org,'transport_ap');
    else raise exception 'opening counterparty unavailable' using errcode='22023';end if;
   end if;
   insert into public.legacy_positions(organization_id,batch_id,row_no,kind,party_id,account_id,equity_account_id,cutoff_date,original_date,due_date,external_reference,amount,currency_code,created_by)
   values(org,b.id,r.row_no,b.kind,r.party_id,control_key,equity_key,b.cutoff_date,r.original_date,r.due_date,r.external_reference,r.amount,currency,actor) returning id into position_key;
   perform private.legacy_voucher(org,'legacy_opening',position_key);
  end loop;
  update public.opening_batches set status='applied',applied_by=actor,applied_at=clock_timestamp(),revision=revision+1 where id=b.id;
  insert into public.opening_events(organization_id,batch_id,kind,actor_id,note) values(org,b.id,'applied',actor,note_value);
  answer:=jsonb_build_object('id',b.id);
 elsif act='legacy.settle' then
  if (p-array['id','account_id','amount','business_date','reference','note'])<>'{}'::jsonb or coalesce(p->>'business_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid legacy request' using errcode='22023';end if;
  select * into strict pos from public.legacy_positions where organization_id=org and id=(p->>'id')::uuid for update;
  if not exists(select 1 from public.ledger_vouchers where organization_id=org and source_kind='legacy_opening' and source_id=pos.id and status='posted') then raise exception 'legacy opening not posted' using errcode='22023';end if;
  amt:=private.opening_number(p->>'amount',2);day_value:=(p->>'business_date')::date;
  if day_value<=pos.cutoff_date or day_value>today or exists(select 1 from public.legacy_settlements where organization_id=org and position_id=pos.id and business_date>day_value) then raise exception 'invalid legacy settlement date' using errcode='22023';end if;
  select pos.amount-coalesce(sum(amount),0) into remaining from public.legacy_settlements where organization_id=org and position_id=pos.id;
  if amt>remaining then raise exception 'legacy settlement exceeds balance' using errcode='22023';end if;
  select * into strict acct from public.cash_accounts where organization_id=org and id=(p->>'account_id')::uuid and active and currency_code=pos.currency_code;
  select account_id into strict cash_ledger from public.ledger_cash_maps where organization_id=org and cash_account_id=acct.id;
  if pos.kind='payable' then
   select balance into strict cash_balance from public.cash_account_balances where organization_id=org and account_id=acct.id;
   if amt>cash_balance then raise exception 'insufficient cash account balance' using errcode='22023';end if;
  end if;
  ref_value:=upper(private.catalog_text(p->>'reference',150,true));
  insert into public.treasury_events(organization_id,kind,currency_code,amount,business_date,external_reference,notes,created_by)
  values(org,case when pos.kind='receivable' then 'legacy_receipt' else 'legacy_payment' end,pos.currency_code,amt,day_value,ref_value,note_value,actor) returning id into event_key;
  insert into public.cash_movements(organization_id,event_id,account_id,direction,amount) values(org,event_key,acct.id,case when pos.kind='receivable' then 'in' else 'out' end,amt);
  insert into public.legacy_settlements(organization_id,position_id,treasury_event_id,cash_ledger_account_id,amount,business_date,created_by)
  values(org,pos.id,event_key,cash_ledger,amt,day_value,actor);
  voucher_key:=private.legacy_voucher(org,'treasury',event_key);
  answer:=jsonb_build_object('id',event_key,'voucher_id',voucher_key);
 else
  if (p-array['source_kind','source_id','note'])<>'{}'::jsonb then raise exception 'invalid legacy request' using errcode='22023';end if;
  source_type:=p->>'source_kind';source_key:=(p->>'source_id')::uuid;
  if source_type is null or source_type not in ('legacy_opening','treasury') or not exists(select 1 from public.ledger_vouchers where organization_id=org and source_kind=source_type and source_id=source_key and status='rejected') then raise exception 'rejected legacy voucher required' using errcode='22023';end if;
  voucher_key:=private.legacy_voucher(org,source_type,source_key);
  answer:=jsonb_build_object('id',voucher_key);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.legacy_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.legacy_command(uuid,uuid,text,jsonb) to authenticated;
create function public.legacy_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.legacy_command(org,req,act,p)$$;
revoke all on function public.legacy_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.legacy_command(uuid,uuid,text,jsonb) to authenticated;
create view public.legacy_position_balances with(security_invoker=true) as
select p.*,coalesce(s.paid,0) paid,p.amount-coalesce(s.paid,0) amount_due,
 coalesce(v.status,'missing') accounting_status,v.id voucher_id
from public.legacy_positions p
left join lateral (select sum(amount) paid from public.legacy_settlements where organization_id=p.organization_id and position_id=p.id) s on true
left join lateral (select id,status from public.ledger_vouchers where organization_id=p.organization_id and source_kind='legacy_opening' and source_id=p.id order by (status<>'rejected') desc,created_at desc,id desc limit 1) v on true;
create view public.legacy_settlement_status with(security_invoker=true) as
select s.*,e.external_reference,coalesce(v.status,'missing') accounting_status,v.id voucher_id
from public.legacy_settlements s join public.treasury_events e on e.organization_id=s.organization_id and e.id=s.treasury_event_id
left join lateral (select id,status from public.ledger_vouchers where organization_id=s.organization_id and source_kind='treasury' and source_id=s.treasury_event_id order by (status<>'rejected') desc,created_at desc,id desc limit 1) v on true;
revoke all on public.legacy_position_balances,public.legacy_settlement_status from public,anon,authenticated;
grant select on public.legacy_position_balances,public.legacy_settlement_status to authenticated;
create function private.guard_legacy_period_close() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status='closed' and old.status<>'closed' and exists(select 1 from public.legacy_positions p where p.organization_id=new.organization_id and p.cutoff_date<new.month_start+interval '1 month' and not exists(select 1 from public.ledger_vouchers v where v.organization_id=p.organization_id and v.source_kind='legacy_opening' and v.source_id=p.id and v.status='posted')) then raise exception 'unposted legacy opening balances exist';end if;
 return new;
end $$;
revoke all on function private.guard_legacy_period_close() from public,anon,authenticated;
create trigger guard_legacy_period_close before update on public.ledger_periods for each row execute function private.guard_legacy_period_close();

create table public.opening_batches(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 kind text not null check(kind in ('cash','inventory','receivable','payable')),cutoff_date date not null,
 source_name text not null check(length(source_name) between 3 and 180),
 declared_amount numeric(16,2) not null check(declared_amount>0),calculated_amount numeric(16,2) not null check(calculated_amount>0),
 declared_kg numeric(16,3),calculated_kg numeric(16,3),
 row_count int not null check(row_count between 1 and 100),
 status text not null default 'draft' check(status in ('draft','reviewed','rejected','cancelled','applied')),
 revision int not null default 1 check(revision>0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 applied_by uuid references auth.users(id),applied_at timestamptz,
 unique(organization_id,id),
 check((kind='inventory')=(declared_kg is not null and calculated_kg is not null)),
 check(declared_kg is null or declared_kg>0),check(calculated_kg is null or calculated_kg>0),
 check(status not in ('reviewed','applied') or (declared_amount=calculated_amount and declared_kg is not distinct from calculated_kg)),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((reviewed_by is null)=(reviewed_at is null)),
 check((status='applied')=(applied_by is not null and applied_at is not null))
);
create unique index opening_batches_one_active_kind on public.opening_batches(organization_id,kind) where status in ('draft','reviewed','applied');
create index opening_batches_creator_idx on public.opening_batches(created_by);
create index opening_batches_reviewer_idx on public.opening_batches(reviewed_by);
create index opening_batches_applier_idx on public.opening_batches(applied_by);
create table public.opening_rows(
 organization_id uuid not null,batch_id uuid not null,row_no int not null check(row_no between 1 and 100),
 external_reference text not null check(length(external_reference) between 3 and 150),
 account_id uuid,party_id uuid,branch_id uuid,product_id uuid,presentation_id uuid,
 quantity numeric(12,3),weight_kg numeric(12,3),original_date date,due_date date,
 amount numeric(14,2) not null check(amount>0),note text,
 treasury_event_id uuid,ledger_voucher_id uuid,
 primary key(organization_id,batch_id,row_no),unique(organization_id,batch_id,external_reference),
 foreign key(organization_id,batch_id) references public.opening_batches(organization_id,id),
 foreign key(organization_id,account_id) references public.cash_accounts(organization_id,id),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,product_id,presentation_id) references public.presentations(organization_id,product_id,id),
 foreign key(organization_id,treasury_event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,ledger_voucher_id) references public.ledger_vouchers(organization_id,id),
 check((treasury_event_id is null)=(ledger_voucher_id is null)),
 check(quantity is null or quantity>0),check(weight_kg is null or weight_kg>0)
);
create index opening_rows_account_idx on public.opening_rows(organization_id,account_id);
create index opening_rows_party_idx on public.opening_rows(organization_id,party_id);
create index opening_rows_branch_idx on public.opening_rows(organization_id,branch_id);
create index opening_rows_product_idx on public.opening_rows(organization_id,product_id,presentation_id);
create index opening_rows_event_idx on public.opening_rows(organization_id,treasury_event_id);
create index opening_rows_voucher_idx on public.opening_rows(organization_id,ledger_voucher_id);
create unique index opening_rows_cash_once on public.opening_rows(organization_id,batch_id,account_id) where account_id is not null;
create table public.opening_events(
 id bigint generated always as identity primary key,organization_id uuid not null,batch_id uuid not null,
 kind text not null check(kind in ('staged','reviewed','rejected','cancelled','applied')),actor_id uuid not null references auth.users(id),
 note text,occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,batch_id) references public.opening_batches(organization_id,id)
);
create index opening_events_batch_idx on public.opening_events(organization_id,batch_id,id);
create index opening_events_actor_idx on public.opening_events(actor_id);
alter table public.opening_batches enable row level security;
alter table public.opening_rows enable row level security;
alter table public.opening_events enable row level security;
revoke all on public.opening_batches,public.opening_rows,public.opening_events from public,anon,authenticated;
grant select on public.opening_batches,public.opening_rows,public.opening_events to authenticated;
create policy opening_batches_read on public.opening_batches for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy opening_rows_read on public.opening_rows for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy opening_events_read on public.opening_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger opening_batches_audit after insert or update on public.opening_batches for each row execute function private.audit_change();
create function private.opening_number(v text,precision_value int) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if v is null or (precision_value=2 and v!~'^[0-9]{1,12}(\.[0-9]{1,2})?$') or (precision_value=3 and v!~'^[0-9]{1,9}(\.[0-9]{1,3})?$') or v::numeric<=0 then raise exception 'invalid opening amount' using errcode='22023';end if;return v::numeric;
end $$;
revoke all on function private.opening_number(text,int) from public,anon,authenticated;
create function private.opening_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;b public.opening_batches%rowtype;
 r public.opening_rows%rowtype;row_value jsonb;idx int:=0;today date;currency char(3);cutoff date;start_date date;kind_value text;
 amount_value numeric;total numeric:=0;kg_total numeric:=0;declared numeric;declared_weight numeric;qty numeric;kg numeric;aid uuid;party uuid;branch uuid;product uuid;presentation uuid;
 original_day date;due_day date;reference_value text;note_value text;ev text;digest jsonb;answer jsonb;treasury_result jsonb;voucher_result jsonb;event_key uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('opening.stage','opening.review','opening.cancel','opening.apply_cash') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>120000 then raise exception 'invalid opening request' using errcode='22023';end if;
 if act<>'opening.stage' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (clock_timestamp() at time zone timezone)::date,currency_code into strict today,currency from public.organizations where id=org for update;
 if not private.has_role(org,case when act='opening.stage' then array['owner','admin','accountant'] else array['owner','admin'] end) then raise exception 'not authorized' using errcode='42501';end if;
 digest:=jsonb_build_object('digest',encode(sha256(convert_to(p::text,'UTF8')),'hex'));
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>digest then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='opening.stage' then
  if (p-array['kind','cutoff_date','source_name','declared_amount','declared_kg','rows'])<>'{}'::jsonb or jsonb_typeof(p->'rows') is distinct from 'array' or coalesce(p->>'cutoff_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid opening request' using errcode='22023';end if;
  kind_value:=p->>'kind';cutoff:=(p->>'cutoff_date')::date;
  select intended_start into start_date from public.company_setup_profiles where organization_id=org and migration_mode='legacy_import';
  if start_date is null or cutoff<>start_date-1 or cutoff>today or cutoff<date '2000-01-01' then raise exception 'opening cutoff must precede migration start' using errcode='22023';end if;
  if coalesce(kind_value,'') not in ('cash','inventory','receivable','payable') or jsonb_array_length(p->'rows') not between 1 and 100 then raise exception 'invalid opening request' using errcode='22023';end if;
  if exists(select 1 from public.opening_batches where organization_id=org and kind=kind_value and status in ('draft','reviewed','applied')) then raise exception 'opening batch already active' using errcode='23505';end if;
  declared:=private.opening_number(p->>'declared_amount',2);
  if kind_value='inventory' then declared_weight:=private.opening_number(p->>'declared_kg',3);
  elsif nullif(p->>'declared_kg','') is not null then raise exception 'invalid opening request' using errcode='22023';end if;
  for row_value in select value from jsonb_array_elements(p->'rows') loop
   if jsonb_typeof(row_value) is distinct from 'object' then raise exception 'invalid opening row' using errcode='22023';end if;
   total:=total+private.opening_number(row_value->>'amount',2);
   if kind_value='inventory' then kg_total:=kg_total+private.opening_number(row_value->>'weight_kg',3);end if;
  end loop;
  insert into public.opening_batches(organization_id,kind,cutoff_date,source_name,declared_amount,calculated_amount,declared_kg,calculated_kg,row_count,created_by)
  values(org,kind_value,cutoff,private.catalog_text(p->>'source_name',180,true),declared,total,declared_weight,case when kind_value='inventory' then kg_total end,jsonb_array_length(p->'rows'),actor) returning * into b;
  for row_value in select value from jsonb_array_elements(p->'rows') loop
   idx:=idx+1;aid:=null;party:=null;branch:=null;product:=null;presentation:=null;qty:=null;kg:=null;original_day:=null;due_day:=null;
   amount_value:=private.opening_number(row_value->>'amount',2);
   reference_value:=upper(private.catalog_text(row_value->>'reference',150,true));note_value:=private.catalog_text(row_value->>'note',500,false);
   if kind_value='cash' then
    if (row_value-array['reference','amount','note','account_id'])<>'{}'::jsonb then raise exception 'invalid opening row' using errcode='22023';end if;
    aid:=(row_value->>'account_id')::uuid;
    if not exists(select 1 from public.cash_accounts a where a.organization_id=org and a.id=aid and a.active and a.currency_code=currency) or exists(select 1 from public.cash_movements m where m.organization_id=org and m.account_id=aid) then raise exception 'opening account unavailable or used' using errcode='22023';end if;
   elsif kind_value='inventory' then
    if (row_value-array['reference','amount','note','branch_id','presentation_id','quantity','weight_kg'])<>'{}'::jsonb then raise exception 'invalid opening row' using errcode='22023';end if;
    branch:=(row_value->>'branch_id')::uuid;presentation:=(row_value->>'presentation_id')::uuid;
    select s.product_id into strict product from public.presentations s join public.products v on v.organization_id=s.organization_id and v.id=s.product_id where s.organization_id=org and s.id=presentation and s.active and v.active;
    if not exists(select 1 from public.branches where organization_id=org and id=branch and active) then raise exception 'opening branch unavailable' using errcode='22023';end if;
    qty:=private.opening_number(row_value->>'quantity',3);kg:=private.opening_number(row_value->>'weight_kg',3);
   else
    if (row_value-array['reference','amount','note','party_id','original_date','due_date'])<>'{}'::jsonb or coalesce(row_value->>'original_date','')!~'^\d{4}-\d{2}-\d{2}$' or coalesce(row_value->>'due_date','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid opening row' using errcode='22023';end if;
    party:=(row_value->>'party_id')::uuid;original_day:=(row_value->>'original_date')::date;due_day:=(row_value->>'due_date')::date;
    if original_day>cutoff or due_day<original_day then raise exception 'invalid opening document dates' using errcode='22023';end if;
    if not exists(select 1 from public.parties a join public.party_roles r0 on r0.organization_id=a.organization_id and r0.party_id=a.id where a.organization_id=org and a.id=party and a.active and r0.role=any(case when kind_value='receivable' then array['customer'] else array['supplier','producer','carrier','driver'] end)) then raise exception 'opening counterparty unavailable' using errcode='22023';end if;
   end if;
   insert into public.opening_rows(organization_id,batch_id,row_no,external_reference,account_id,party_id,branch_id,product_id,presentation_id,quantity,weight_kg,original_date,due_date,amount,note)
   values(org,b.id,idx,reference_value,aid,party,branch,product,presentation,qty,kg,original_day,due_day,amount_value,note_value);
  end loop;
  ev:='staged';note_value:=null;
 else
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid opening request' using errcode='22023';end if;
  select * into strict b from public.opening_batches where organization_id=org and id=(p->>'id')::uuid for update;
  if b.revision<>(p->>'revision')::int then raise exception 'opening revision changed' using errcode='22023';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<10 then raise exception 'opening note required' using errcode='22023';end if;
  if act='opening.review' then
   if (p-array['id','revision','note','decision'])<>'{}'::jsonb or b.status<>'draft' or coalesce(p->>'decision','') not in ('approve','reject') then raise exception 'invalid opening review' using errcode='22023';end if;
   if actor=b.created_by then raise exception 'independent opening reviewer required' using errcode='42501';end if;
   if p->>'decision'='approve' and (b.declared_amount<>b.calculated_amount or b.declared_kg is distinct from b.calculated_kg) then raise exception 'opening totals do not reconcile' using errcode='22023';end if;
   ev:=case when p->>'decision'='approve' then 'reviewed' else 'rejected' end;
   update public.opening_batches set status=ev,reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value,revision=revision+1 where id=b.id returning * into b;
  elsif act='opening.cancel' then
   if (p-array['id','revision','note'])<>'{}'::jsonb or b.status not in ('draft','reviewed') then raise exception 'invalid opening cancellation' using errcode='22023';end if;
   update public.opening_batches set status='cancelled',revision=revision+1 where id=b.id returning * into b;ev:='cancelled';
  else
   if (p-array['id','revision','note'])<>'{}'::jsonb or b.kind<>'cash' or b.status<>'reviewed' then raise exception 'reviewed cash opening required' using errcode='22023';end if;
   if actor=b.created_by then raise exception 'independent opening reviewer required' using errcode='42501';end if;
   if not exists(select 1 from public.company_setup_profiles where organization_id=org and migration_mode='legacy_import' and intended_start=b.cutoff_date+1) then raise exception 'opening cutoff changed' using errcode='22023';end if;
   if b.cutoff_date>today then raise exception 'invalid opening cutoff' using errcode='22023';end if;
   for r in select * from public.opening_rows where organization_id=org and batch_id=b.id order by row_no loop
    treasury_result:=private.treasury_command(org,gen_random_uuid(),'cash.opening',jsonb_build_object('account_id',r.account_id,'amount',r.amount::text,'business_date',b.cutoff_date,'external_reference','OPEN-'||b.id::text||'-'||r.row_no,'notes','Migración de apertura revisada: '||b.id::text));
    event_key:=(treasury_result->>'id')::uuid;
    voucher_result:=private.ledger_command(org,gen_random_uuid(),'ledger.source',jsonb_build_object('source_kind','treasury','source_id',event_key,'business_date',b.cutoff_date));
    update public.opening_rows set treasury_event_id=event_key,ledger_voucher_id=(voucher_result->>'id')::uuid where organization_id=org and batch_id=b.id and row_no=r.row_no;
   end loop;
   update public.opening_batches set status='applied',applied_by=actor,applied_at=clock_timestamp(),revision=revision+1 where id=b.id returning * into b;ev:='applied';
  end if;
 end if;
 insert into public.opening_events(organization_id,batch_id,kind,actor_id,note) values(org,b.id,ev,actor,note_value);
 answer:=jsonb_build_object('id',b.id,'status',b.status,'revision',b.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,digest,answer);return answer;
end $$;
revoke all on function private.opening_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.opening_command(uuid,uuid,text,jsonb) to authenticated;
create function public.opening_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.opening_command(org,req,act,p)$$;
revoke all on function public.opening_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.opening_command(uuid,uuid,text,jsonb) to authenticated;
create view public.opening_batch_status with(security_invoker=true) as
select b.*,b.declared_amount-b.calculated_amount amount_difference,b.declared_kg-b.calculated_kg kg_difference,
 (select count(*) from public.opening_rows r join public.ledger_vouchers v on v.organization_id=r.organization_id and v.id=r.ledger_voucher_id where r.organization_id=b.organization_id and r.batch_id=b.id and v.status='posted') posted_count
from public.opening_batches b;
revoke all on public.opening_batch_status from public,anon,authenticated;
grant select on public.opening_batch_status to authenticated;

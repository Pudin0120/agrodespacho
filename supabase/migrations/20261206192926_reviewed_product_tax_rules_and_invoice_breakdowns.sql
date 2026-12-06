create table public.product_fiscal_rules(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,product_id uuid not null,
 valid_from date not null,valid_to date not null,treatment text not null check(treatment in ('taxed','exempt','excluded')),
 vat_rate numeric(5,2) not null,legal_reference text not null check(length(legal_reference) between 5 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,product_id) references public.products(organization_id,id),
 check(valid_to>=valid_from),check((treatment='taxed' and vat_rate>0 and vat_rate<=100) or (treatment in ('exempt','excluded') and vat_rate=0)),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(reviewed_by is null or reviewed_by<>created_by)
);
create index product_fiscal_rules_lookup on public.product_fiscal_rules(organization_id,product_id,valid_from,valid_to) where status='approved';
create index product_fiscal_rules_actor on public.product_fiscal_rules(created_by);
create index product_fiscal_rules_review_actor on public.product_fiscal_rules(reviewed_by);
alter table public.product_fiscal_rules enable row level security;
revoke all on public.product_fiscal_rules from public,anon,authenticated;
grant select on public.product_fiscal_rules to authenticated;
create policy product_fiscal_rules_read on public.product_fiscal_rules for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger product_fiscal_rules_audit after insert or update on public.product_fiscal_rules for each row execute function private.audit_change();

create table public.document_fiscal_calculations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,
 status text not null default 'draft' check(status in ('draft','approved','rejected','cancelled')),
 payload jsonb not null check(jsonb_typeof(payload)='object'),payload_sha256 text not null check(payload_sha256~'^[0-9a-f]{64}$'),
 commercial_total numeric not null check(commercial_total>0),net_amount numeric not null check(net_amount>=0),vat_amount numeric not null check(vat_amount>=0),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,document_id) references public.business_documents(organization_id,id),
 check(commercial_total=net_amount+vat_amount),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(status not in ('approved','rejected') or reviewed_by<>created_by)
);
create unique index document_fiscal_calculation_active on public.document_fiscal_calculations(organization_id,document_id) where status in ('draft','approved');
create index document_fiscal_calculation_actor on public.document_fiscal_calculations(created_by);
create index document_fiscal_calculation_reviewer on public.document_fiscal_calculations(reviewed_by);
alter table public.document_fiscal_calculations enable row level security;
revoke all on public.document_fiscal_calculations from public,anon,authenticated;
grant select on public.document_fiscal_calculations to authenticated;
create policy document_fiscal_calculations_read on public.document_fiscal_calculations for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger document_fiscal_calculations_audit after insert or update on public.document_fiscal_calculations for each row execute function private.audit_change();

create function private.document_fiscal_breakdown(org uuid,doc_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d public.business_documents%rowtype;l public.document_lines%rowtype;r public.product_fiscal_rules%rowtype;
 line_tax numeric;line_net numeric;gross numeric:=0;net numeric:=0;vat numeric:=0;items jsonb:='[]';n int:=0;
begin
 select * into strict d from public.business_documents where organization_id=org and id=doc_id and status='prepared' and document_kind='sale_invoice';
 for l in select * from public.document_lines where organization_id=org and document_id=d.id order by line_no loop
  n:=n+1;
  if n>1000 or l.product_id is null or l.base_amount<=0 or round(l.quantity*l.unit_price,2)<>l.base_amount or round(l.base_amount,2)<>l.base_amount then raise exception 'invalid fiscal calculation line' using errcode='22023';end if;
  select * into r from public.product_fiscal_rules where organization_id=org and product_id=l.product_id and status='approved' and d.document_date between valid_from and valid_to;
  if not found then raise exception 'approved product fiscal rule missing' using errcode='22023';end if;
  line_tax:=case when r.treatment='taxed' then round(l.base_amount*r.vat_rate/(100+r.vat_rate),2) else 0 end;
  line_net:=l.base_amount-line_tax;
  gross:=gross+l.base_amount;net:=net+line_net;vat:=vat+line_tax;
  items:=items||jsonb_build_array(jsonb_build_object('line_id',l.id,'line_no',l.line_no,'product_id',l.product_id,'description',l.description,'quantity',l.quantity::text,'unit',l.unit,'commercial_unit_price',l.unit_price::text,'commercial_total',l.base_amount::text,'net_amount',line_net::text,'vat_amount',line_tax::text,'treatment',r.treatment,'vat_rate',r.vat_rate::text,'rule_id',r.id,'legal_reference',r.legal_reference));
 end loop;
 if n=0 or gross<>d.base_amount or net+vat<>gross then raise exception 'fiscal calculation does not reconcile commercial total' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_tax_inclusive_preview','external_transmission_allowed',false,'document_id',d.id,'internal_reference',d.internal_reference,'document_date',d.document_date,'currency','COP','commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'source_sha256',encode(sha256(convert_to((to_jsonb(d)-'created_by'-'reviewed_by')::text,'UTF8')),'hex'),'items',items);
end $$;
revoke all on function private.document_fiscal_breakdown(uuid,uuid) from public,anon,authenticated;

create function private.product_fiscal_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;r public.product_fiscal_rules%rowtype;c public.document_fiscal_calculations%rowtype;pid uuid;rid uuid;start_day date;end_day date;treatment_value text;rate_value numeric;note_value text;payload_value jsonb;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('product_tax.create','product_tax.review','fiscal_calc.create','fiscal_calc.review','fiscal_calc.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid fiscal calculation command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='product_tax.create' then
  if (p-array['product_id','valid_from','valid_to','treatment','vat_rate','legal_reference'])<>'{}'::jsonb or coalesce(p->>'vat_rate','')!~'^[0-9]{1,3}(\.[0-9]{1,2})?$' or coalesce(p->>'valid_from','')!~'^\d{4}-\d{2}-\d{2}$' or coalesce(p->>'valid_to','')!~'^\d{4}-\d{2}-\d{2}$' then raise exception 'invalid product fiscal rule' using errcode='22023';end if;
  pid:=(p->>'product_id')::uuid;start_day:=(p->>'valid_from')::date;end_day:=(p->>'valid_to')::date;treatment_value:=p->>'treatment';rate_value:=(p->>'vat_rate')::numeric;
  note_value:=private.catalog_text(p->>'legal_reference',300,true);
  if not exists(select 1 from public.products where organization_id=org and id=pid and active) or start_day<date '2000-01-01' or end_day<start_day or end_day>start_day+3660 or coalesce(treatment_value,'') not in ('taxed','exempt','excluded') or length(note_value)<5 or (treatment_value='taxed' and (rate_value<=0 or rate_value>100)) or (treatment_value<>'taxed' and rate_value<>0) then raise exception 'invalid product fiscal rule' using errcode='22023';end if;
  insert into public.product_fiscal_rules(organization_id,product_id,valid_from,valid_to,treatment,vat_rate,legal_reference,created_by) values(org,pid,start_day,end_day,treatment_value,rate_value,note_value,actor) returning id into rid;
 elsif act='product_tax.review' then
  if (p-array['id','decision','note'])<>'{}'::jsonb or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid fiscal rule review' using errcode='22023';end if;
  select * into strict r from public.product_fiscal_rules where organization_id=org and id=(p->>'id')::uuid and status='draft';
  if r.created_by=actor then raise exception 'independent fiscal review required' using errcode='42501';end if;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'fiscal review note required' using errcode='22023';end if;
  if p->>'decision'='approved' and exists(select 1 from public.product_fiscal_rules where organization_id=org and product_id=r.product_id and status='approved' and daterange(valid_from,valid_to,'[]')&&daterange(r.valid_from,r.valid_to,'[]')) then raise exception 'overlapping approved fiscal rules' using errcode='22023';end if;
  rid:=r.id;update public.product_fiscal_rules set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
 elsif act='fiscal_calc.create' then
  if (p-array['document_id','tax_included'])<>'{}'::jsonb or p->'tax_included' is distinct from 'true'::jsonb then raise exception 'commercial tax-inclusive confirmation required' using errcode='22023';end if;
  pid:=(p->>'document_id')::uuid;
  if exists(select 1 from public.document_fiscal_calculations where organization_id=org and document_id=pid and status in ('draft','approved')) then raise exception 'active fiscal calculation exists' using errcode='22023';end if;
  payload_value:=private.document_fiscal_breakdown(org,pid);
  insert into public.document_fiscal_calculations(organization_id,document_id,payload,payload_sha256,commercial_total,net_amount,vat_amount,created_by)
  values(org,pid,payload_value,encode(sha256(convert_to(payload_value::text,'UTF8')),'hex'),(payload_value->>'commercial_total')::numeric,(payload_value->>'net_amount')::numeric,(payload_value->>'vat_amount')::numeric,actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid fiscal calculation review' using errcode='22023';end if;
  select * into strict c from public.document_fiscal_calculations where organization_id=org and id=(p->>'id')::uuid;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'fiscal review note required' using errcode='22023';end if;
  rid:=c.id;
  if act='fiscal_calc.cancel' then
   if p ? 'decision' or c.status<>'draft' then raise exception 'only draft calculation can be cancelled' using errcode='22023';end if;
   update public.document_fiscal_calculations set status='cancelled',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   if c.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid fiscal calculation review' using errcode='22023';end if;
   if c.created_by=actor then raise exception 'independent fiscal review required' using errcode='42501';end if;
   if p->>'decision'='approved' and private.document_fiscal_breakdown(org,c.document_id) is distinct from c.payload then raise exception 'fiscal calculation source changed' using errcode='22023';end if;
   update public.document_fiscal_calculations set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.product_fiscal_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.product_fiscal_command(uuid,uuid,text,jsonb) to authenticated;
create function public.product_fiscal_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.product_fiscal_command(org,req,act,p)$$;
revoke all on function public.product_fiscal_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.product_fiscal_command(uuid,uuid,text,jsonb) to authenticated;
create view public.document_fiscal_readiness with(security_invoker=true) as
select d.organization_id,d.id document_id,d.internal_reference,d.document_date,d.document_kind,d.base_amount,d.party_id,c.id calculation_id,c.status calculation_status,c.net_amount,c.vat_amount,
case when d.document_kind<>'sale_invoice' then 'unsupported_kind' when c.status='approved' then 'tax_reviewed' when c.status='draft' then 'review_pending'
when exists(select 1 from public.document_lines l where l.organization_id=d.organization_id and l.document_id=d.id and (l.product_id is null or not exists(select 1 from public.product_fiscal_rules r where r.organization_id=l.organization_id and r.product_id=l.product_id and r.status='approved' and d.document_date between r.valid_from and r.valid_to))) then 'missing_product_rule' else 'calculation_pending' end readiness
from public.business_documents d left join public.document_fiscal_calculations c on c.organization_id=d.organization_id and c.document_id=d.id and c.status in ('draft','approved') where d.status='prepared' and d.document_kind<>'supplier_invoice';
revoke all on public.document_fiscal_readiness from public,anon,authenticated;
grant select on public.document_fiscal_readiness to authenticated;

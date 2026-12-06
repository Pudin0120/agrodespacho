create table public.factus_invoice_preparations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,calculation_id uuid not null,document_id uuid not null,provider_id uuid not null,provider_revision int not null,
 inputs jsonb not null check(jsonb_typeof(inputs)='object'),packet jsonb not null check(jsonb_typeof(packet)='object' and packet->'external_transmission_allowed'='false'::jsonb),
 packet_sha256 text not null check(packet_sha256~'^[0-9a-f]{64}$'),
 status text not null default 'draft' check(status in ('draft','approved','rejected','cancelled')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),foreign key(organization_id,calculation_id) references public.document_fiscal_calculations(organization_id,id),foreign key(organization_id,document_id) references public.business_documents(organization_id,id),foreign key(organization_id,provider_id) references public.fiscal_provider_profiles(organization_id,id),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),check(status not in ('approved','rejected') or reviewed_by<>created_by)
);
create unique index factus_preparation_active on public.factus_invoice_preparations(organization_id,document_id) where status in ('draft','approved');
create index factus_preparation_provider on public.factus_invoice_preparations(organization_id,provider_id);
create index factus_preparation_calculation on public.factus_invoice_preparations(organization_id,calculation_id);
create index factus_preparation_actor on public.factus_invoice_preparations(created_by);
create index factus_preparation_reviewer on public.factus_invoice_preparations(reviewed_by);
alter table public.factus_invoice_preparations enable row level security;
revoke all on public.factus_invoice_preparations from public,anon,authenticated;
grant select on public.factus_invoice_preparations to authenticated;
create policy factus_preparation_read on public.factus_invoice_preparations for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger factus_preparation_audit after insert or update on public.factus_invoice_preparations for each row execute function private.audit_change();

create function private.factus_commercial_packet(org uuid,calc_id uuid,provider_key uuid,expected_revision int,p jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare c public.document_fiscal_calculations%rowtype;d public.business_documents%rowtype;v public.fiscal_provider_profiles%rowtype;party public.parties%rowtype;ar public.customer_receivables%rowtype;product public.products%rowtype;
 item jsonb;items jsonb:='[]';buyer jsonb;payment jsonb;unit_code text;doc_code text;org_code text;id_number text;qty numeric;net numeric;price numeric;rate numeric;vat numeric;due date;form_value text;method_value text;municipality text;tribute text;responsibilities jsonb;total numeric:=0;
begin
 select * into strict c from public.document_fiscal_calculations where organization_id=org and id=calc_id and status='approved';
 select * into strict d from public.business_documents where organization_id=org and id=c.document_id and document_kind='sale_invoice' and source_kind='receivable' and status='prepared';
 select * into strict v from public.fiscal_provider_profiles where organization_id=org and id=provider_key and revision=expected_revision and status='reviewed' and environment='sandbox' and adapter_key='factus-sandbox-v2' and 'sale_invoice'=any(capabilities);
 if private.document_fiscal_breakdown(org,d.id) is distinct from c.payload then raise exception 'fiscal calculation source changed' using errcode='22023';end if;
 select * into strict party from public.parties where organization_id=org and id=d.party_id and active;
 select * into strict ar from public.customer_receivables where organization_id=org and id=d.source_id and status='approved';
 if party.display_name is distinct from d.party_snapshot->>'name' or party.document_type is distinct from d.party_snapshot->>'document_type' or party.document_number is distinct from d.party_snapshot->>'document_number' or party.municipality is distinct from d.party_snapshot->>'municipality' or ar.customer_id<>party.id or ar.gross_amount<>c.commercial_total then raise exception 'commercial fiscal identity changed' using errcode='22023';end if;
 if (p-array['municipality_code','tribute_code','responsibilities','payment_form','payment_method_code','unit_mapping','no_other_taxes_confirmed'])<>'{}'::jsonb or p->'no_other_taxes_confirmed' is distinct from 'true'::jsonb then raise exception 'explicit fiscal mapping required' using errcode='22023';end if;
 -- Only documented domestic CC, CE and NIT; identification is taken from the frozen commercial document.
 doc_code:=case upper(party.document_type) when 'CC' then '13' when 'CE' then '22' when 'NIT' then '31' end;
 org_code:=case party.person_type when 'natural' then '2' when 'legal' then '1' end;
 id_number:=party.document_number;municipality:=p->>'municipality_code';tribute:=p->>'tribute_code';responsibilities:=p->'responsibilities';
 if doc_code is null or coalesce(id_number,'')!~'^[0-9]{3,15}$' or (org_code='1' and doc_code<>'31') or coalesce(municipality,'')!~'^[0-9]{5}$' or coalesce(tribute,'') not in ('01','ZZ') or jsonb_typeof(responsibilities) is distinct from 'array' or jsonb_array_length(responsibilities) not between 1 and 5 then raise exception 'invalid fiscal customer mapping' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements_text(responsibilities) x where x is null or x not in ('O-13','O-15','O-23','O-47','R-99-PN')) or (select count(distinct x) from jsonb_array_elements_text(responsibilities)x)<>jsonb_array_length(responsibilities) or responsibilities?'R-99-PN' and jsonb_array_length(responsibilities)>1 then raise exception 'invalid fiscal responsibility codes' using errcode='22023';end if;
 buyer:=jsonb_build_object('identification_document_code',doc_code,'identification',id_number,'legal_organization_code',org_code,'tribute_code',tribute,'responsibilities',responsibilities,'country_code','CO','municipality_code',municipality,case when org_code='1' then 'company' else 'names' end,party.display_name);
 form_value:=p->>'payment_form';method_value:=p->>'payment_method_code';
 if coalesce(form_value,'') not in ('1','2') or coalesce(method_value,'') not in ('10','42','ZZZ') or (form_value='1' and ar.due_date<>d.document_date) or (form_value='2' and ar.due_date<d.document_date) then raise exception 'invalid fiscal payment mapping' using errcode='22023';end if;
 payment:=jsonb_build_object('payment_form',form_value,'payment_method_code',method_value,'amount',c.commercial_total::text)||case when form_value='2' then jsonb_build_object('due_date',ar.due_date) else '{}'::jsonb end;
 if jsonb_typeof(p->'unit_mapping') is distinct from 'object' or (p->'unit_mapping'-array['bag','crate','unit','kg','tonne'])<>'{}'::jsonb then raise exception 'invalid fiscal unit mapping' using errcode='22023';end if;
 for item in select value from jsonb_array_elements(c.payload->'items') loop
  select * into strict product from public.products where organization_id=org and id=(item->>'product_id')::uuid;
  unit_code:=p->'unit_mapping'->>(item->>'unit');
  if unit_code is null or not ((item->>'unit'='kg' and unit_code='KGM') or (item->>'unit'='tonne' and unit_code='TNE') or (item->>'unit'='unit' and unit_code='94') or (item->>'unit'='bag' and unit_code in ('BG','94')) or (item->>'unit'='crate' and unit_code in ('CR','94'))) then raise exception 'fiscal unit mapping missing or incompatible' using errcode='22023';end if;
  qty:=(item->>'quantity')::numeric;net:=(item->>'net_amount')::numeric;vat:=(item->>'vat_amount')::numeric;rate:=(item->>'vat_rate')::numeric;price:=round(net/qty,2);
  if qty<>round(qty,2) or price<=0 or round(qty*price,2)<>net or round(net*rate/100,2)<>vat or length(product.sku)>50 then raise exception 'provider precision cannot reproduce commercial totals' using errcode='22023';end if;
  items:=items||jsonb_build_array(jsonb_build_object('code_reference',product.sku,'name',item->>'description','quantity',round(qty,2)::text,'price',price::text,'unit_measure_code',unit_code,'standard_code','999','taxes',jsonb_build_array(jsonb_build_object('code','01','rate',rate::text,'is_excluded',item->>'treatment'='excluded'))));
  total:=total+net+vat;
 end loop;
 if total<>c.commercial_total then raise exception 'provider total mismatch' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_provider_preview','external_transmission_allowed',false,'provider_id',v.id,'provider_revision',v.revision,'document_id',d.id,'calculation_sha256',c.payload_sha256,'commercial_total',total::text,'net_amount',c.net_amount::text,'vat_amount',c.vat_amount::text,'missing_for_transmission',jsonb_build_array('provider_issuer_verification','numbering_range_selection','accounting_tax_integration','live_sandbox_acceptance'),'candidate',jsonb_build_object('document','01','operation_type','10','reference_code','AGRO-DOC-'||d.id::text,'send_email',false,'customer',buyer,'items',items,'payment_details',jsonb_build_array(payment)));
end $$;
revoke all on function private.factus_commercial_packet(uuid,uuid,uuid,int,jsonb) from public,anon,authenticated;
create function private.factus_preparation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;j public.factus_invoice_preparations%rowtype;packet_value jsonb;rid uuid;calc uuid;provider_key uuid;rev int;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('factus_prepare.create','factus_prepare.review','factus_prepare.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid provider preparation' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='factus_prepare.create' then
  if (p-array['calculation_id','provider_id','provider_revision','mapping'])<>'{}'::jsonb or jsonb_typeof(p->'mapping') is distinct from 'object' or coalesce(p->>'provider_revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid provider preparation' using errcode='22023';end if;
  calc:=(p->>'calculation_id')::uuid;provider_key:=(p->>'provider_id')::uuid;rev:=(p->>'provider_revision')::int;
  packet_value:=private.factus_commercial_packet(org,calc,provider_key,rev,p->'mapping');
  insert into public.factus_invoice_preparations(organization_id,calculation_id,document_id,provider_id,provider_revision,inputs,packet,packet_sha256,created_by)
  values(org,calc,(packet_value->>'document_id')::uuid,provider_key,rev,p->'mapping',packet_value,encode(sha256(convert_to(packet_value::text,'UTF8')),'hex'),actor) returning id into rid;
 else
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid provider preparation review' using errcode='22023';end if;
  select * into strict j from public.factus_invoice_preparations where organization_id=org and id=(p->>'id')::uuid;
  note_value:=private.catalog_text(p->>'note',500,true);if length(note_value)<5 then raise exception 'fiscal review note required' using errcode='22023';end if;
  rid:=j.id;
  if act='factus_prepare.cancel' then
   if p?'decision' or j.status not in ('draft','approved') or j.status='approved' and not private.has_role(org,array['owner','admin']) then raise exception 'invalid provider preparation cancellation' using errcode='22023';end if;
   update public.factus_invoice_preparations set status='cancelled',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   if j.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid provider preparation review' using errcode='22023';end if;
   if j.created_by=actor then raise exception 'independent fiscal review required' using errcode='42501';end if;
   if p->>'decision'='approved' and private.factus_commercial_packet(org,j.calculation_id,j.provider_id,j.provider_revision,j.inputs) is distinct from j.packet then raise exception 'provider preparation changed' using errcode='22023';end if;
   update public.factus_invoice_preparations set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.factus_preparation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.factus_preparation_command(uuid,uuid,text,jsonb) to authenticated;
create function public.factus_preparation_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.factus_preparation_command(org,req,act,p)$$;
revoke all on function public.factus_preparation_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.factus_preparation_command(uuid,uuid,text,jsonb) to authenticated;

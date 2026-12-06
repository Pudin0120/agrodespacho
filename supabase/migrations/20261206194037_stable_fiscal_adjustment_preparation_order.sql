create table public.fiscal_note_preparation_order(
 organization_id uuid not null,document_id uuid not null,sequence_no bigint generated always as identity,
 primary key(organization_id,document_id),unique(sequence_no),foreign key(organization_id,document_id) references public.business_documents(organization_id,id)
);
-- Preserve the prior prepared history without altering immutable original documents.
insert into public.fiscal_note_preparation_order(organization_id,document_id)
select organization_id,id from public.business_documents where status='prepared' and original_id is not null order by reviewed_at,id;
alter table public.fiscal_note_preparation_order enable row level security;
revoke all on public.fiscal_note_preparation_order from public,anon,authenticated;
grant select on public.fiscal_note_preparation_order to authenticated;
create policy fiscal_note_order_read on public.fiscal_note_preparation_order for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create function private.capture_fiscal_note_order() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.status='draft' and new.status='prepared' and new.original_id is not null then
  insert into public.fiscal_note_preparation_order(organization_id,document_id) values(new.organization_id,new.id);
 end if;
 return new;
end $$;
revoke all on function private.capture_fiscal_note_order() from public,anon,authenticated;
create trigger capture_fiscal_note_order after update of status on public.business_documents for each row execute function private.capture_fiscal_note_order();
CREATE OR REPLACE FUNCTION private.fiscal_note_breakdown(org uuid, doc_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d public.business_documents%rowtype;o public.business_documents%rowtype;c public.document_fiscal_calculations%rowtype;item jsonb;prior_gross numeric;vat numeric;net numeric;gross numeric;orig_vat numeric;orig_total numeric;rate numeric;
begin
 select * into strict d from public.business_documents where organization_id=org and id=doc_id and status='prepared' and document_kind in ('credit_note','debit_note','support_adjustment');
 select * into strict o from public.business_documents where organization_id=org and id=d.original_id and status='prepared' and document_kind in ('sale_invoice','support_document');
 select * into c from public.document_fiscal_calculations where organization_id=org and document_id=o.id and status='approved';
 if not found then raise exception 'approved original fiscal calculation required' using errcode='22023';end if;
 if jsonb_array_length(c.payload->'items')<>1 then raise exception 'multi-line fiscal adjustment requires allocation' using errcode='22023';end if;
 if o.document_kind='support_document' and d.document_kind<>'support_adjustment' or o.document_kind='sale_invoice' and d.document_kind not in ('credit_note','debit_note') then raise exception 'invalid fiscal adjustment origin' using errcode='22023';end if;
 if not exists(select 1 from public.fiscal_note_preparation_order where organization_id=org and document_id=d.id) then raise exception 'fiscal adjustment preparation order missing' using errcode='22023';end if;
 item:=c.payload->'items'->0;gross:=d.base_amount;orig_vat:=c.vat_amount;orig_total:=c.commercial_total;rate:=(item->>'vat_rate')::numeric;
 if gross<=0 or gross>orig_total or round(gross,2)<>gross or d.party_id<>o.party_id or d.currency_code<>o.currency_code then raise exception 'invalid fiscal adjustment amount' using errcode='22023';end if;
 if d.note_direction='decrease' then
  -- Use the existing prepared-note chronology, not calculation order. The last credit
  -- receives the original rounding residue. Debit notes do not replenish the cap.
  select coalesce(sum(base_amount),0) into prior_gross from public.business_documents where organization_id=org and original_id=o.id and status='prepared' and note_direction='decrease' and exists(select 1 from public.fiscal_note_preparation_order a join public.fiscal_note_preparation_order b on b.organization_id=a.organization_id and b.document_id=d.id where a.organization_id=org and a.document_id=business_documents.id and a.sequence_no<b.sequence_no);
  if prior_gross+gross>orig_total then raise exception 'cumulative notes exceed original base' using errcode='22023';end if;
  vat:=round(orig_vat*(prior_gross+gross)/orig_total,2)-round(orig_vat*prior_gross/orig_total,2);
 else
  prior_gross:=0;vat:=case when item->>'treatment'='taxed' then round(gross*rate/(100+rate),2) else 0 end;
 end if;
 net:=gross-vat;
 if vat<0 or net<0 then raise exception 'invalid fiscal adjustment allocation' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_fiscal_adjustment_preview','external_transmission_allowed',false,'document_id',d.id,'internal_reference',d.internal_reference,'document_date',d.document_date,'currency','COP','commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'original_document_id',o.id,'original_internal_reference',o.internal_reference,'original_calculation_id',c.id,'original_calculation_sha256',c.payload_sha256,'note_direction',d.note_direction,'previous_credit_total',prior_gross::text,'reason',d.reason,'source_sha256',encode(sha256(convert_to((to_jsonb(d)-'created_by'-'reviewed_by')::text,'UTF8')),'hex'),'items',jsonb_build_array(jsonb_build_object('line_id',d.id,'line_no',1,'original_line_id',item->>'line_id','product_id',item->>'product_id','description',d.reason,'quantity','1','unit','adjustment','commercial_unit_price',gross::text,'commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'treatment',item->>'treatment','vat_rate',item->>'vat_rate','rule_id',item->>'rule_id','legal_reference',item->>'legal_reference')));
end $function$;

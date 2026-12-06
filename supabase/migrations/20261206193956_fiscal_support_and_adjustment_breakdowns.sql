create function private.fiscal_note_breakdown(org uuid,doc_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d public.business_documents%rowtype;o public.business_documents%rowtype;c public.document_fiscal_calculations%rowtype;item jsonb;prior_gross numeric;vat numeric;net numeric;gross numeric;orig_vat numeric;orig_total numeric;rate numeric;
begin
 select * into strict d from public.business_documents where organization_id=org and id=doc_id and status='prepared' and document_kind in ('credit_note','debit_note','support_adjustment');
 select * into strict o from public.business_documents where organization_id=org and id=d.original_id and status='prepared' and document_kind in ('sale_invoice','support_document');
 select * into c from public.document_fiscal_calculations where organization_id=org and document_id=o.id and status='approved';
 if not found then raise exception 'approved original fiscal calculation required' using errcode='22023';end if;
 if jsonb_array_length(c.payload->'items')<>1 then raise exception 'multi-line fiscal adjustment requires allocation' using errcode='22023';end if;
 if o.document_kind='support_document' and d.document_kind<>'support_adjustment' or o.document_kind='sale_invoice' and d.document_kind not in ('credit_note','debit_note') then raise exception 'invalid fiscal adjustment origin' using errcode='22023';end if;
 item:=c.payload->'items'->0;gross:=d.base_amount;orig_vat:=c.vat_amount;orig_total:=c.commercial_total;rate:=(item->>'vat_rate')::numeric;
 if gross<=0 or gross>orig_total or round(gross,2)<>gross or d.party_id<>o.party_id or d.currency_code<>o.currency_code then raise exception 'invalid fiscal adjustment amount' using errcode='22023';end if;
 if d.note_direction='decrease' then
  -- Use the existing prepared-note chronology, not calculation order. The last credit
  -- receives the original rounding residue. Debit notes do not replenish the cap.
  select coalesce(sum(base_amount),0) into prior_gross from public.business_documents where organization_id=org and original_id=o.id and status='prepared' and note_direction='decrease' and (reviewed_at,id)<(d.reviewed_at,d.id);
  if prior_gross+gross>orig_total then raise exception 'cumulative notes exceed original base' using errcode='22023';end if;
  vat:=round(orig_vat*(prior_gross+gross)/orig_total,2)-round(orig_vat*prior_gross/orig_total,2);
 else
  prior_gross:=0;vat:=case when item->>'treatment'='taxed' then round(gross*rate/(100+rate),2) else 0 end;
 end if;
 net:=gross-vat;
 if vat<0 or net<0 then raise exception 'invalid fiscal adjustment allocation' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_fiscal_adjustment_preview','external_transmission_allowed',false,'document_id',d.id,'internal_reference',d.internal_reference,'document_date',d.document_date,'currency','COP','commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'original_document_id',o.id,'original_internal_reference',o.internal_reference,'original_calculation_id',c.id,'original_calculation_sha256',c.payload_sha256,'note_direction',d.note_direction,'previous_credit_total',prior_gross::text,'reason',d.reason,'source_sha256',encode(sha256(convert_to((to_jsonb(d)-'created_by'-'reviewed_by')::text,'UTF8')),'hex'),'items',jsonb_build_array(jsonb_build_object('line_id',d.id,'line_no',1,'original_line_id',item->>'line_id','product_id',item->>'product_id','description',d.reason,'quantity','1','unit','adjustment','commercial_unit_price',gross::text,'commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'treatment',item->>'treatment','vat_rate',item->>'vat_rate','rule_id',item->>'rule_id','legal_reference',item->>'legal_reference')));
end $$;
revoke all on function private.fiscal_note_breakdown(uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.document_fiscal_breakdown(org uuid, doc_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare d public.business_documents%rowtype;l public.document_lines%rowtype;r public.product_fiscal_rules%rowtype;
 line_tax numeric;line_net numeric;gross numeric:=0;net numeric:=0;vat numeric:=0;items jsonb:='[]';n int:=0;
begin
 select * into strict d from public.business_documents where organization_id=org and id=doc_id and status='prepared' and document_kind in ('sale_invoice','support_document','credit_note','debit_note','support_adjustment');
 if d.document_kind in ('credit_note','debit_note','support_adjustment') then return private.fiscal_note_breakdown(org,doc_id);end if;
 if d.document_kind='support_document' and d.source_kind<>'producer' then raise exception 'support service fiscal calculation not supported' using errcode='22023';end if;
 for l in select * from public.document_lines where organization_id=org and document_id=d.id order by line_no loop
  n:=n+1;
  if n>1000 or l.product_id is null or l.base_amount<=0 or round(l.quantity*l.unit_price,2)<>l.base_amount or round(l.base_amount,2)<>l.base_amount then raise exception 'invalid fiscal calculation line' using errcode='22023';end if;
  select * into r from public.product_fiscal_rules where organization_id=org and product_id=l.product_id and status='approved' and d.document_date between valid_from and valid_to;
  if not found then raise exception 'approved product fiscal rule missing' using errcode='22023';end if;
  if d.document_kind='support_document' and r.treatment='taxed' then raise exception 'taxed support document requires separate purchase tax treatment' using errcode='22023';end if;
  line_tax:=case when r.treatment='taxed' then round(l.base_amount*r.vat_rate/(100+r.vat_rate),2) else 0 end;
  line_net:=l.base_amount-line_tax;
  gross:=gross+l.base_amount;net:=net+line_net;vat:=vat+line_tax;
  items:=items||jsonb_build_array(jsonb_build_object('line_id',l.id,'line_no',l.line_no,'product_id',l.product_id,'description',l.description,'quantity',l.quantity::text,'unit',l.unit,'commercial_unit_price',l.unit_price::text,'commercial_total',l.base_amount::text,'net_amount',line_net::text,'vat_amount',line_tax::text,'treatment',r.treatment,'vat_rate',r.vat_rate::text,'rule_id',r.id,'legal_reference',r.legal_reference));
 end loop;
 if n=0 or gross<>d.base_amount or net+vat<>gross then raise exception 'fiscal calculation does not reconcile commercial total' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose',case when d.document_kind='support_document' then 'internal_support_document_preview' else 'internal_tax_inclusive_preview' end,'external_transmission_allowed',false,'document_id',d.id,'internal_reference',d.internal_reference,'document_date',d.document_date,'currency','COP','commercial_total',gross::text,'net_amount',net::text,'vat_amount',vat::text,'source_sha256',encode(sha256(convert_to((to_jsonb(d)-'created_by'-'reviewed_by')::text,'UTF8')),'hex'),'items',items);
end $function$;
create or replace view public.document_fiscal_readiness with(security_invoker=true) as
select d.organization_id,d.id document_id,d.internal_reference,d.document_date,d.document_kind,d.base_amount,d.party_id,c.id calculation_id,c.status calculation_status,c.net_amount,c.vat_amount,
case when c.status='approved' then 'tax_reviewed' when c.status='draft' then 'review_pending'
when d.document_kind in ('credit_note','debit_note','support_adjustment') then
 case when o.document_kind not in ('sale_invoice','support_document') then 'unsupported_kind' when original_calc.id is null then 'missing_original_calculation' when jsonb_array_length(original_calc.payload->'items')<>1 then 'multi_line_adjustment_pending' else 'calculation_pending' end
when d.document_kind not in ('sale_invoice','support_document') or d.document_kind='support_document' and d.source_kind<>'producer' then 'unsupported_kind'
when exists(select 1 from public.document_lines l where l.organization_id=d.organization_id and l.document_id=d.id and (l.product_id is null or not exists(select 1 from public.product_fiscal_rules r where r.organization_id=l.organization_id and r.product_id=l.product_id and r.status='approved' and d.document_date between r.valid_from and r.valid_to))) then 'missing_product_rule'
when d.document_kind='support_document' and exists(select 1 from public.document_lines l join public.product_fiscal_rules r on r.organization_id=l.organization_id and r.product_id=l.product_id where l.organization_id=d.organization_id and l.document_id=d.id and r.status='approved' and d.document_date between r.valid_from and r.valid_to and r.treatment='taxed') then 'support_tax_review_pending'
else 'calculation_pending' end readiness
from public.business_documents d left join public.document_fiscal_calculations c on c.organization_id=d.organization_id and c.document_id=d.id and c.status in ('draft','approved')
left join public.business_documents o on o.organization_id=d.organization_id and o.id=d.original_id
left join public.document_fiscal_calculations original_calc on original_calc.organization_id=o.organization_id and original_calc.document_id=o.id and original_calc.status='approved'
where d.status='prepared' and d.document_kind<>'supplier_invoice';

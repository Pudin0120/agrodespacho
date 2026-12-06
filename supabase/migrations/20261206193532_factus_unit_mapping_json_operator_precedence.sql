CREATE OR REPLACE FUNCTION private.factus_commercial_packet(org uuid, calc_id uuid, provider_key uuid, expected_revision integer, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
 if jsonb_typeof(p->'unit_mapping') is distinct from 'object' or ((p->'unit_mapping')-array['bag','crate','unit','kg','tonne'])<>'{}'::jsonb then raise exception 'invalid fiscal unit mapping' using errcode='22023';end if;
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
end $function$;

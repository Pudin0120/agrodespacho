create function private.tax_decimal(v text,scale_limit integer) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if v is null or v !~ '^[0-9]{1,12}(\.[0-9]{1,6})?$' or scale(v::numeric)>scale_limit then raise exception 'invalid fiscal decimal' using errcode='22023';end if;
 return v::numeric;
end $$;
revoke all on function private.tax_decimal(text,integer) from public,anon,authenticated;
create function private.tax_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); previous private.command_requests%rowtype; answer jsonb; rid uuid; curr char(3); today date;
 profile_row public.tax_profiles%rowtype; org_profile public.tax_profiles%rowtype; party_profile public.tax_profiles%rowtype;
 rule_row public.tax_rules%rowtype; unit_row public.tax_reference_units%rowtype; assessment_row public.tax_assessments%rowtype;
 src record; party_key uuid; product_key uuid; start_day date; end_day date; review_status text; review_note_value text; decision_value text;
 base_value numeric; threshold_value numeric; taxable_value numeric; amount_value numeric; source_type text; source_key uuid;
 domestic boolean; stage_confirmed boolean; checked boolean;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('tax.profile.create','tax.profile.approve','tax.profile.reject','tax.unit.create','tax.unit.approve','tax.unit.reject','tax.rule.create','tax.rule.approve','tax.rule.reject','tax.assess.create','tax.assess.approve','tax.assess.reject') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>32768 then raise exception 'invalid fiscal command' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into curr,today from public.organizations where id=org for update;
 if not found or curr<>'COP' then raise exception 'COP organization required';end if;
 select * into previous from private.command_requests where organization_id=org and request_id=req;
 if found then
  if previous.actor_id<>actor or previous.action<>act or previous.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return previous.result;
 end if;
 if act='tax.profile.create' then
  party_key:=(p->>'party_id')::uuid;start_day:=(p->>'valid_from')::date;end_day:=(p->>'valid_to')::date;
  if jsonb_typeof(coalesce(p->'responsibilities','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'responsibilities','[]'::jsonb))>50 then raise exception 'invalid responsibilities';end if;
  if exists(select 1 from jsonb_array_elements_text(coalesce(p->'responsibilities','[]'::jsonb)) a(value) where a.value !~ '^[0-9]{1,3}$' or a.value is null) then raise exception 'invalid responsibility code';end if;
  insert into public.tax_profiles(organization_id,party_id,valid_from,valid_to,regime,vat_status,invoice_status,withholding_agent,self_withholder,municipality_code,responsibilities,evidence_reference,created_by)
  values(org,party_key,start_day,end_day,p->>'regime',p->>'vat_status',p->>'invoice_status',p->>'withholding_agent',p->>'self_withholder',nullif(trim(p->>'municipality_code'),''),array(select distinct a.value from jsonb_array_elements_text(coalesce(p->'responsibilities','[]'::jsonb)) a(value) order by a.value),trim(p->>'evidence_reference'),actor) returning id into rid;
 elsif act='tax.unit.create' then
  insert into public.tax_reference_units(organization_id,tax_year,unit_code,amount_cop,legal_reference,created_by)
  values(org,(p->>'tax_year')::integer,'UVT',private.tax_decimal(p->>'amount_cop',2),trim(p->>'legal_reference'),actor) returning id into rid;
 elsif act='tax.rule.create' then
  insert into public.tax_rules(organization_id,code,name,tax_kind,jurisdiction,source_kind,product_id,valid_from,valid_to,base_kind,rate_percent,threshold,threshold_unit,threshold_mode,rounding_scale,legal_reference,created_by)
  values(org,upper(trim(p->>'code')),trim(p->>'name'),p->>'tax_kind',upper(trim(p->>'jurisdiction')),p->>'source_kind',(p->>'product_id')::uuid,(p->>'valid_from')::date,(p->>'valid_to')::date,p->>'base_kind',private.tax_decimal(p->>'rate_percent',6),private.tax_decimal(coalesce(p->>'threshold','0'),4),p->>'threshold_unit',p->>'threshold_mode',(p->>'rounding_scale')::integer,trim(p->>'legal_reference'),actor) returning id into rid;
 elsif act='tax.assess.create' then
  source_type:=p->>'source_kind';source_key:=(p->>'source_id')::uuid;
  select * into strict src from public.tax_source_documents s where s.organization_id=org and s.source_kind=source_type and s.source_id=source_key and s.currency_code='COP' and s.business_date<=today;
  select * into strict rule_row from public.tax_rules t where t.organization_id=org and t.id=(p->>'rule_id')::uuid and t.status='approved' and t.source_kind=source_type and (t.product_id is null or t.product_id=src.product_id) and t.valid_from<=src.business_date and (t.valid_to is null or t.valid_to>=src.business_date);
  select * into strict org_profile from public.tax_profiles t where t.organization_id=org and t.party_id is null and t.status='approved' and t.valid_from<=src.business_date and (t.valid_to is null or t.valid_to>=src.business_date);
  select * into strict party_profile from public.tax_profiles t where t.organization_id=org and t.party_id=src.party_id and t.status='approved' and t.valid_from<=src.business_date and (t.valid_to is null or t.valid_to>=src.business_date);
  decision_value:=p->>'decision';domestic:=coalesce((p->>'origin_confirmed')::boolean,false);stage_confirmed:=coalesce((p->>'collection_stage_confirmed')::boolean,false);checked:=coalesce((p->>'prior_collection_checked')::boolean,false);
  if decision_value not in ('applicable','excluded','prior_collected') or decision_value is null then raise exception 'explicit fiscal decision required';end if;
  if decision_value='applicable' and (org_profile.regime='unknown' or party_profile.regime='unknown' or org_profile.vat_status='unknown' or party_profile.vat_status='unknown' or org_profile.withholding_agent='unknown' or party_profile.self_withholder='unknown') then raise exception 'incomplete fiscal profile';end if;
  if rule_row.tax_kind='potato_levy' and (not checked or (decision_value='applicable' and (not domestic or not stage_confirmed))) then raise exception 'potato levy requires origin, stage and prior collection review';end if;
  -- Prevent simultaneous document-level and line-level treatment of the same kind/jurisdiction.
  if source_type in ('producer','producer_line') and exists(
   select 1 from public.tax_assessments a
   where a.organization_id=org and a.status<>'rejected' and a.tax_kind=rule_row.tax_kind and a.jurisdiction=rule_row.jurisdiction
   and ((source_type='producer' and a.source_kind='producer_line' and exists(select 1 from public.producer_settlement_lines l where l.organization_id=org and l.id=a.source_id and l.settlement_id=source_key))
   or (source_type='producer_line' and a.source_kind='producer' and exists(select 1 from public.producer_settlement_lines l where l.organization_id=org and l.id=source_key and l.settlement_id=a.source_id)))
  ) then raise exception 'overlapping document and line assessment';end if;
  base_value:=case rule_row.base_kind when 'gross' then src.gross_amount when 'net' then src.net_amount else src.commission_amount end;
  if base_value is null or base_value<0 then raise exception 'invalid source tax base';end if;
  threshold_value:=rule_row.threshold;
  if rule_row.threshold_unit='UVT' then
   select * into strict unit_row from public.tax_reference_units t where t.organization_id=org and t.tax_year=extract(year from src.business_date)::integer and t.unit_code='UVT' and t.status='approved';
   threshold_value:=round(threshold_value*unit_row.amount_cop,4);
  end if;
  taxable_value:=case when decision_value<>'applicable' or base_value<threshold_value then 0 when rule_row.threshold_mode='excess' then greatest(base_value-threshold_value,0) else base_value end;
  amount_value:=round(taxable_value*rule_row.rate_percent/100,rule_row.rounding_scale);
  insert into public.tax_assessments(organization_id,rule_id,organization_profile_id,party_profile_id,reference_unit_id,source_kind,source_id,party_id,product_id,lot_id,business_date,currency_code,tax_kind,jurisdiction,decision,original_base,threshold_cop,taxable_base,rate_percent,amount,origin_confirmed,collection_stage_confirmed,prior_collection_checked,evidence_reference,decision_reason,created_by)
  values(org,rule_row.id,org_profile.id,party_profile.id,unit_row.id,source_type,source_key,src.party_id,src.product_id,src.lot_id,src.business_date,'COP',rule_row.tax_kind,rule_row.jurisdiction,decision_value,base_value,threshold_value,taxable_value,rule_row.rate_percent,amount_value,domestic,stage_confirmed,checked,trim(p->>'evidence_reference'),trim(p->>'decision_reason'),actor) returning id into rid;
 else
  rid:=(p->>'id')::uuid;review_status:=case when act like '%.approve' then 'approved' else 'rejected' end;review_note_value:=nullif(trim(p->>'reason'),'');
  if review_status='rejected' and length(coalesce(review_note_value,''))<3 then raise exception 'rejection reason required';end if;
  if act like 'tax.profile.%' then
   select * into strict profile_row from public.tax_profiles where organization_id=org and id=rid and status='draft';
   if profile_row.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   if review_status='approved' and exists(select 1 from public.tax_profiles t where t.organization_id=org and t.party_id is not distinct from profile_row.party_id and t.status='approved' and daterange(t.valid_from,t.valid_to,'[]') && daterange(profile_row.valid_from,profile_row.valid_to,'[]')) then raise exception 'overlapping approved fiscal profile';end if;
   update public.tax_profiles set status=review_status,reviewed_by=actor,reviewed_at=now(),review_note=review_note_value where organization_id=org and id=rid;
  elsif act like 'tax.unit.%' then
   select * into strict unit_row from public.tax_reference_units where organization_id=org and id=rid and status='draft';
   if unit_row.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   update public.tax_reference_units set status=review_status,reviewed_by=actor,reviewed_at=now(),review_note=review_note_value where organization_id=org and id=rid;
  elsif act like 'tax.rule.%' then
   select * into strict rule_row from public.tax_rules where organization_id=org and id=rid and status='draft';
   if rule_row.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   if review_status='approved' and exists(select 1 from public.tax_rules t where t.organization_id=org and t.status='approved' and t.tax_kind=rule_row.tax_kind and t.jurisdiction=rule_row.jurisdiction and t.source_kind=rule_row.source_kind and (t.product_id is null or rule_row.product_id is null or t.product_id=rule_row.product_id) and daterange(t.valid_from,t.valid_to,'[]') && daterange(rule_row.valid_from,rule_row.valid_to,'[]')) then raise exception 'overlapping approved fiscal rule';end if;
   update public.tax_rules set status=review_status,reviewed_by=actor,reviewed_at=now(),review_note=review_note_value where organization_id=org and id=rid;
  else
   select * into strict assessment_row from public.tax_assessments where organization_id=org and id=rid and status='draft';
   if assessment_row.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
   update public.tax_assessments set status=review_status,reviewed_by=actor,reviewed_at=now(),review_note=review_note_value where organization_id=org and id=rid;
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.tax_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.tax_command(uuid,uuid,text,jsonb) to authenticated;
create function public.tax_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.tax_command(org,req,act,p)$$;
revoke all on function public.tax_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tax_command(uuid,uuid,text,jsonb) to authenticated;
create view public.tax_monthly_review with(security_invoker=true) as
 select organization_id,date_trunc('month',business_date)::date as month_start,tax_kind,jurisdiction,currency_code,
 count(*) filter(where status='approved') as approved_count,count(*) filter(where status='draft') as pending_count,
 count(*) filter(where status='approved' and decision='prior_collected') as prior_collected_count,
 sum(amount) filter(where status='approved') as reviewed_amount,sum(amount) filter(where status='draft') as pending_amount
 from public.tax_assessments where status<>'rejected' group by organization_id,date_trunc('month',business_date)::date,tax_kind,jurisdiction,currency_code;
create view public.tax_document_review_queue with(security_invoker=true) as
 select d.organization_id,d.source_kind,d.source_id,d.party_id,d.business_date,d.currency_code,d.label,d.gross_amount,
 profile.invoice_status,case when profile.id is null or profile.invoice_status='unknown' then 'review_profile'
 when d.source_kind in ('producer','transport') and profile.invoice_status='not_obligated' then 'review_support_document'
 when d.source_kind in ('producer','transport') then 'review_supplier_invoice'
 else 'review_sales_document' end as document_route
 from public.tax_source_documents d
 left join public.tax_profiles profile on profile.organization_id=d.organization_id and profile.party_id=d.party_id and profile.status='approved' and profile.valid_from<=d.business_date and (profile.valid_to is null or profile.valid_to>=d.business_date)
 where d.source_kind in ('producer','transport','receivable','commission') and private.has_role(d.organization_id,array['owner','admin','accountant'])
 and (d.source_kind<>'producer' or exists(select 1 from public.producer_settlements s where s.organization_id=d.organization_id and s.id=d.source_id and s.modality='direct'));
revoke all on public.tax_monthly_review,public.tax_document_review_queue from public,anon,authenticated;
grant select on public.tax_monthly_review,public.tax_document_review_queue to authenticated;

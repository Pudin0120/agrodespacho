create view public.potato_unassessed_purchases with(security_invoker=true) as
select b.organization_id,b.id lot_id,b.lot_code,b.product_id,p.name product_name,o.id purchase_id,o.business_date,o.supplier_id,b.received_kg,
case when l.id is null then 'settlement_pending' when a.id is null then 'assessment_pending' else 'assessment_review_pending' end readiness
from public.stock_lots b join public.purchase_lines pl on pl.organization_id=b.organization_id and pl.id=b.purchase_line_id
join public.purchase_orders o on o.organization_id=pl.organization_id and o.id=pl.purchase_id and o.modality='direct'
join public.products p on p.organization_id=b.organization_id and p.id=b.product_id
left join lateral(select l.id from public.producer_settlement_lines l join public.producer_settlements s on s.organization_id=l.organization_id and s.id=l.settlement_id and s.status='approved' where l.organization_id=b.organization_id and l.lot_id=b.id and l.source_kind='receipt' and not l.released limit 1) l on true
left join lateral(select a.id,a.status from public.tax_assessments a where a.organization_id=b.organization_id and a.source_kind='producer_line' and a.source_id=l.id and a.tax_kind='potato_levy' and a.status in ('approved','draft') order by a.status='approved' desc limit 1)a on true
where private.has_role(b.organization_id,array['owner','admin','accountant'])
and exists(select 1 from public.tax_rules r where r.organization_id=b.organization_id and r.tax_kind='potato_levy' and r.source_kind='producer_line' and r.product_id=b.product_id and r.status='approved' and r.valid_from<=o.business_date and (r.valid_to is null or r.valid_to>=o.business_date))
and a.status is distinct from 'approved';
revoke all on public.potato_unassessed_purchases from public,anon,authenticated;
grant select on public.potato_unassessed_purchases to authenticated;
CREATE OR REPLACE FUNCTION private.potato_packet_payload(org uuid, month_value date, due_value date, collector jsonb, scope_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare rows_value jsonb;n int;total numeric;levy numeric;
begin
 if jsonb_typeof(collector) is distinct from 'object' or (collector-array['name','identification','municipality_code','address','phone','calendar_reference'])<>'{}'::jsonb or coalesce(collector->>'identification','')!~'^[0-9-]{3,20}$' or coalesce(collector->>'municipality_code','')!~'^[0-9]{5}$' then raise exception 'invalid collector details' using errcode='22023';end if;
 perform private.catalog_text(collector->>'name',160,true);perform private.catalog_text(collector->>'address',200,true);perform private.catalog_text(collector->>'phone',40,true);perform private.catalog_text(collector->>'calendar_reference',300,true);
 -- Deliberately only snapshot the assessed, supported direct receipt population.
 if exists(select 1 from public.potato_unassessed_purchases r where r.organization_id=org and r.business_date>=month_value and r.business_date<month_value+interval '1 month') then raise exception 'configured potato purchases pending evaluation' using errcode='22023';end if;
 if exists(select 1 from public.potato_collection_register r where r.organization_id=org and coalesce(r.purchase_date,r.assessment_date)>=month_value and coalesce(r.purchase_date,r.assessment_date)<month_value+interval '1 month' and r.readiness<>'ready') then raise exception 'potato register contains unresolved assessments' using errcode='22023';end if;
 if exists(select 1 from public.tax_assessments a where a.organization_id=org and a.tax_kind='potato_levy' and a.status='draft' and a.business_date>=month_value and a.business_date<month_value+interval '1 month') then raise exception 'potato assessment review pending' using errcode='22023';end if;
 if exists(select 1 from public.potato_collection_register r where r.organization_id=org and r.purchase_date>=month_value and r.purchase_date<month_value+interval '1 month' and r.decision='applicable' and r.due_date is distinct from due_value) then raise exception 'levy due dates differ from reviewed deadline' using errcode='22023';end if;
 select count(*),coalesce(sum(purchase_value),0),coalesce(sum(assessed_amount),0),jsonb_agg(jsonb_build_object('assessment_id',assessment_id,'obligation_id',obligation_id,'detail_id',detail_id,'lot_code',lot_code,'supplier_name',supplier_name,'supplier_document',document_number,'supplier_document_type',document_type,'supplier_phone',phone,'supplier_address',supplier_address,'variety',variety,'origin_municipality_code',origin_municipality_code,'origin_municipality',origin_municipality,'purchase_date',purchase_date,'collection_date',collection_date,'quantity_kg',quantity_kg::text,'purchase_value',purchase_value::text,'report_base',case when decision='prior_collected' then '0' else purchase_value::text end,'levy',assessed_amount::text,'decision',decision,'evidence',detail_evidence,'assessment_evidence',assessment_evidence) order by assessment_id)
 into n,total,levy,rows_value from public.potato_collection_register where organization_id=org and purchase_date>=month_value and purchase_date<month_value+interval '1 month' and readiness='ready';
 if n not between 1 and 500 then raise exception 'monthly packet requires 1 to 500 supported rows' using errcode='22023';end if;
 return jsonb_build_object('schema_version',1,'purpose','internal_monthly_reconciliation','official_submission',false,'month_start',month_value,'reviewed_deadline',due_value,'collector',collector,'scope_note',scope_note,'row_count',n,'purchase_value',total::text,'levy_total',levy::text,'rows',rows_value);
end $function$;

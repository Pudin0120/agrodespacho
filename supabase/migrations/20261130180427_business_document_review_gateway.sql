create function private.document_tax_snapshot(org uuid,kind_value text,source_key uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('assessment_id',a.id,'rule_id',a.rule_id,'tax_kind',a.tax_kind,'jurisdiction',a.jurisdiction,'decision',a.decision,'base',a.taxable_base,'rate_percent',a.rate_percent,'amount',a.amount,'source_kind',a.source_kind,'source_id',a.source_id) order by a.id),'[]'::jsonb)
 from public.tax_assessments a where a.organization_id=org and a.status='approved' and ((a.source_kind=kind_value and a.source_id=source_key) or (kind_value='producer' and a.source_kind='producer_line' and exists(select 1 from public.producer_settlement_lines l where l.organization_id=org and l.id=a.source_id and l.settlement_id=source_key and not l.released)))
$$;
revoke all on function private.document_tax_snapshot(uuid,text,uuid) from public,anon,authenticated;
create function private.document_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; answer jsonb; rid uuid; current_day date; day_value date; company public.organizations%rowtype; series public.document_series%rowtype; doc public.business_documents%rowtype; original public.business_documents%rowtype; subject public.parties%rowtype; candidate record; src record; kind_value text; dir text; amount_value numeric; reduced numeric; line_count integer; total numeric; payload_value jsonb; note text; start_num bigint; end_num bigint; next_ref text; tax_data jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('document.series.create','document.series.approve','document.series.reject','document.create','document.note','document.prepare','document.reject','document.queue','document.queue.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>32768 then raise exception 'invalid document command' using errcode='22023';end if;
 if act like 'document.series.%' and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into strict company from public.organizations where id=org for update;
 if company.currency_code<>'COP' then raise exception 'COP organization required';end if;
 current_day:=(now() at time zone company.timezone)::date;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='document.series.create' then
  start_num:=(p->>'first_number')::bigint;end_num:=(p->>'last_number')::bigint;
  insert into public.document_series(organization_id,document_kind,prefix,first_number,last_number,next_number,valid_from,valid_to,authorization_reference,created_by)
  values(org,p->>'document_kind',upper(trim(p->>'prefix')),start_num,end_num,start_num,(p->>'valid_from')::date,(p->>'valid_to')::date,nullif(trim(p->>'authorization_reference'),''),actor) returning id into rid;
 elsif act in ('document.series.approve','document.series.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict series from public.document_series where organization_id=org and id=rid and status='draft';
  if series.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='document.series.reject' and length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
  update public.document_series set status=case when act='document.series.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
 elsif act='document.create' then
  select c.* into strict candidate from public.business_document_candidates c where c.organization_id=org and c.source_kind=p->>'source_kind' and c.source_id=(p->>'source_id')::uuid and c.readiness='ready' and c.document_kind is not null;
  select * into strict src from public.tax_source_documents s where s.organization_id=org and s.source_kind=candidate.source_kind and s.source_id=candidate.source_id;
  select * into strict subject from public.parties where organization_id=org and id=candidate.party_id;
  if nullif(trim(subject.document_number),'') is null or nullif(trim(subject.document_type),'') is null then raise exception 'document party identification required';end if;
  day_value:=(p->>'document_date')::date;
  if day_value is null or day_value<candidate.business_date or day_value>current_day then raise exception 'invalid document date';end if;
  if candidate.document_kind='supplier_invoice' and ((p->>'external_issue_date')::date is null or (p->>'external_issue_date')::date>current_day or (p->>'external_issue_date')::date>day_value) then raise exception 'invalid supplier invoice date';end if;
  tax_data:=private.document_tax_snapshot(org,candidate.source_kind,candidate.source_id);
  insert into public.business_documents(organization_id,document_kind,source_kind,source_id,party_id,source_date,document_date,currency_code,base_amount,party_snapshot,issuer_snapshot,source_snapshot,tax_snapshot,evidence_reference,external_number,external_issue_date,created_by)
  values(org,candidate.document_kind,candidate.source_kind,candidate.source_id,subject.id,candidate.business_date,day_value,'COP',candidate.base_amount,
  jsonb_build_object('id',subject.id,'name',subject.display_name,'document_type',subject.document_type,'document_number',subject.document_number,'municipality',subject.municipality),
  jsonb_build_object('organization_id',org,'name',company.name,'country_code',company.country_code),
  jsonb_build_object('kind',src.source_kind,'id',src.source_id,'gross',src.gross_amount,'net',src.net_amount,'commission',src.commission_amount,'date',src.business_date),
  tax_data,trim(p->>'evidence_reference'),case when candidate.document_kind='supplier_invoice' then upper(trim(p->>'external_number')) end,case when candidate.document_kind='supplier_invoice' then (p->>'external_issue_date')::date end,actor) returning id into rid;
  if candidate.source_kind='producer' then
   insert into public.document_lines(organization_id,document_id,line_no,description,quantity,unit,unit_price,base_amount,source_line_id,product_id)
   select org,rid,row_number() over(order by x.id)::integer,pr.name||' · '||l.lot_code,x.quantity,x.unit,x.unit_price,x.gross_amount,x.id,l.product_id
   from public.producer_settlement_lines x join public.stock_lots l on l.organization_id=x.organization_id and l.id=x.lot_id join public.products pr on pr.organization_id=l.organization_id and pr.id=l.product_id
   where x.organization_id=org and x.settlement_id=candidate.source_id and not x.released;
  elsif candidate.source_kind='receivable' then
   insert into public.document_lines(organization_id,document_id,line_no,description,quantity,unit,unit_price,base_amount,source_line_id,product_id)
   select org,rid,1,pr.name||' · '||ps.name,r.quantity,ps.unit,r.unit_price,r.gross_amount,r.id,i.product_id
   from public.customer_receivables r join public.dispatch_items i on i.organization_id=r.organization_id and i.id=r.dispatch_item_id join public.products pr on pr.organization_id=i.organization_id and pr.id=i.product_id join public.presentations ps on ps.organization_id=i.organization_id and ps.id=i.presentation_id
   where r.organization_id=org and r.id=candidate.source_id;
  else
   insert into public.document_lines(organization_id,document_id,line_no,description,quantity,unit,unit_price,base_amount,source_line_id)
   values(org,rid,1,case candidate.source_kind when 'commission' then 'Servicio de intermediación comercial' else 'Servicio de transporte liquidado' end,1,'service',candidate.base_amount,candidate.base_amount,candidate.source_id);
  end if;
 elsif act='document.note' then
  select * into strict original from public.business_documents where organization_id=org and id=(p->>'original_id')::uuid and status='prepared' and document_kind in ('sale_invoice','commission_invoice','support_document');
  kind_value:=p->>'document_kind';
  if (original.document_kind='support_document' and kind_value is distinct from 'support_adjustment') or (original.document_kind<>'support_document' and (kind_value is null or kind_value not in ('credit_note','debit_note'))) then raise exception 'invalid note for original document';end if;
  dir:=case kind_value when 'credit_note' then 'decrease' when 'debit_note' then 'increase' else p->>'direction' end;
  if dir is null or dir not in ('decrease','increase') then raise exception 'invalid note direction';end if;
  amount_value:=private.treasury_amount(p->>'amount');day_value:=(p->>'document_date')::date;
  if day_value is null or day_value<original.document_date or day_value>current_day then raise exception 'invalid document date';end if;
  if amount_value>original.base_amount then raise exception 'note exceeds original base';end if;
  insert into public.business_documents(organization_id,document_kind,original_id,party_id,source_date,document_date,currency_code,base_amount,party_snapshot,issuer_snapshot,source_snapshot,tax_snapshot,evidence_reference,note_direction,reason,created_by)
  values(org,kind_value,original.id,original.party_id,original.document_date,day_value,'COP',amount_value,original.party_snapshot,original.issuer_snapshot,jsonb_build_object('original_id',original.id,'original_internal_reference',original.internal_reference), '[]'::jsonb,trim(p->>'evidence_reference'),dir,trim(p->>'reason'),actor) returning id into rid;
  insert into public.document_lines(organization_id,document_id,line_no,description,quantity,unit,unit_price,base_amount) values(org,rid,1,trim(p->>'reason'),1,'adjustment',amount_value,amount_value);
 elsif act in ('document.prepare','document.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict doc from public.business_documents where organization_id=org and id=rid and status='draft' for update;
  if doc.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='document.reject' then
   if length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
   update public.business_documents set status='rejected',reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
  else
   select count(*),coalesce(sum(base_amount),0) into line_count,total from public.document_lines where organization_id=org and document_id=rid;
   if line_count=0 or total<>doc.base_amount then raise exception 'document line total mismatch';end if;
   if doc.source_id is not null and private.document_tax_snapshot(org,doc.source_kind,doc.source_id) is distinct from doc.tax_snapshot then raise exception 'document fiscal snapshot changed';end if;
   if doc.source_id is not null and exists(select 1 from public.tax_assessments a where a.organization_id=org and a.status='draft' and ((a.source_kind=doc.source_kind and a.source_id=doc.source_id) or (doc.source_kind='producer' and a.source_kind='producer_line' and exists(select 1 from public.producer_settlement_lines l where l.organization_id=org and l.id=a.source_id and l.settlement_id=doc.source_id)))) then raise exception 'pending fiscal review';end if;
   if doc.original_id is not null and doc.note_direction='decrease' then
    select * into strict original from public.business_documents where organization_id=org and id=doc.original_id and status='prepared';
    select coalesce(sum(base_amount),0) into reduced from public.business_documents where organization_id=org and original_id=original.id and status='prepared' and note_direction='decrease';
    if reduced+doc.base_amount>original.base_amount then raise exception 'cumulative notes exceed original base';end if;
   end if;
   select * into strict series from public.document_series where organization_id=org and id=(p->>'series_id')::uuid and status='approved' and document_kind=doc.document_kind and doc.document_date between valid_from and valid_to and current_day between valid_from and valid_to for update;
   if series.next_number>series.last_number then raise exception 'document series exhausted';end if;
   next_ref:=series.prefix||'-'||series.next_number::text;
   update public.document_series set next_number=next_number+1 where organization_id=org and id=series.id;
   update public.business_documents set status='prepared',series_id=series.id,internal_number=series.next_number,internal_reference=next_ref,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
  end if;
 elsif act='document.queue' then
  select * into strict doc from public.business_documents where organization_id=org and id=(p->>'id')::uuid and status='prepared' and document_kind<>'supplier_invoice';
  payload_value:=jsonb_build_object('schema_version',1,'environment','sandbox','not_a_fiscal_document',true,'document',to_jsonb(doc)-'created_by'-'reviewed_by','lines',(select jsonb_agg(to_jsonb(l) order by l.line_no) from public.document_lines l where l.organization_id=org and l.document_id=doc.id));
  insert into public.document_dispatch_queue(organization_id,document_id,payload,payload_sha256,created_by)
  values(org,doc.id,payload_value,encode(sha256(convert_to(payload_value::text,'UTF8')),'hex'),actor) returning id into rid;
 else
  rid:=(p->>'id')::uuid;note:=trim(p->>'reason');
  if length(coalesce(note,''))<3 then raise exception 'cancellation reason required';end if;
  update public.document_dispatch_queue set status='cancelled',cancelled_by=actor,cancelled_at=now(),cancellation_reason=note where organization_id=org and id=rid and status='awaiting_adapter';
  if not found then raise exception 'queued document unavailable';end if;
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.document_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.document_command(uuid,uuid,text,jsonb) to authenticated;
create function public.document_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.document_command(org,req,act,p)$$;
revoke all on function public.document_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.document_command(uuid,uuid,text,jsonb) to authenticated;

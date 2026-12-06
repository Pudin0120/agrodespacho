CREATE OR REPLACE FUNCTION private.admin_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); actor_role text; prior private.command_requests%rowtype; target public.memberships%rowtype; invite public.organization_invitations%rowtype; rid uuid; target_user uuid; role_value text; name_value text; email_value text; digest_value text; active_value boolean; result jsonb; branch_row public.branches%rowtype;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('invite.create','invite.revoke','member.change','branch.create','branch.change','organization.rename','preferences.set') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid admin command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 select role into strict actor_role from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin');
 if not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='invite.create' then
  email_value:=lower(trim(p->>'email'));role_value:=p->>'role';digest_value:=p->>'token_digest';
  if email_value is null or email_value!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(email_value)>254 or role_value is null or role_value not in ('admin','commercial','logistics','accountant','viewer') or digest_value is null or digest_value!~'^[0-9a-f]{64}$' then raise exception 'invalid invitation' using errcode='22023';end if;
  if role_value='admin' and actor_role<>'owner' then raise exception 'not authorized' using errcode='42501';end if;
  if exists(select 1 from public.memberships m join auth.users u on u.id=m.user_id where m.organization_id=org and lower(u.email)=email_value) then raise exception 'existing membership requires explicit management';end if;
  if (select count(*) from public.organization_invitations where organization_id=org and status='pending' and expires_at>now())>=25 then raise exception 'pending invitation quota reached';end if;
  if exists(select 1 from public.organization_invitations where organization_id=org and email=email_value and status='pending' and expires_at>now()) then raise exception 'active invitation already exists' using errcode='23505';end if;
  insert into public.organization_invitations(organization_id,email,role,token_digest,created_by) values(org,email_value,role_value,digest_value,actor) returning id into rid;
 elsif act='invite.revoke' then
  select * into strict invite from public.organization_invitations where organization_id=org and id=(p->>'id')::uuid and status='pending';
  if actor_role<>'owner' and (invite.role='admin' or invite.created_by<>actor) then raise exception 'not authorized' using errcode='42501';end if;
  update public.organization_invitations set status='revoked',resolved_by=actor,resolved_at=now() where id=invite.id;rid:=invite.id;
 elsif act='member.change' then
  target_user:=(p->>'user_id')::uuid;role_value:=p->>'role';active_value:=(p->>'active')::boolean;
  if target_user=actor or role_value is null or role_value not in ('owner','admin','commercial','logistics','accountant','viewer') or active_value is null then raise exception 'invalid membership change' using errcode='22023';end if;
  select * into strict target from public.memberships where organization_id=org and user_id=target_user;
  if actor_role<>'owner' and (target.role in ('owner','admin') or role_value in ('owner','admin')) then raise exception 'not authorized' using errcode='42501';end if;
  if target.role='owner' and target.active and (not active_value or role_value<>'owner') and not exists(select 1 from public.memberships where organization_id=org and role='owner' and active and user_id<>target_user) then raise exception 'last active owner required';end if;
  if active_value and not target.active and (select count(*) from public.memberships where organization_id=org and active)>=25 then raise exception 'active member quota reached';end if;
  update public.memberships set role=role_value,active=active_value where organization_id=org and user_id=target_user;rid:=target_user;
 elsif act in ('branch.create','branch.change') then
  name_value:=trim(p->>'name');active_value:=coalesce((p->>'active')::boolean,true);
  if length(coalesce(name_value,'')) not between 2 and 180 or length(coalesce(p->>'municipality',''))>120 or length(coalesce(p->>'address',''))>250 then raise exception 'invalid branch details' using errcode='22023';end if;
  if act='branch.change' then
   select * into strict branch_row from public.branches where organization_id=org and id=(p->>'id')::uuid;
   if branch_row.active and not active_value and (
    exists(select 1 from public.stock_lots where organization_id=org and branch_id=branch_row.id and on_hand_qty>0) or
    exists(select 1 from public.dispatches where organization_id=org and branch_id=branch_row.id and status in ('reserved','in_transit')) or
    exists(select 1 from public.purchase_orders where organization_id=org and branch_id=branch_row.id and status='open') or
    exists(select 1 from public.cash_accounts where organization_id=org and branch_id=branch_row.id and active)
   ) then raise exception 'branch has active operations';end if;
  end if;
  if active_value and (act='branch.create' or not branch_row.active) and (select count(*) from public.branches where organization_id=org and active)>=10 then raise exception 'active branch quota reached';end if;
  if exists(select 1 from public.branches b where b.organization_id=org and lower(trim(b.name))=lower(name_value) and (act='branch.create' or b.id<>branch_row.id)) then raise exception 'branch name already exists' using errcode='23505';end if;
  if act='branch.create' then
   insert into public.branches(organization_id,name,municipality,address,active) values(org,name_value,nullif(trim(p->>'municipality'),''),nullif(trim(p->>'address'),''),active_value) returning id into rid;
  else
   update public.branches set name=name_value,municipality=nullif(trim(p->>'municipality'),''),address=nullif(trim(p->>'address'),''),active=active_value where id=branch_row.id;rid:=branch_row.id;
  end if;
 elsif act='organization.rename' then
  if actor_role<>'owner' then raise exception 'not authorized' using errcode='42501';end if;
  name_value:=trim(p->>'name');if length(coalesce(name_value,'')) not between 2 and 180 then raise exception 'invalid organization name' using errcode='22023';end if;
  update public.organizations set name=name_value where id=org;
  insert into public.audit_events(organization_id,actor_id,entity,operation,record_key) values(org,actor,'organizations','UPDATE',jsonb_build_object('id',org));rid:=org;
 else
  insert into public.organization_preferences(organization_id,low_stock_kg,overdue_alert_days,updated_by)
  values(org,(p->>'low_stock_kg')::numeric,(p->>'overdue_alert_days')::integer,actor)
  on conflict(organization_id) do update set low_stock_kg=excluded.low_stock_kg,overdue_alert_days=excluded.overdue_alert_days,updated_by=actor,updated_at=now();rid:=org;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);return result;
end $function$
;

CREATE OR REPLACE FUNCTION private.finance_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; c public.transport_contracts%rowtype;
 d public.dispatches%rowtype; s public.dispatch_stops%rowtype; cid uuid; trip uuid; stop uuid; party uuid; kind text; u text; basis text; rate numeric; qty numeric; currency char(3);
 adj jsonb; adjustment numeric; total_adj numeric:=0; base numeric; net numeric; amt numeric; result jsonb; cash_kind text; dispatch_status text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>65536 then raise exception 'invalid command' using errcode='22023'; end if;
 if act not in ('transport.create','transport.authorize','transport.calculate','transport.approve','transport.cancel','transport.advance','transport.pay','transport.refund') then raise exception 'unsupported finance command' using errcode='22023'; end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return prior.result;
 end if;
 if act='transport.create' then
  trip:=(p->>'dispatch_id')::uuid; stop:=(p->>'stop_id')::uuid; party:=(p->>'beneficiary_id')::uuid; kind:=p->>'kind'; basis:=p->>'quantity_basis';
  select * into strict d from public.dispatches where organization_id=org and id=trip;
  if d.status='cancelled' then raise exception 'cancelled dispatch'; end if;
  if not exists(select 1 from public.parties where organization_id=org and id=party and active) then raise exception 'invalid beneficiary'; end if;
  if kind='freight' then
   if stop is not null or basis is distinct from 'shipped' then raise exception 'invalid freight scope'; end if;
   if party<>d.driver_id and not exists(select 1 from public.party_roles where organization_id=org and party_id=party and role='carrier') and not exists(select 1 from public.vehicles where organization_id=org and id=d.vehicle_id and owner_party_id=party) then raise exception 'invalid freight beneficiary'; end if;
   u:=p->>'rate_unit';rate:=private.valid_price(p->>'unit_rate');
  elsif kind='unloading' then
   select * into strict s from public.dispatch_stops where organization_id=org and dispatch_id=trip and id=stop;
   if not exists(select 1 from public.party_roles where organization_id=org and party_id=party and role='unloader') then raise exception 'invalid unloading beneficiary'; end if;
   u:=s.unloading_unit;rate:=s.unloading_rate;
  else raise exception 'invalid transport kind'; end if;
  if u is null or rate is null or basis is null then raise exception 'agreed rate and basis required'; end if;
  qty:=private.transport_quantity(org,trip,stop,u,basis,false);
  if qty<=0 then raise exception 'no billable quantities'; end if;
  select currency_code into strict currency from public.organizations where id=org;
  insert into public.transport_contracts(organization_id,dispatch_id,stop_id,beneficiary_id,kind,currency_code,rate_unit,quantity_basis,unit_rate,estimated_quantity,created_by)
  values(org,trip,stop,party,kind,currency,u,basis,rate,qty,actor) returning id into cid;
  result:=jsonb_build_object('id',cid);
 else
  cid:=(p->>'id')::uuid;
  select * into strict c from public.transport_contracts where organization_id=org and id=cid for update;
  select status into strict dispatch_status from public.dispatches where organization_id=org and id=c.dispatch_id;
  select coalesce(sum(case when e.kind='refund' then -e.amount else e.amount end),0) into net from public.transport_cash_entries e where organization_id=org and contract_id=cid;
  if act='transport.authorize' then
   if c.status<>'draft' or dispatch_status='cancelled' then raise exception 'contract cannot be authorized'; end if;
   if c.created_by=actor then raise exception 'independent authorization required' using errcode='42501'; end if;
   update public.transport_contracts set status='authorized',authorized_by=actor,authorized_at=now() where organization_id=org and id=cid;
  elsif act='transport.calculate' then
   if c.status<>'authorized' or dispatch_status not in ('delivered','delivered_with_exceptions') then raise exception 'completed dispatch and authorized contract required'; end if;
   if jsonb_typeof(coalesce(p->'adjustments','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'adjustments','[]'::jsonb))>50 then raise exception 'invalid adjustments'; end if;
   qty:=private.transport_quantity(org,c.dispatch_id,c.stop_id,c.rate_unit,c.quantity_basis,true);
   base:=round(qty*c.unit_rate,2);
   for adj in select value from jsonb_array_elements(coalesce(p->'adjustments','[]'::jsonb)) loop
    if (adj->>'amount') is null or (adj->>'amount') !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid adjustment amount'; end if;
    adjustment:=(adj->>'amount')::numeric;
    if ((adj->>'concept') in ('discount','damage') and adjustment>=0) or ((adj->>'concept') in ('loading','toll','waiting','extra_service') and adjustment<=0) then raise exception 'invalid adjustment direction'; end if;
    insert into public.transport_adjustments(organization_id,contract_id,concept,amount,reason,created_by) values(org,cid,adj->>'concept',adjustment,trim(adj->>'reason'),actor);
    total_adj:=total_adj+adjustment;
   end loop;
   if base+total_adj<0 then raise exception 'negative settlement'; end if;
   update public.transport_contracts set status='settlement_draft',final_quantity=qty,base_amount=base,adjustment_total=total_adj,final_amount=base+total_adj,calculated_by=actor,calculated_at=now() where organization_id=org and id=cid;
  elsif act='transport.approve' then
   if c.status<>'settlement_draft' then raise exception 'settlement draft required'; end if;
   if c.calculated_by=actor then raise exception 'independent approval required' using errcode='42501'; end if;
   update public.transport_contracts set status='settled',approved_by=actor,approved_at=now() where organization_id=org and id=cid;
  elsif act='transport.cancel' then
   if c.status not in ('draft','authorized') or net<>0 or (c.status='authorized' and dispatch_status<>'cancelled') or length(trim(coalesce(p->>'reason','')))<3 then raise exception 'cancellation requires draft or cancelled dispatch, no outstanding advance, and reason'; end if;
   update public.transport_contracts set status='cancelled',cancelled_by=actor,cancelled_at=now(),cancel_reason=trim(p->>'reason') where organization_id=org and id=cid;
  else
   if (p->>'amount') is null or (p->>'amount') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid payment amount'; end if;
   amt:=(p->>'amount')::numeric;
   if amt<=0 then raise exception 'invalid payment amount'; end if;
   if act='transport.advance' then
    if c.status<>'authorized' or dispatch_status='cancelled' or net+amt>c.estimated_amount then raise exception 'advance exceeds authorized balance'; end if;
    cash_kind:='advance';
   elsif act='transport.pay' then
    if c.status<>'settled' or net+amt>c.final_amount then raise exception 'payment exceeds approved balance'; end if;
    cash_kind:='payment';
   else
    if (c.status='settled' and amt<=net-c.final_amount) or (c.status='authorized' and dispatch_status='cancelled' and amt<=net) then cash_kind:='refund';
    else raise exception 'refund exceeds recoverable amount'; end if;
   end if;
   if (p->>'business_date')::date>(now() at time zone (select timezone from public.organizations where id=org))::date then raise exception 'payment date cannot be in the future'; end if;
   insert into public.transport_cash_entries(organization_id,contract_id,kind,amount,method,external_reference,business_date,notes,created_by)
   values(org,cid,cash_kind,amt,p->>'method',upper(trim(p->>'external_reference')),(p->>'business_date')::date,nullif(trim(p->>'notes'),''),actor);
  end if;
  result:=jsonb_build_object('id',cid);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $function$
;

CREATE OR REPLACE FUNCTION private.fiscal_execution_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; result jsonb; rid uuid; eid uuid; today date; day date; curr char(3);
 candidate record; obligation public.fiscal_obligations%rowtype; account public.cash_accounts%rowtype; authority uuid; amount_value numeric; due numeric; available numeric; note text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('fiscal.create','fiscal.approve','fiscal.reject','fiscal.remit') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16384 then raise exception 'invalid fiscal execution command' using errcode='22023';end if;
 select currency_code,(now() at time zone timezone)::date into curr,today from public.organizations where id=org for update;
 if not found or curr<>'COP' then raise exception 'COP organization required';end if;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='fiscal.create' then
  select * into strict candidate from public.fiscal_deduction_candidates c where c.organization_id=org and c.assessment_id=(p->>'assessment_id')::uuid;
  if candidate.readiness<>'ready' then raise exception 'fiscal deduction prerequisites not met: %',candidate.readiness;end if;
  authority:=(p->>'authority_party_id')::uuid;day:=(p->>'business_date')::date;
  if day is null or day<candidate.business_date or day>today then raise exception 'invalid fiscal recognition date';end if;
  if not exists(select 1 from public.parties where organization_id=org and id=authority and active and person_type='legal' and id<>candidate.supplier_id) then raise exception 'invalid collection authority';end if;
  if not exists(select 1 from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day)::date and status='open') then raise exception 'accounting period is not open';end if;
  perform private.ledger_rule(org,candidate.tax_kind||'_ap');
  insert into public.fiscal_obligations(organization_id,assessment_id,settlement_id,authority_party_id,tax_kind,jurisdiction,amount,currency_code,business_date,due_date,evidence_reference,created_by)
  values(org,candidate.assessment_id,candidate.settlement_id,authority,candidate.tax_kind,candidate.jurisdiction,candidate.amount,curr,day,(p->>'due_date')::date,trim(p->>'evidence_reference'),actor) returning id into rid;
 elsif act in ('fiscal.approve','fiscal.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict obligation from public.fiscal_obligations where organization_id=org and id=rid and status='draft';
  if obligation.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  note:=nullif(trim(p->>'reason'),'');
  if act='fiscal.reject' then
   if length(coalesce(note,''))<3 then raise exception 'rejection reason required';end if;
  else
   perform 1 from public.producer_settlements where organization_id=org and id=obligation.settlement_id and status='approved' for update;
   if not found then raise exception 'approved settlement required';end if;
   select b.amount_due into strict due from public.producer_balances b where b.organization_id=org and b.settlement_id=obligation.settlement_id;
   if obligation.amount>due then raise exception 'fiscal deduction exceeds producer balance';end if;
   if not exists(select 1 from public.ledger_periods where organization_id=org and month_start=date_trunc('month',obligation.business_date)::date and status='open') then raise exception 'accounting period is not open';end if;
  end if;
  update public.fiscal_obligations set status=case when act='fiscal.approve' then 'approved' else 'rejected' end,reviewed_by=actor,reviewed_at=now(),review_note=note where organization_id=org and id=rid;
 else
  select * into strict obligation from public.fiscal_obligations where organization_id=org and id=(p->>'obligation_id')::uuid and status='approved';
  if not exists(select 1 from public.ledger_vouchers v where v.organization_id=org and v.source_kind='fiscal_obligation' and v.source_id=obligation.id and v.status='posted') then raise exception 'fiscal obligation must be posted first';end if;
  select * into strict account from public.cash_accounts where organization_id=org and id=(p->>'account_id')::uuid and active and currency_code=curr;
  amount_value:=private.treasury_amount(p->>'amount');day:=(p->>'business_date')::date;
  if day is null or day<obligation.business_date or day>today then raise exception 'invalid fiscal payment date';end if;
  if not exists(select 1 from public.ledger_periods where organization_id=org and month_start=date_trunc('month',day)::date and status='open') then raise exception 'accounting period is not open';end if;
  if not exists(select 1 from public.ledger_cash_maps where organization_id=org and cash_account_id=account.id) then raise exception 'missing cash ledger mapping';end if;
  select b.amount_due into strict due from public.fiscal_obligation_balances b where b.organization_id=org and b.obligation_id=obligation.id;
  if amount_value>due then raise exception 'remittance exceeds fiscal balance';end if;
  select b.balance into strict available from public.cash_account_balances b where b.organization_id=org and b.account_id=account.id;
  if amount_value>available then raise exception 'insufficient cash account balance';end if;
  insert into public.treasury_events(organization_id,kind,currency_code,amount,business_date,external_reference,notes,created_by)
  values(org,'fiscal_remittance',curr,amount_value,day,upper(trim(p->>'external_reference')),trim(p->>'evidence_reference'),actor) returning id into eid;
  insert into public.cash_movements(organization_id,event_id,account_id,direction,amount) values(org,eid,account.id,'out',amount_value);
  insert into public.fiscal_remittances(organization_id,obligation_id,event_id,amount,evidence_reference,created_by)
  values(org,obligation.id,eid,amount_value,trim(p->>'evidence_reference'),actor) returning id into rid;
 end if;
 result:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);return result;
end $function$
;

CREATE OR REPLACE FUNCTION private.producer_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; answer jsonb; rid uuid; purchase uuid; purchase_row public.purchase_orders%rowtype;
 terms public.producer_terms%rowtype; v public.commercial_valuations%rowtype; settlement public.producer_settlements%rowtype;
 lot public.stock_lots%rowtype; item public.dispatch_items%rowtype; pl public.purchase_lines%rowtype; sl public.sale_lines%rowtype;
 line_type text; line_id uuid; pricing text; order_status text; order_currency char(3); unit_value numeric; valuation uuid; src jsonb; adj jsonb;
 qty numeric; unit_name text; gross numeric; comm numeric; total_gross numeric:=0; total_comm numeric:=0; total_adj numeric:=0; amount numeric; paid numeric;
 commission_kind text; commission_unit text; commission_rate numeric; review_state text; review_note text; today date;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501'; end if;
 if req is null or act is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>131072 then raise exception 'invalid command' using errcode='22023'; end if;
 if act not in ('valuation.propose','valuation.approve','valuation.reject','terms.propose','terms.approve','terms.reject','producer.create','producer.approve','producer.reject','producer.pay') then raise exception 'unsupported producer command' using errcode='22023'; end if;
 perform 1 from public.organizations where id=org for update;
 if not found then raise exception 'not authorized' using errcode='42501'; end if;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505'; end if;
  return prior.result;
 end if;
 select (now() at time zone timezone)::date into today from public.organizations where id=org;
 if act='valuation.propose' then
  line_type:=p->>'line_type';line_id:=(p->>'line_id')::uuid;unit_value:=private.valid_price(p->>'unit_price');
  if line_type='purchase' then
   select o.pricing,o.status into strict pricing,order_status from public.purchase_lines l join public.purchase_orders o on o.organization_id=l.organization_id and o.id=l.purchase_id where l.organization_id=org and l.id=line_id and o.modality='direct';
  elsif line_type='sale' then
   select o.pricing,o.status into strict pricing,order_status from public.sale_lines l join public.sale_orders o on o.organization_id=l.organization_id and o.id=l.sale_id where l.organization_id=org and l.id=line_id;
  else raise exception 'invalid valuation source'; end if;
  if pricing<>'open' or order_status='cancelled' or unit_value is null then raise exception 'open noncancelled line and final price required'; end if;
  insert into public.commercial_valuations(organization_id,purchase_line_id,sale_line_id,unit_price,reason,created_by) values(org,case when line_type='purchase' then line_id end,case when line_type='sale' then line_id end,unit_value,trim(p->>'reason'),actor) returning id into rid;
 elsif act in ('valuation.approve','valuation.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict v from public.commercial_valuations where organization_id=org and id=rid for update;
  if v.status<>'proposed' then raise exception 'valuation not pending'; end if;
  if v.created_by=actor then raise exception 'independent review required' using errcode='42501'; end if;
  review_state:=case when act='valuation.approve' then 'approved' else 'rejected' end;
  review_note:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' and length(coalesce(review_note,''))<3 then raise exception 'rejection reason required'; end if;
  if review_state='approved' then
   if v.purchase_line_id is not null then select o.status into strict order_status from public.purchase_lines l join public.purchase_orders o on o.organization_id=l.organization_id and o.id=l.purchase_id where l.organization_id=org and l.id=v.purchase_line_id;
   else select o.status into strict order_status from public.sale_lines l join public.sale_orders o on o.organization_id=l.organization_id and o.id=l.sale_id where l.organization_id=org and l.id=v.sale_line_id;end if;
   if order_status='cancelled' then raise exception 'cancelled order'; end if;
  end if;
  update public.commercial_valuations set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=review_note where organization_id=org and id=rid;
 elsif act='terms.propose' then
  purchase:=(p->>'purchase_id')::uuid;
  select * into strict purchase_row from public.purchase_orders where organization_id=org and id=purchase;
  if purchase_row.modality='direct' or purchase_row.status='cancelled' then raise exception 'consignment or commission purchase required'; end if;
  commission_kind:=p->>'commission_kind';commission_rate:=private.valid_price(p->>'commission_rate');commission_unit:=p->>'commission_unit';
  if commission_kind='per_unit' and exists(select 1 from public.purchase_lines l join public.presentations ps on ps.organization_id=l.organization_id and ps.id=l.presentation_id where l.organization_id=org and l.purchase_id=purchase and ps.unit is distinct from commission_unit) then raise exception 'per-unit commission requires homogeneous presentation units'; end if;
  insert into public.producer_terms(organization_id,purchase_id,commission_kind,commission_rate,commission_unit,reason,created_by) values(org,purchase,commission_kind,commission_rate,commission_unit,trim(p->>'reason'),actor) returning id into rid;
 elsif act in ('terms.approve','terms.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict terms from public.producer_terms where organization_id=org and id=rid for update;
  if terms.status<>'proposed' then raise exception 'terms not pending'; end if;
  if terms.created_by=actor then raise exception 'independent review required' using errcode='42501'; end if;
  review_state:=case when act='terms.approve' then 'approved' else 'rejected' end;
  review_note:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' and length(coalesce(review_note,''))<3 then raise exception 'rejection reason required'; end if;
  if review_state='approved' and exists(select 1 from public.purchase_orders where organization_id=org and id=terms.purchase_id and status='cancelled') then raise exception 'cancelled order'; end if;
  update public.producer_terms set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=review_note where organization_id=org and id=rid;
 elsif act='producer.create' then
  purchase:=(p->>'purchase_id')::uuid;
  select * into strict purchase_row from public.purchase_orders where organization_id=org and id=purchase;
  if purchase_row.status='cancelled' then raise exception 'cancelled order'; end if;
  if (p->>'business_date')::date>today or (p->>'business_date')::date<purchase_row.business_date then raise exception 'invalid settlement date'; end if;
  if jsonb_typeof(p->'sources') is distinct from 'array' or jsonb_array_length(p->'sources') not between 1 and 200 then raise exception '1 to 200 settlement sources required'; end if;
  if purchase_row.modality<>'direct' then select * into strict terms from public.producer_terms where organization_id=org and purchase_id=purchase and status='approved'; end if;
  insert into public.producer_settlements(organization_id,purchase_id,supplier_id,terms_id,modality,currency_code,business_date,reference,created_by)
  values(org,purchase,purchase_row.supplier_id,terms.id,purchase_row.modality,purchase_row.currency_code,(p->>'business_date')::date,nullif(trim(p->>'reference'),''),actor) returning id into rid;
  for src in select value from jsonb_array_elements(p->'sources') loop
   valuation:=null;unit_value:=null;comm:=0;
   if purchase_row.modality='direct' then
    if src->>'dispatch_item_id' is not null then raise exception 'direct purchase requires receipt lot'; end if;
    select * into strict lot from public.stock_lots where organization_id=org and id=(src->>'lot_id')::uuid;
    select * into strict pl from public.purchase_lines where organization_id=org and id=lot.purchase_line_id and purchase_id=purchase;
    qty:=lot.received_qty;
    if purchase_row.pricing='fixed' then unit_value:=pl.unit_price;else select id,unit_price into strict valuation,unit_value from public.commercial_valuations where organization_id=org and purchase_line_id=pl.id and status='approved';end if;
    select unit into strict unit_name from public.presentations where organization_id=org and id=lot.presentation_id;
    item.id:=null;
   else
    if src->>'lot_id' is not null then raise exception 'consignment requires accepted delivery'; end if;
    select * into strict item from public.dispatch_items where organization_id=org and id=(src->>'dispatch_item_id')::uuid;
    select * into strict lot from public.stock_lots where organization_id=org and id=item.lot_id;
    select * into strict pl from public.purchase_lines where organization_id=org and id=lot.purchase_line_id and purchase_id=purchase;
    select dr.accepted_qty into strict qty from public.delivery_results dr join public.dispatches d on d.organization_id=dr.organization_id and d.id=dr.dispatch_id where dr.organization_id=org and dr.item_id=item.id and d.status in ('delivered','delivered_with_exceptions');
    if qty<=0 then raise exception 'no accepted quantity to settle';end if;
    select * into strict sl from public.sale_lines where organization_id=org and id=item.sale_line_id;
    select so.pricing,so.currency_code into strict pricing,order_currency from public.sale_orders so where so.organization_id=org and so.id=sl.sale_id;
    if order_currency<>purchase_row.currency_code then raise exception 'currency mismatch'; end if;
    if pricing='fixed' then unit_value:=sl.unit_price;else select id,unit_price into strict valuation,unit_value from public.commercial_valuations where organization_id=org and sale_line_id=sl.id and status='approved';end if;
    select unit into strict unit_name from public.presentations where organization_id=org and id=item.presentation_id;
   end if;
   if unit_value is null then raise exception 'approved valuation required'; end if;
   gross:=round(qty*unit_value,2);
   if purchase_row.modality<>'direct' then
    if terms.commission_kind='percent' then comm:=round(gross*terms.commission_rate/100,2);
    elsif terms.commission_kind='per_unit' then
     if unit_name is distinct from terms.commission_unit then raise exception 'commission unit mismatch';end if;
     comm:=round(qty*terms.commission_rate,2);
    end if;
   end if;
   if comm>gross then raise exception 'commission exceeds gross amount';end if;
   insert into public.producer_settlement_lines(organization_id,settlement_id,lot_id,dispatch_item_id,valuation_id,source_kind,quantity,unit,unit_price,commission_amount)
   values(org,rid,lot.id,item.id,valuation,case when purchase_row.modality='direct' then 'receipt' else 'accepted_delivery' end,qty,unit_name,unit_value,comm);
   total_gross:=total_gross+gross;total_comm:=total_comm+comm;
  end loop;
  if jsonb_typeof(coalesce(p->'adjustments','[]'::jsonb)) is distinct from 'array' or jsonb_array_length(coalesce(p->'adjustments','[]'::jsonb))>50 then raise exception 'invalid adjustments';end if;
  for adj in select value from jsonb_array_elements(coalesce(p->'adjustments','[]'::jsonb)) loop
   if (adj->>'amount') is null or (adj->>'amount') !~ '^-?[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid adjustment amount'; end if;
   amount:=(adj->>'amount')::numeric;
   insert into public.producer_settlement_adjustments(organization_id,settlement_id,concept,amount,reason,created_by) values(org,rid,adj->>'concept',amount,trim(adj->>'reason'),actor);
   total_adj:=total_adj+amount;
  end loop;
  if total_gross-total_comm+total_adj<0 then raise exception 'negative producer settlement'; end if;
  update public.producer_settlements set gross_amount=total_gross,commission_amount=total_comm,adjustments_amount=total_adj where organization_id=org and id=rid;
 elsif act in ('producer.approve','producer.reject') then
  rid:=(p->>'id')::uuid;
  select * into strict settlement from public.producer_settlements where organization_id=org and id=rid for update;
  if settlement.status<>'draft' then raise exception 'settlement not pending';end if;
  if settlement.created_by=actor then raise exception 'independent review required' using errcode='42501';end if;
  review_state:=case when act='producer.approve' then 'approved' else 'rejected' end;
  review_note:=nullif(trim(p->>'reason'),'');
  if review_state='rejected' then
   if length(coalesce(review_note,''))<3 then raise exception 'rejection reason required';end if;
   update public.producer_settlement_lines set released=true where organization_id=org and settlement_id=rid;
  end if;
  update public.producer_settlements set status=review_state,reviewed_by=actor,reviewed_at=now(),review_reason=review_note where organization_id=org and id=rid;
 else
  rid:=(p->>'id')::uuid;
  select * into strict settlement from public.producer_settlements where organization_id=org and id=rid for update;
  if settlement.status<>'approved' then raise exception 'approved settlement required';end if;
  if (p->>'amount') is null or (p->>'amount') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then raise exception 'invalid payment amount';end if;
  amount:=(p->>'amount')::numeric;
  select coalesce(sum(e.amount),0) into paid from public.producer_payments e where e.organization_id=org and e.settlement_id=rid;
  if amount<=0 or amount+paid>settlement.net_amount then raise exception 'payment exceeds approved balance';end if;
  if (p->>'business_date')::date>today or (p->>'business_date')::date<settlement.business_date then raise exception 'invalid payment date';end if;
  insert into public.producer_payments(organization_id,settlement_id,amount,method,external_reference,business_date,notes,created_by) values(org,rid,amount,p->>'method',upper(trim(p->>'external_reference')),(p->>'business_date')::date,nullif(trim(p->>'notes'),''),actor);
 end if;
 answer:=jsonb_build_object('id',rid);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $function$
;

CREATE OR REPLACE FUNCTION private.tax_command(org uuid, req uuid, act text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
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
end $function$
;

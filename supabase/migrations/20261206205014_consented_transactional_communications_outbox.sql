create table public.communication_consents(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,party_id uuid not null,
 channel text not null check(channel in ('whatsapp','email')),
 address text not null check(length(address) between 5 and 254),
 purpose text not null check(purpose in ('logistics','settlements')),
 status text not null check(status in ('granted','revoked')),
 evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 revision integer not null default 1 check(revision>0),changed_by uuid not null references auth.users(id),changed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,party_id,channel,purpose),foreign key(organization_id,party_id) references public.parties(organization_id,id),
 check((channel='whatsapp' and address~'^\+[1-9][0-9]{7,14}$') or (channel='email' and address~'^[A-Za-z0-9.!#$%&''*+/=?^_\x60{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$'))
);
create index communication_consent_actor on public.communication_consents(changed_by);
create table public.communication_templates(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 event_kind text not null check(event_kind in ('dispatch_reserved','dispatch_departed','dispatch_completed','producer_approved','transport_settled')),
 channel text not null check(channel in ('whatsapp','email')),language_code text not null default 'es' check(language_code~'^[a-z]{2}(_[A-Z]{2})?$'),
 provider_name text not null check(provider_name~'^[a-z0-9_]{3,100}$'),
 body text not null check(length(body) between 5 and 1024),
 approval_reference text not null check(length(trim(approval_reference)) between 5 and 300),
 status text not null default 'draft' check(status in ('draft','approved','rejected','retired')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 retired_by uuid references auth.users(id),retired_at timestamptz,retire_note text,
 unique(organization_id,id),check(reviewed_by is null or reviewed_by<>created_by),
 check((status='draft')=(reviewed_by is null and reviewed_at is null and review_note is null)),
 check((status='retired')=(retired_by is not null and retired_at is not null and retire_note is not null))
);
create unique index communication_template_active on public.communication_templates(organization_id,event_kind,channel) where status in ('draft','approved');
create index communication_template_actor on public.communication_templates(created_by);
create index communication_template_reviewer on public.communication_templates(reviewed_by);
create index communication_template_retired on public.communication_templates(retired_by);
create table public.communication_outbox(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,party_id uuid not null,consent_id uuid not null,consent_revision integer not null,
 template_id uuid not null,channel text not null check(channel in ('whatsapp','email')),
 event_kind text not null,source_id uuid not null,event_version text not null,
 recipient_address text not null,rendered_body text not null,template_snapshot jsonb not null,parameters jsonb not null check(jsonb_typeof(parameters)='array'),
 status text not null default 'draft' check(status in ('draft','ready','cancelled','manual_dispatched','accepted','delivered','read','failed','uncertain')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(organization_id,event_kind,source_id,event_version,party_id,channel),
 foreign key(organization_id,party_id) references public.parties(organization_id,id),
 foreign key(organization_id,consent_id) references public.communication_consents(organization_id,id),
 foreign key(organization_id,template_id) references public.communication_templates(organization_id,id),
 check(reviewed_by is null or reviewed_by<>created_by),
 check(status not in ('ready','manual_dispatched','accepted','delivered','read','failed','uncertain') or reviewed_by is not null)
);
create index communication_outbox_consent on public.communication_outbox(organization_id,consent_id);
create index communication_outbox_template on public.communication_outbox(organization_id,template_id);
create index communication_outbox_party on public.communication_outbox(organization_id,party_id);
create index communication_outbox_actor on public.communication_outbox(created_by);
create index communication_outbox_reviewer on public.communication_outbox(reviewed_by);
create index communication_outbox_queue on public.communication_outbox(organization_id,status,created_at);
create table public.communication_events(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,message_id uuid not null,
 event_kind text not null check(event_kind in ('cancelled','manual_dispatched','accepted','delivered','read','failed','uncertain')),
 origin text not null check(origin in ('operator','external_evidence','adapter')),
 external_reference text,evidence_reference text not null check(length(trim(evidence_reference)) between 5 and 300),
 occurred_at timestamptz not null default clock_timestamp(),created_by uuid not null references auth.users(id),
 foreign key(organization_id,message_id) references public.communication_outbox(organization_id,id)
);
create index communication_event_message on public.communication_events(organization_id,message_id);
create index communication_event_actor on public.communication_events(created_by);
do $$declare t text;begin
 foreach t in array array['communication_consents','communication_templates','communication_outbox','communication_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy communication_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''accountant'']))',t);
 execute format('create trigger communication_audit after insert or update on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create function private.communication_source(org uuid,kind text,source uuid,party uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d public.dispatches%rowtype;s public.producer_settlements%rowtype;c public.transport_contracts%rowtype;company text;ref text;version_value text;event_date date;recipient text;purpose_value text;
begin
 select name into strict company from public.organizations where id=org;
 select display_name into strict recipient from public.parties where organization_id=org and id=party and active;
 if kind in ('dispatch_reserved','dispatch_departed','dispatch_completed') then
  select * into strict d from public.dispatches where organization_id=org and id=source;
  if not (party=d.driver_id or exists(select 1 from public.dispatch_stops where organization_id=org and dispatch_id=d.id and customer_id=party)) then raise exception 'recipient not related to dispatch' using errcode='22023';end if;
  if (kind='dispatch_reserved' and d.status<>'reserved') or (kind='dispatch_departed' and d.status<>'in_transit') or (kind='dispatch_completed' and d.status not in ('delivered','delivered_with_exceptions')) then raise exception 'communication source state changed' using errcode='22023';end if;
  -- Only send an operation-level reference, not other customers' addresses, prices or personal data.
  ref:=coalesce(nullif(d.reference,''),d.id::text);version_value:=d.schedule_revision::text||':'||d.status;event_date:=d.scheduled_date;purpose_value:='logistics';
 elsif kind='producer_approved' then
  select * into strict s from public.producer_settlements where organization_id=org and id=source and supplier_id=party and status='approved';
  ref:=coalesce(nullif(s.reference,''),s.id::text);version_value:='approved';event_date:=s.business_date;purpose_value:='settlements';
 elsif kind='transport_settled' then
  select * into strict c from public.transport_contracts where organization_id=org and id=source and beneficiary_id=party and status='settled';
  ref:=c.id::text;version_value:='settled';event_date:=(c.approved_at at time zone 'America/Bogota')::date;purpose_value:='settlements';
 else raise exception 'unsupported communication source' using errcode='22023';end if;
 if event_date is null then raise exception 'communication event date missing' using errcode='22023';end if;
 return jsonb_build_object('version',version_value,'purpose',purpose_value,'parameters',jsonb_build_array(left(recipient,100),left(company,100),left(ref,120),event_date::text));
end $$;
revoke all on function private.communication_source(uuid,text,uuid,uuid) from public,anon,authenticated;
create function private.communication_render(body_value text,params jsonb) returns text language plpgsql immutable security invoker set search_path='' as $$
declare output text;pos integer:=0;k int;token text;part text;clean text;
begin
 if jsonb_typeof(params) is distinct from 'array' or jsonb_array_length(params)<>4 then raise exception 'invalid communication parameters' using errcode='22023';end if;
 -- Strict positional placeholders in order, once each. Render from the original text, never from substituted parameters.
 clean:=body_value;output:='';
 for k in 1..4 loop
  token:='{{'||k||'}}';pos:=strpos(clean,token);
  if pos=0 then raise exception 'template requires ordered placeholders 1 through 4' using errcode='22023';end if;
  part:=left(clean,pos-1);
  if part~'[{}]' then raise exception 'invalid template placeholder' using errcode='22023';end if;
  output:=output||part||regexp_replace(params->>(k-1),'[[:cntrl:]]',' ','g');
  clean:=substr(clean,pos+length(token));
 end loop;
 if clean~'[{}]' then raise exception 'invalid template placeholder' using errcode='22023';end if;
 output:=output||clean;
 if length(output)>2048 then raise exception 'rendered communication too long' using errcode='22023';end if;
 return output;
end $$;
revoke all on function private.communication_render(text,jsonb) from public,anon,authenticated;
create function private.communication_ready(org uuid,message_id uuid) returns public.communication_outbox language plpgsql stable security invoker set search_path='' as $$
declare q public.communication_outbox%rowtype;c public.communication_consents%rowtype;t public.communication_templates%rowtype;src jsonb;
begin
 select * into strict q from public.communication_outbox where organization_id=org and id=message_id;
 select * into strict c from public.communication_consents where organization_id=org and id=q.consent_id;
 select * into strict t from public.communication_templates where organization_id=org and id=q.template_id;
 if c.status<>'granted' or c.revision<>q.consent_revision or c.address<>q.recipient_address then raise exception 'communication consent changed or revoked' using errcode='22023';end if;
 if t.status<>'approved' then raise exception 'communication template not approved' using errcode='22023';end if;
 src:=private.communication_source(org,q.event_kind,q.source_id,q.party_id);
 if src->>'version'<>q.event_version or src->'parameters' is distinct from q.parameters then raise exception 'communication source state changed' using errcode='22023';end if;
 return q;
end $$;
revoke all on function private.communication_ready(uuid,uuid) from public,anon,authenticated;
create function private.communication_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;c public.communication_consents%rowtype;t public.communication_templates%rowtype;q public.communication_outbox%rowtype;rid uuid;party uuid;src jsonb;address_value text;channel_value text;purpose_value text;kind_value text;status_value text;note_value text;expected int;answer jsonb;ref text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('communication.consent','communication.template','communication.template_review','communication.template_retire','communication.prepare','communication.review','communication.cancel','communication.manual','communication.external_status') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>12000 then raise exception 'invalid communication command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act in ('communication.consent','communication.template','communication.template_review','communication.template_retire','communication.review','communication.manual','communication.external_status') then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='communication.consent' then
  if (p-array['party_id','channel','purpose','address','status','evidence_reference','revision'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' then raise exception 'invalid consent request' using errcode='22023';end if;
  party:=(p->>'party_id')::uuid;channel_value:=p->>'channel';purpose_value:=p->>'purpose';status_value:=p->>'status';address_value:=trim(p->>'address');expected:=(p->>'revision')::int;
  select * into c from public.communication_consents where organization_id=org and party_id=party and channel=channel_value and purpose=purpose_value;
  if expected<>coalesce(c.revision,0) then raise exception 'communication consent revision changed' using errcode='22023';end if;
  if status_value='granted' then
   if not exists(select 1 from public.parties x where x.organization_id=org and x.id=party and x.active and (case when channel_value='whatsapp' then x.phone else x.email end)=address_value) then raise exception 'consent address must match active party contact' using errcode='22023';end if;
  elsif status_value='revoked' then
   if c.id is null or address_value is distinct from c.address then raise exception 'existing consent required for revocation' using errcode='22023';end if;
  else raise exception 'invalid consent status' using errcode='22023';end if;
  insert into public.communication_consents(organization_id,party_id,channel,purpose,address,status,evidence_reference,changed_by) values(org,party,channel_value,purpose_value,address_value,status_value,private.catalog_text(p->>'evidence_reference',300,true),actor)
  on conflict(organization_id,party_id,channel,purpose) do update set address=excluded.address,status=excluded.status,evidence_reference=excluded.evidence_reference,revision=communication_consents.revision+1,changed_by=actor,changed_at=clock_timestamp() returning id into rid;
  with affected as (update public.communication_outbox set status='cancelled' where organization_id=org and consent_id=rid and status in ('draft','ready') returning id)
  insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) select org,id,'cancelled','operator','Cambio de consentimiento: revisión nueva',actor from affected;
 elsif act='communication.template' then
  if (p-array['event_kind','channel','language_code','provider_name','body','approval_reference'])<>'{}'::jsonb then raise exception 'invalid template fields' using errcode='22023';end if;
  perform private.communication_render(p->>'body','["DESTINATARIO","EMPRESA","REFERENCIA","FECHA"]');
  insert into public.communication_templates(organization_id,event_kind,channel,language_code,provider_name,body,approval_reference,created_by) values(org,p->>'event_kind',p->>'channel',p->>'language_code',p->>'provider_name',p->>'body',private.catalog_text(p->>'approval_reference',300,true),actor) returning id into rid;
 elsif act in ('communication.template_review','communication.template_retire') then
  if (p-array['id','decision','note'])<>'{}'::jsonb then raise exception 'invalid template decision' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict t from public.communication_templates where organization_id=org and id=rid;
  note_value:=private.catalog_text(p->>'note',500,true);
  if act='communication.template_review' then
   if t.status<>'draft' or coalesce(p->>'decision','') not in ('approved','rejected') then raise exception 'invalid template decision' using errcode='22023';end if;
   if t.created_by=actor then raise exception 'independent communication review required' using errcode='42501';end if;
   update public.communication_templates set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
  else
   if t.status<>'approved' then raise exception 'approved template required' using errcode='22023';end if;
   update public.communication_templates set status='retired',retired_by=actor,retired_at=clock_timestamp(),retire_note=note_value where id=rid;
   with affected as (update public.communication_outbox set status='cancelled' where organization_id=org and template_id=rid and status in ('draft','ready') returning id)
   insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) select org,id,'cancelled','operator','Plantilla retirada',actor from affected;
  end if;
 elsif act='communication.prepare' then
  if (p-array['event_kind','source_id','party_id','channel'])<>'{}'::jsonb then raise exception 'invalid communication preparation' using errcode='22023';end if;
  party:=(p->>'party_id')::uuid;kind_value:=p->>'event_kind';channel_value:=p->>'channel';src:=private.communication_source(org,kind_value,(p->>'source_id')::uuid,party);
  select * into strict c from public.communication_consents where organization_id=org and party_id=party and channel=channel_value and purpose=src->>'purpose' and status='granted';
  if not exists(select 1 from public.parties x where x.organization_id=org and x.id=party and x.active and (case when channel_value='whatsapp' then x.phone else x.email end)=c.address) then raise exception 'communication contact changed' using errcode='22023';end if;
  select * into strict t from public.communication_templates where organization_id=org and event_kind=kind_value and channel=channel_value and status='approved';
  insert into public.communication_outbox(organization_id,party_id,consent_id,consent_revision,template_id,channel,event_kind,source_id,event_version,recipient_address,rendered_body,template_snapshot,parameters,created_by) values(org,party,c.id,c.revision,t.id,channel_value,kind_value,(p->>'source_id')::uuid,src->>'version',c.address,private.communication_render(t.body,src->'parameters'),jsonb_build_object('provider_name',t.provider_name,'language_code',t.language_code,'body',t.body,'approval_reference',t.approval_reference),src->'parameters',actor) returning id into rid;
 else
  if (p-array['id','decision','note','external_reference','status'])<>'{}'::jsonb then raise exception 'invalid communication transition' using errcode='22023';end if;
  rid:=(p->>'id')::uuid;select * into strict q from public.communication_outbox where organization_id=org and id=rid;
  note_value:=private.catalog_text(p->>'note',300,true);
  if act='communication.review' then
   if q.status<>'draft' or coalesce(p->>'decision','') not in ('ready','cancelled') then raise exception 'invalid communication review' using errcode='22023';end if;
   if q.created_by=actor then raise exception 'independent communication review required' using errcode='42501';end if;
   if p->>'decision'='ready' then perform private.communication_ready(org,rid);end if;
   update public.communication_outbox set status=p->>'decision',reviewed_by=actor,reviewed_at=clock_timestamp(),review_note=note_value where id=rid;
   if p->>'decision'='cancelled' then insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) values(org,rid,'cancelled','operator',note_value,actor);end if;
  elsif act='communication.cancel' then
   if q.status not in ('draft','ready') then raise exception 'communication cannot be cancelled' using errcode='22023';end if;
   update public.communication_outbox set status='cancelled' where id=rid;
   insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) values(org,rid,'cancelled','operator',note_value,actor);
  elsif act='communication.manual' then
   if q.status<>'ready' then raise exception 'reviewed communication required' using errcode='22023';end if;
   perform private.communication_ready(org,rid);
   update public.communication_outbox set status='manual_dispatched' where id=rid;
   insert into public.communication_events(organization_id,message_id,event_kind,origin,external_reference,evidence_reference,created_by) values(org,rid,'manual_dispatched','operator',nullif(trim(p->>'external_reference'),''),note_value,actor);
  else
   status_value:=p->>'status';ref:=private.catalog_text(p->>'external_reference',200,true);
   if not ((q.status in ('manual_dispatched','uncertain') and status_value in ('accepted','delivered','read','failed')) or (q.status='accepted' and status_value in ('delivered','read','failed')) or (q.status='delivered' and status_value='read')) then raise exception 'invalid external communication status transition' using errcode='22023';end if;
   update public.communication_outbox set status=status_value where id=rid;
   insert into public.communication_events(organization_id,message_id,event_kind,origin,external_reference,evidence_reference,created_by) values(org,rid,status_value,'external_evidence',ref,note_value,actor);
  end if;
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.communication_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.communication_command(uuid,uuid,text,jsonb) to authenticated;
create function public.communication_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.communication_command(org,req,act,p)$$;
revoke all on function public.communication_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.communication_command(uuid,uuid,text,jsonb) to authenticated;

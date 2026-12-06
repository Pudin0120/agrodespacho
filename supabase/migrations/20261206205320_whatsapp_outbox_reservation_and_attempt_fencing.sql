alter table public.communication_outbox add column provider_message_id text check(provider_message_id~'^wamid\.[A-Za-z0-9_+/=.-]{5,240}$');
create unique index communication_provider_message on public.communication_outbox(provider_message_id) where provider_message_id is not null;
alter table public.communication_outbox add column retry_after timestamptz;
create table public.communication_attempts(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,message_id uuid not null,
 request_id uuid not null,actor_id uuid not null references auth.users(id),
 attempt_no integer not null check(attempt_no between 1 and 3),state text not null default 'reserved' check(state in ('reserved','accepted','retryable','not_sent','uncertain')),
 reason text check(reason is null or reason in ('invalid_contract','rate_limited','provider_rejected','remote_response','invalid_response','transport_error','reservation_expired')),
 provider_id text check(provider_id is null or provider_id~'^wamid\.[A-Za-z0-9_+/=.-]{5,240}$'),
 reserved_at timestamptz not null default clock_timestamp(),completed_at timestamptz,
 unique(organization_id,request_id),unique(organization_id,message_id,attempt_no),
 foreign key(organization_id,message_id) references public.communication_outbox(organization_id,id),
 check((state='reserved')=(completed_at is null)),check((state='accepted')=(provider_id is not null))
);
create index communication_attempt_actor on public.communication_attempts(actor_id);
alter table public.communication_attempts enable row level security;
revoke all on public.communication_attempts from public,anon,authenticated;
grant select on public.communication_attempts to authenticated;
create policy communication_attempt_read on public.communication_attempts for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger communication_attempt_audit after insert or update on public.communication_attempts for each row execute function private.audit_change();
-- Service role only. The web route verifies the actual operator session before providing actor.
create function public.communication_reserve_whatsapp(org uuid,actor uuid,message_key uuid,req uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.communication_outbox%rowtype;a public.communication_attempts%rowtype;n integer;attempt_id uuid;
begin
 if actor is null or req is null or not exists(select 1 from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin')) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not exists(select 1 from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin')) then raise exception 'not authorized' using errcode='42501';end if;
 select * into a from public.communication_attempts where organization_id=org and request_id=req;
 if found then
  if a.actor_id<>actor or a.message_id<>message_key then raise exception 'communication attempt request conflict' using errcode='23505';end if;
  return jsonb_build_object('state','existing','attempt_id',a.id,'outcome',a.state);
 end if;
 q:=private.communication_ready(org,message_key);
 if q.status<>'ready' or q.channel<>'whatsapp' then raise exception 'reviewed whatsapp communication required' using errcode='22023';end if;
 if q.retry_after is not null and q.retry_after>clock_timestamp() then raise exception 'communication retry cooldown' using errcode='22023';end if;
 select count(*) into n from public.communication_attempts where organization_id=org and message_id=q.id;
 if n>=3 then raise exception 'communication attempt limit reached' using errcode='22023';end if;
 insert into public.communication_attempts(organization_id,message_id,request_id,actor_id,attempt_no) values(org,q.id,req,actor,n+1) returning id into attempt_id;
 -- A process crash after reservation must never cause a second send.
 update public.communication_outbox set status='uncertain',retry_after=null where id=q.id;
 insert into public.communication_events(organization_id,message_id,event_kind,origin,evidence_reference,created_by) values(org,q.id,'uncertain','adapter','Reserva de envío: resultado aún no confirmado',actor);
 return jsonb_build_object('state','reserved','attempt_id',attempt_id,'message',jsonb_build_object('id',q.id,'channel',q.channel,'recipient_address',q.recipient_address,'template_snapshot',q.template_snapshot,'parameters',q.parameters));
end $$;
revoke all on function public.communication_reserve_whatsapp(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.communication_reserve_whatsapp(uuid,uuid,uuid,uuid) to service_role;
create function public.communication_complete_whatsapp(org uuid,attempt_key uuid,outcome text,reason_value text,provider_value text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.communication_attempts%rowtype;q public.communication_outbox%rowtype;next_status text;event_status text;
begin
 perform 1 from public.organizations where id=org for update;
 select * into strict a from public.communication_attempts where organization_id=org and id=attempt_key for update;
 if a.state<>'reserved' then
  if a.state=outcome and a.reason is not distinct from reason_value and a.provider_id is not distinct from provider_value then return jsonb_build_object('state',a.state);end if;
  raise exception 'communication attempt already completed' using errcode='22023';
 end if;
 if outcome not in ('accepted','retryable','not_sent','uncertain') or (outcome='accepted') is distinct from (provider_value is not null) or (outcome='accepted') is distinct from (reason_value is null) or (outcome='retryable' and reason_value<>'rate_limited') then raise exception 'invalid communication attempt outcome' using errcode='22023';end if;
 select * into strict q from public.communication_outbox where organization_id=org and id=a.message_id for update;
 if q.status<>'uncertain' then raise exception 'communication reservation changed' using errcode='22023';end if;
 next_status:=case when outcome='accepted' then 'accepted' when outcome='retryable' and a.attempt_no<3 then 'ready' when outcome in ('not_sent','retryable') then 'failed' else 'uncertain' end;
 -- A revocation or a retired template during the HTTP request must never reopen the queue.
 if next_status='ready' then
  begin perform private.communication_ready(org,q.id);exception when sqlstate '22023' or no_data_found then next_status:='cancelled';end;
 end if;
 update public.communication_attempts set state=outcome,reason=reason_value,provider_id=provider_value,completed_at=clock_timestamp() where id=a.id;
 update public.communication_outbox set status=next_status,provider_message_id=provider_value,retry_after=case when next_status='ready' then clock_timestamp()+interval '5 minutes' end where id=q.id;
 event_status:=case when next_status='ready' then 'failed' else next_status end;
 insert into public.communication_events(organization_id,message_id,event_kind,origin,external_reference,evidence_reference,created_by)
 values(org,q.id,event_status,'adapter',provider_value,case when outcome='accepted' then 'Proveedor aceptó la solicitud; entrega no confirmada' when next_status='ready' then 'Límite del proveedor; reintento manual habilitado después de espera' else 'Resultado del adaptador: '||coalesce(reason_value,'sin detalle') end,a.actor_id);
 return jsonb_build_object('state',outcome,'message_status',next_status);
end $$;
revoke all on function public.communication_complete_whatsapp(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.communication_complete_whatsapp(uuid,uuid,text,text,text) to service_role;
grant execute on function private.communication_ready(uuid,uuid),private.communication_source(uuid,text,uuid,uuid) to service_role;
grant select on public.communication_consents,public.communication_templates,public.communication_outbox,public.communication_attempts to service_role;
grant insert,update on public.communication_attempts to service_role;
grant update on public.communication_outbox to service_role;
grant insert on public.communication_events to service_role;

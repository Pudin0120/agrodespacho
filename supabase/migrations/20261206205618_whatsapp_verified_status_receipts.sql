create table public.communication_provider_receipts(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,message_id uuid not null,
 provider_id text not null check(provider_id~'^wamid\.[A-Za-z0-9_+/=.-]{5,240}$'),
 provider_status text not null check(provider_status in ('sent','delivered','read','failed')),
 provider_at timestamptz not null,recorded_at timestamptz not null default clock_timestamp(),
 unique(organization_id,provider_id,provider_status),
 foreign key(organization_id,message_id) references public.communication_outbox(organization_id,id)
);
create index communication_provider_receipt_message on public.communication_provider_receipts(organization_id,message_id);
alter table public.communication_provider_receipts enable row level security;
revoke all on public.communication_provider_receipts from public,anon,authenticated;
grant select on public.communication_provider_receipts to authenticated;
grant select,insert on public.communication_provider_receipts to service_role;
create policy communication_provider_receipt_read on public.communication_provider_receipts for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger communication_provider_receipt_audit after insert on public.communication_provider_receipts for each row execute function private.audit_change();
-- Invoked only by the server after validating the provider's signature and phone-number binding.
create function public.communication_record_whatsapp_receipt(org uuid,callback_key uuid,provider_value text,recipient text,provider_state text,provider_time timestamptz) returns jsonb language plpgsql security invoker set search_path='' as $$
declare q public.communication_outbox%rowtype;a public.communication_attempts%rowtype;target_status text;new_id uuid;
begin
 if provider_value is null or provider_value!~'^wamid\.[A-Za-z0-9_+/=.-]{5,240}$' or recipient is null or recipient!~'^[1-9][0-9]{7,14}$' or provider_state is null or provider_state not in ('sent','delivered','read','failed') or provider_time is null or provider_time>clock_timestamp()+interval '5 minutes' then raise exception 'invalid provider receipt' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not found then return jsonb_build_object('state','ignored');end if;
 select * into q from public.communication_outbox where organization_id=org and channel='whatsapp' and provider_message_id=provider_value;
 if not found and callback_key is not null then
  select * into q from public.communication_outbox where organization_id=org and channel='whatsapp' and id=callback_key and provider_message_id is null;
 end if;
 if q.id is null or q.recipient_address<>'+'||recipient or (callback_key is not null and callback_key<>q.id) or q.status not in ('uncertain','accepted','delivered','read','failed') then return jsonb_build_object('state','ignored');end if;
 select * into a from public.communication_attempts where organization_id=org and message_id=q.id order by attempt_no desc limit 1;
 if a.id is null or a.state not in ('reserved','accepted','uncertain') or provider_time<a.reserved_at-interval '5 minutes' then return jsonb_build_object('state','ignored');end if;
 if a.state='reserved' then return jsonb_build_object('state','pending');end if;
 insert into public.communication_provider_receipts(organization_id,message_id,provider_id,provider_status,provider_at)
 values(org,q.id,provider_value,provider_state,provider_time)
 on conflict(organization_id,provider_id,provider_status) do nothing returning id into new_id;
 if new_id is null then return jsonb_build_object('state','duplicate');end if;
 target_status:=case
  when q.status='read' then 'read'
  when provider_state='read' then 'read'
  when q.status='delivered' then 'delivered'
  when provider_state='delivered' then 'delivered'
  when provider_state='failed' then 'failed'
  when q.status='failed' then 'failed'
  else 'accepted' end;
 update public.communication_outbox set status=target_status,provider_message_id=provider_value,retry_after=null where id=q.id;
 insert into public.communication_events(organization_id,message_id,event_kind,origin,external_reference,evidence_reference,occurred_at,created_by)
 values(org,q.id,case when provider_state='sent' then 'accepted' else provider_state end,'adapter',provider_value,'Estado recibido por webhook firmado del proveedor',provider_time,a.actor_id);
 return jsonb_build_object('state','recorded','message_status',target_status);
end $$;
revoke all on function public.communication_record_whatsapp_receipt(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.communication_record_whatsapp_receipt(uuid,uuid,text,text,text,timestamptz) to service_role;

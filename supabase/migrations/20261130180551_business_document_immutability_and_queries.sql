-- Guard retained records even against accidental privileged writes.
alter table public.document_series add constraint document_series_internal_prefix check(prefix ~ '^INT-[A-Z0-9][A-Z0-9-]{0,11}$');
create function private.guard_prepared_document() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'document history cannot be deleted';end if;
 if old.status<>'draft' then raise exception 'reviewed document is immutable';end if;
 if (to_jsonb(new)-array['status','series_id','internal_number','internal_reference','reviewed_by','reviewed_at','review_note']) is distinct from (to_jsonb(old)-array['status','series_id','internal_number','internal_reference','reviewed_by','reviewed_at','review_note']) then raise exception 'document snapshot is immutable';end if;
 return new;
end $$;
create function private.guard_document_line() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'INSERT' then raise exception 'document line is immutable';end if;
 if not exists(select 1 from public.business_documents d where d.organization_id=new.organization_id and d.id=new.document_id and d.status='draft') then raise exception 'document is not draft';end if;
 return new;
end $$;
create function private.guard_document_series() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'document series history cannot be deleted';end if;
 if old.status='approved' then
  if (to_jsonb(new)-'next_number') is distinct from (to_jsonb(old)-'next_number') or new.next_number<>old.next_number+1 then raise exception 'approved series may only advance one number';end if;
 elsif old.status='draft' then
  if (to_jsonb(new)-array['status','reviewed_by','reviewed_at','review_note']) is distinct from (to_jsonb(old)-array['status','reviewed_by','reviewed_at','review_note']) then raise exception 'series definition is immutable';end if;
 else raise exception 'reviewed series is immutable';end if;
 return new;
end $$;
create function private.guard_document_queue() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'dispatch history cannot be deleted';end if;
 if old.status<>'awaiting_adapter' or new.status<>'cancelled' or (to_jsonb(new)-array['status','cancelled_by','cancelled_at','cancellation_reason']) is distinct from (to_jsonb(old)-array['status','cancelled_by','cancelled_at','cancellation_reason']) then raise exception 'queued payload is immutable';end if;
 return new;
end $$;
revoke all on function private.guard_prepared_document(),private.guard_document_line(),private.guard_document_series(),private.guard_document_queue() from public,anon,authenticated;
create trigger guard_prepared_document before update or delete on public.business_documents for each row execute function private.guard_prepared_document();
create trigger guard_document_line before insert or update or delete on public.document_lines for each row execute function private.guard_document_line();
create trigger guard_document_series before update or delete on public.document_series for each row execute function private.guard_document_series();
create trigger guard_document_queue before update or delete on public.document_dispatch_queue for each row execute function private.guard_document_queue();
create view public.document_series_availability with(security_invoker=true) as
 select s.organization_id,s.id,s.document_kind,s.prefix,s.first_number,s.last_number,s.next_number,s.valid_from,s.valid_to,s.status,s.authorization_reference,s.created_by,s.review_note,
 greatest(s.last_number-s.next_number+1,0) as remaining,
 case when s.status<>'approved' then s.status when s.next_number>s.last_number then 'exhausted'
 when (now() at time zone o.timezone)::date<s.valid_from then 'future' when (now() at time zone o.timezone)::date>s.valid_to then 'expired' else 'available' end as availability
 from public.document_series s join public.organizations o on o.id=s.organization_id;
create view public.document_queue_status with(security_invoker=true) as
 select q.organization_id,q.id,q.document_id,d.internal_reference,d.document_kind,q.environment,q.status,q.payload_sha256,q.created_at,q.cancelled_at,q.cancellation_reason
 from public.document_dispatch_queue q join public.business_documents d on d.organization_id=q.organization_id and d.id=q.document_id;
revoke all on public.document_series_availability,public.document_queue_status from public,anon,authenticated;
grant select on public.document_series_availability,public.document_queue_status to authenticated;

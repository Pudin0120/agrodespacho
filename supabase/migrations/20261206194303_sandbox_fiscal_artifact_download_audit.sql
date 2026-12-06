create table public.factus_artifact_downloads(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,invoice_id uuid not null,
 artifact_kind text not null check(artifact_kind in ('pdf','xml','attached_xml')),
 requested_by uuid not null references auth.users(id),requested_at timestamptz not null default clock_timestamp(),
 status text not null default 'running' check(status in ('running','retrieved','failed','uncertain')),
 finished_at timestamptz,byte_count integer check(byte_count between 1 and 5242880),sha256 text check(sha256~'^[0-9a-f]{64}$'),
 foreign key(organization_id,invoice_id) references public.factus_sandbox_invoices(organization_id,id),
 check((status='running')=(finished_at is null)),check((status='retrieved')=(byte_count is not null and sha256 is not null))
);
create index factus_artifact_invoice_idx on public.factus_artifact_downloads(organization_id,invoice_id,requested_at desc);
create index factus_artifact_actor_idx on public.factus_artifact_downloads(requested_by);
create index factus_artifact_org_recent on public.factus_artifact_downloads(organization_id,requested_at desc);
alter table public.factus_artifact_downloads enable row level security;
revoke all on public.factus_artifact_downloads from public,anon,authenticated;
grant select on public.factus_artifact_downloads to authenticated;
create policy factus_artifact_read on public.factus_artifact_downloads for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger factus_artifact_audit after insert or update on public.factus_artifact_downloads for each row execute function private.audit_change();
create function private.factus_artifact_claim(org uuid,invoice_key uuid,kind text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();rid uuid;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if coalesce(kind,'') not in ('pdf','xml','attached_xml') then raise exception 'unsupported artifact' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if not exists(select 1 from public.factus_sandbox_invoices i join public.fiscal_provider_profiles p on p.organization_id=i.organization_id and p.id=i.provider_id and p.revision=i.provider_revision where i.organization_id=org and i.id=invoice_key and i.status='validated' and p.status='reviewed' and p.environment='sandbox' and p.adapter_key='factus-sandbox-v2') then raise exception 'sandbox invoice not available' using errcode='22023';end if;
 if (select count(*) from public.factus_artifact_downloads where organization_id=org and requested_at>clock_timestamp()-interval '1 minute')>=6 then raise exception 'artifact download limit' using errcode='22023';end if;
 update public.factus_artifact_downloads set status='uncertain',finished_at=clock_timestamp() where organization_id=org and status='running' and requested_at<clock_timestamp()-interval '2 minutes';
 if exists(select 1 from public.factus_artifact_downloads where organization_id=org and invoice_id=invoice_key and artifact_kind=kind and status='running') then raise exception 'artifact download running' using errcode='22023';end if;
 insert into public.factus_artifact_downloads(organization_id,invoice_id,artifact_kind,requested_by) values(org,invoice_key,kind,actor) returning id into rid;
 return rid;
end $$;
revoke all on function private.factus_artifact_claim(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.factus_artifact_claim(uuid,uuid,text) to authenticated;
create function public.factus_artifact_claim(org uuid,invoice_key uuid,kind text) returns uuid language sql security invoker set search_path='' as $$select private.factus_artifact_claim(org,invoice_key,kind)$$;
revoke all on function public.factus_artifact_claim(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.factus_artifact_claim(uuid,uuid,text) to authenticated;
create function public.factus_artifact_finish(org uuid,download_id uuid,actor uuid,outcome text,size_bytes integer,digest_value text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if current_user<>'service_role' then raise exception 'server verification required' using errcode='42501';end if;
 if coalesce(outcome,'') not in ('retrieved','failed','uncertain') or (outcome='retrieved' and (size_bytes is null or digest_value is null)) or (outcome<>'retrieved' and (size_bytes is not null or digest_value is not null)) then raise exception 'invalid artifact result' using errcode='22023';end if;
 update public.factus_artifact_downloads set status=outcome,byte_count=size_bytes,sha256=digest_value,finished_at=clock_timestamp() where organization_id=org and id=download_id and requested_by=actor and status='running' and requested_at>clock_timestamp()-interval '2 minutes';
 if not found then raise exception 'artifact attempt unavailable' using errcode='22023';end if;
end $$;
grant select,update on public.factus_artifact_downloads to service_role;
revoke all on function public.factus_artifact_finish(uuid,uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.factus_artifact_finish(uuid,uuid,uuid,text,integer,text) to service_role;

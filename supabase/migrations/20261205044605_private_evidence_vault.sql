-- Private evidence vault. The object path contains no personal identification or original filename.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('agro-evidence','agro-evidence',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf']);
create table public.evidence_files(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 category text not null check(category in ('dispatch_photo','delivery_proof','driver_identity','driver_license','vehicle_registration','vehicle_insurance','vehicle_inspection','invoice_original','payment_proof','unloading_proof','lot_receipt')),
 dispatch_id uuid,driver_id uuid,vehicle_id uuid,business_document_id uuid,treasury_event_id uuid,transport_contract_id uuid,lot_id uuid,
 previous_id uuid,original_name text not null check(length(original_name) between 1 and 180 and original_name !~ '[[:cntrl:]/\\]'),
 mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp','application/pdf')),
 byte_size integer not null check(byte_size between 1 and 5242880),
 declared_sha256 text not null check(declared_sha256 ~ '^[0-9a-f]{64}$'),
 object_path text generated always as (organization_id::text||'/'||id::text) stored,
 captured_on date not null,expires_on date check(expires_on>=captured_on),
 purpose text not null check(length(trim(purpose)) between 3 and 500),
 status text not null default 'reserved' check(status in ('reserved','submitted','approved','rejected','abandoned')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),upload_until timestamptz not null default now()+interval '30 minutes',
 submitted_at timestamptz,reviewed_by uuid references auth.users(id),reviewed_at timestamptz,review_note text,
 unique(organization_id,id),unique(object_path),
 foreign key(organization_id,dispatch_id) references public.dispatches(organization_id,id),
 foreign key(organization_id,driver_id) references public.driver_profiles(organization_id,party_id),
 foreign key(organization_id,vehicle_id) references public.vehicles(organization_id,id),
 foreign key(organization_id,business_document_id) references public.business_documents(organization_id,id),
 foreign key(organization_id,treasury_event_id) references public.treasury_events(organization_id,id),
 foreign key(organization_id,transport_contract_id) references public.transport_contracts(organization_id,id),
 foreign key(organization_id,lot_id) references public.stock_lots(organization_id,id),
 foreign key(organization_id,previous_id) references public.evidence_files(organization_id,id),
 check(num_nonnulls(dispatch_id,driver_id,vehicle_id,business_document_id,treasury_event_id,transport_contract_id,lot_id)=1),
 check(case category when 'dispatch_photo' then dispatch_id is not null when 'delivery_proof' then dispatch_id is not null when 'driver_identity' then driver_id is not null when 'driver_license' then driver_id is not null when 'vehicle_registration' then vehicle_id is not null when 'vehicle_insurance' then vehicle_id is not null when 'vehicle_inspection' then vehicle_id is not null when 'invoice_original' then business_document_id is not null when 'payment_proof' then treasury_event_id is not null when 'unloading_proof' then transport_contract_id is not null when 'lot_receipt' then lot_id is not null else false end),
 check(category not in ('driver_license','vehicle_insurance','vehicle_inspection') or expires_on is not null),
 check(reviewed_by is null or reviewed_by<>created_by),
 check((status in ('reserved','abandoned') and submitted_at is null and reviewed_by is null and reviewed_at is null) or (status='submitted' and submitted_at is not null and reviewed_by is null and reviewed_at is null) or (status in ('approved','rejected') and submitted_at is not null and reviewed_by is not null and reviewed_at is not null))
);
create unique index evidence_active_hash on public.evidence_files(organization_id,declared_sha256) where status in ('reserved','submitted','approved');
create unique index evidence_approved_successor on public.evidence_files(organization_id,previous_id) where previous_id is not null and status='approved';
create index evidence_org_status_idx on public.evidence_files(organization_id,status,created_at);
create index evidence_creator_idx on public.evidence_files(created_by);
create index evidence_reviewer_idx on public.evidence_files(reviewed_by);
do $$ declare c text;begin foreach c in array array['dispatch_id','driver_id','vehicle_id','business_document_id','treasury_event_id','transport_contract_id','lot_id','previous_id'] loop execute format('create index %I on public.evidence_files(organization_id,%I)', 'evidence_'||c||'_idx',c);end loop;end $$;
create function private.evidence_access(org uuid,cat text) returns boolean language sql stable security definer set search_path='' as $$
 select case when cat in ('invoice_original','payment_proof','unloading_proof') then private.has_role(org,array['owner','admin','accountant'])
 when cat in ('dispatch_photo','delivery_proof','driver_identity','driver_license','vehicle_registration','vehicle_insurance','vehicle_inspection','lot_receipt') then private.has_role(org,array['owner','admin','logistics'])
 else false end
$$;
revoke all on function private.evidence_access(uuid,text) from public,anon,authenticated;
grant execute on function private.evidence_access(uuid,text) to authenticated;
alter table public.evidence_files enable row level security;
revoke all on public.evidence_files from public,anon,authenticated;
grant select on public.evidence_files to authenticated;
create policy evidence_read on public.evidence_files for select to authenticated using(private.evidence_access(organization_id,category));
create trigger audit_change after insert or update or delete on public.evidence_files for each row execute function private.audit_change();
-- Upload only to a reserved, exact path, by the reserving user. No overwrite or delete policy.
create policy agro_evidence_insert on storage.objects for insert to authenticated with check (
 bucket_id='agro-evidence' and exists(select 1 from public.evidence_files e where e.object_path=name and e.status='reserved' and e.created_by=(select auth.uid()) and e.upload_until>now() and private.evidence_access(e.organization_id,e.category))
);
create policy agro_evidence_select on storage.objects for select to authenticated using (
 bucket_id='agro-evidence' and exists(select 1 from public.evidence_files e where e.object_path=name and private.evidence_access(e.organization_id,e.category) and (e.status in ('submitted','approved','rejected') or (e.status='reserved' and e.created_by=(select auth.uid()))))
);
-- Additional restrictive policies prevent an unrelated permissive bucket policy from bypassing the vault.
create policy agro_evidence_insert_guard on storage.objects as restrictive for insert to authenticated with check (
 bucket_id<>'agro-evidence' or exists(select 1 from public.evidence_files e where e.object_path=name and e.status='reserved' and e.created_by=(select auth.uid()) and e.upload_until>now() and private.evidence_access(e.organization_id,e.category))
);
create policy agro_evidence_read_guard on storage.objects as restrictive for select to authenticated using (
 bucket_id<>'agro-evidence' or exists(select 1 from public.evidence_files e where e.object_path=name and private.evidence_access(e.organization_id,e.category) and (e.status in ('submitted','approved','rejected') or (e.status='reserved' and e.created_by=(select auth.uid()))))
);
create policy agro_evidence_no_update on storage.objects as restrictive for update to authenticated using(bucket_id<>'agro-evidence') with check(bucket_id<>'agro-evidence');
create policy agro_evidence_no_delete on storage.objects as restrictive for delete to authenticated using(bucket_id<>'agro-evidence');
create policy agro_evidence_anon_read on storage.objects as restrictive for select to anon using(bucket_id<>'agro-evidence');
create policy agro_evidence_anon_insert on storage.objects as restrictive for insert to anon with check(bucket_id<>'agro-evidence');
create policy agro_evidence_anon_update on storage.objects as restrictive for update to anon using(bucket_id<>'agro-evidence') with check(bucket_id<>'agro-evidence');
create policy agro_evidence_anon_delete on storage.objects as restrictive for delete to anon using(bucket_id<>'agro-evidence');
create view public.evidence_current with(security_invoker=true) as
 select e.*,case when e.expires_on is null then 'not_applicable' when e.expires_on<(now() at time zone o.timezone)::date then 'expired' when e.expires_on<=(now() at time zone o.timezone)::date+30 then 'expiring' else 'valid' end as validity
 from public.evidence_files e join public.organizations o on o.id=e.organization_id
 where e.status='approved' and not exists(select 1 from public.evidence_files n where n.organization_id=e.organization_id and n.previous_id=e.id and n.status='approved');
revoke all on public.evidence_current from public,anon,authenticated;
grant select on public.evidence_current to authenticated;

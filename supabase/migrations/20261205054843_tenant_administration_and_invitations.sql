-- Tenant administration; no secrets are exposed by the invitation list.
create table public.organization_preferences(
 organization_id uuid primary key references public.organizations(id),
 low_stock_kg numeric(14,3) not null default 100 check(low_stock_kg between 0 and 100000000),
 overdue_alert_days integer not null default 30 check(overdue_alert_days between 1 and 365),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table public.organization_invitations(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 email text not null check(email=lower(trim(email)) and length(email) between 5 and 254),
 role text not null check(role in ('admin','commercial','logistics','accountant','viewer')),
 token_digest text not null unique check(token_digest~'^[0-9a-f]{64}$'),
 status text not null default 'pending' check(status in ('pending','accepted','revoked')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '48 hours',
 resolved_by uuid references auth.users(id),resolved_at timestamptz,
 unique(organization_id,id),
 check((status='pending' and resolved_by is null and resolved_at is null) or (status<>'pending' and resolved_by is not null and resolved_at is not null))
);
create index invitations_org_email_idx on public.organization_invitations(organization_id,email,status,expires_at);
create index invitations_creator_idx on public.organization_invitations(created_by);
create index invitations_resolver_idx on public.organization_invitations(resolved_by);
create index preferences_actor_idx on public.organization_preferences(updated_by);
alter table public.organization_preferences enable row level security;
alter table public.organization_invitations enable row level security;
revoke all on public.organization_preferences,public.organization_invitations from public,anon,authenticated;
grant select on public.organization_preferences to authenticated;
grant select(id,organization_id,email,role,status,created_by,created_at,expires_at,resolved_by,resolved_at) on public.organization_invitations to authenticated;
create policy preferences_read on public.organization_preferences for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create policy invitations_read on public.organization_invitations for select to authenticated using(private.has_role(organization_id,array['owner','admin']));
create trigger audit_change after insert or update or delete on public.organization_preferences for each row execute function private.audit_change();
create trigger audit_change after insert or update or delete on public.organization_invitations for each row execute function private.audit_change();
-- Branch writes now go through the same organization-serialized gateway as membership administration.
revoke insert,update,delete on public.branches from authenticated,anon,public;
create function private.admin_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_role text; prior private.command_requests%rowtype; target public.memberships%rowtype; invite public.organization_invitations%rowtype; rid uuid; target_user uuid; role_value text; name_value text; email_value text; digest_value text; active_value boolean; result jsonb; branch_row public.branches%rowtype;
begin
 if actor is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('invite.create','invite.revoke','member.change','branch.create','branch.change','organization.rename','preferences.set') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid admin command' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 select role into strict actor_role from public.memberships where organization_id=org and user_id=actor and active and role in ('owner','admin');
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
end $$;
-- Existing verified account, one-use high entropy token, no new auth user or external email sent.
create function private.accept_invitation(token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); digest_value text; invite public.organization_invitations%rowtype; verified_email text; issuer_role text; org uuid;
begin
 if actor is null or token is null or token!~'^[0-9a-f]{64}$' then raise exception 'invitation unavailable' using errcode='42501';end if;
 select lower(email) into verified_email from auth.users where id=actor and email_confirmed_at is not null and (banned_until is null or banned_until<=now()) and deleted_at is null;
 if verified_email is null then raise exception 'verified email required' using errcode='42501';end if;
 digest_value:=encode(sha256(convert_to(token,'UTF8')),'hex');
 select organization_id into org from public.organization_invitations where token_digest=digest_value;
 if org is null then raise exception 'invitation unavailable' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 select * into strict invite from public.organization_invitations where token_digest=digest_value and organization_id=org for update;
 if invite.email<>verified_email then raise exception 'invitation unavailable' using errcode='42501';end if;
 if invite.status='accepted' and invite.resolved_by=actor and exists(select 1 from public.memberships where organization_id=org and user_id=actor and active) then return jsonb_build_object('id',org);end if;
 if invite.status<>'pending' or invite.expires_at<=now() then raise exception 'invitation unavailable' using errcode='42501';end if;
 select role into issuer_role from public.memberships where organization_id=org and user_id=invite.created_by and active;
 if issuer_role is null or issuer_role not in ('owner','admin') or (invite.role='admin' and issuer_role<>'owner') then raise exception 'invitation unavailable' using errcode='42501';end if;
 if exists(select 1 from public.memberships where organization_id=org and user_id=actor) then raise exception 'existing membership requires explicit management';end if;
 if (select count(*) from public.memberships where organization_id=org and active)>=25 then raise exception 'active member quota reached';end if;
 insert into public.memberships(organization_id,user_id,role,active) values(org,actor,invite.role,true);
 update public.organization_invitations set status='accepted',resolved_by=actor,resolved_at=now() where id=invite.id;
 return jsonb_build_object('id',org);
end $$;
create function private.admin_overview(org uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date; stock_threshold numeric; overdue_threshold integer; curr char(3);
begin
 if auth.uid() is null or not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 select (now() at time zone timezone)::date,currency_code into strict today,curr from public.organizations where id=org;
 select low_stock_kg,overdue_alert_days into stock_threshold,overdue_threshold from public.organization_preferences where organization_id=org;
 stock_threshold:=coalesce(stock_threshold,100);overdue_threshold:=coalesce(overdue_threshold,30);
 return jsonb_build_object('active_members',(select count(*) from public.memberships where organization_id=org and active),'member_limit',25,'active_branches',(select count(*) from public.branches where organization_id=org and active),'branch_limit',10,
 'pending_invitations',(select count(*) from public.organization_invitations where organization_id=org and status='pending' and expires_at>now()),'invite_limit',25,
 'members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'email',u.email,'role',m.role,'active',m.active) order by m.active desc,m.created_at,m.user_id),'[]') from public.memberships m join auth.users u on u.id=m.user_id where m.organization_id=org),
 'low_stock_kg',stock_threshold,'overdue_alert_days',overdue_threshold,
 'low_stock_products',(select count(*) from (select p.id from public.products p left join public.stock_lots l on l.organization_id=p.organization_id and l.product_id=p.id where p.organization_id=org and p.active group by p.id having coalesce(sum(l.on_hand_kg-l.reserved_kg),0)<stock_threshold)x),
 'overdue_receivables',(select count(*) from public.customer_balances where organization_id=org and currency_code=curr and status='approved' and amount_due>0 and due_date<=today-overdue_threshold),
 'expiring_evidence',(select count(*) from public.evidence_expiration_queue where organization_id=org),
 'unposted_cash',(select count(*) from public.unposted_financial_cash where organization_id=org),
 'pending_ocr',(select count(*) from public.ocr_jobs where organization_id=org and status in ('queued','running','review')));
end $$;
revoke all on function private.admin_command(uuid,uuid,text,jsonb),private.accept_invitation(text),private.admin_overview(uuid) from public,anon,authenticated;
grant execute on function private.admin_command(uuid,uuid,text,jsonb),private.accept_invitation(text),private.admin_overview(uuid) to authenticated;
create function public.admin_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.admin_command(org,req,act,p)$$;
create function public.accept_invitation(token text) returns jsonb language sql security invoker set search_path='' as $$select private.accept_invitation(token)$$;
create function public.admin_overview(org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.admin_overview(org)$$;
revoke all on function public.admin_command(uuid,uuid,text,jsonb),public.accept_invitation(text),public.admin_overview(uuid) from public,anon,authenticated;
grant execute on function public.admin_command(uuid,uuid,text,jsonb),public.accept_invitation(text),public.admin_overview(uuid) to authenticated;

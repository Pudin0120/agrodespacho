create table public.fiscal_incidents(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 simulation_id uuid not null,category text not null check(category in ('unknown','rejected','exhausted','route_invalidated','source_cancelled')),
 severity text not null check(severity in ('high','medium')),status text not null default 'open' check(status in ('open','investigating','review_pending','closed')),
 revision int not null default 1 check(revision>0),assigned_to uuid references auth.users(id),
 opened_by uuid not null references auth.users(id),opened_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),due_at timestamptz not null,
 proposed_by uuid references auth.users(id),resolution_kind text check(resolution_kind in ('reconciled','documented_rejection','documented_exhaustion','abandoned')),
 resolution_note text,closed_by uuid references auth.users(id),closed_at timestamptz,
 foreign key(organization_id,simulation_id) references public.fiscal_simulation_jobs(organization_id,id),
 unique(organization_id,id),
 check(status not in ('review_pending','closed') or (proposed_by is not null and resolution_kind is not null and length(resolution_note) between 10 and 1000)),
 check((status='closed')=(closed_at is not null and closed_by is not null))
);
create unique index fiscal_incidents_active_job on public.fiscal_incidents(organization_id,simulation_id) where status<>'closed';
create index fiscal_incidents_queue_idx on public.fiscal_incidents(organization_id,status,due_at);
create index fiscal_incidents_assignee_idx on public.fiscal_incidents(assigned_to);
create index fiscal_incidents_opened_by_idx on public.fiscal_incidents(opened_by);
create index fiscal_incidents_proposed_by_idx on public.fiscal_incidents(proposed_by);
create index fiscal_incidents_closed_by_idx on public.fiscal_incidents(closed_by);
create table public.fiscal_incident_events(
 id bigint generated always as identity primary key,organization_id uuid not null,incident_id uuid not null,
 event_kind text not null check(event_kind in ('opened','assigned','noted','proposed','review_rejected','closed')),
 actor_id uuid not null references auth.users(id),note text not null check(length(note) between 10 and 1000),
 occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,incident_id) references public.fiscal_incidents(organization_id,id)
);
create index fiscal_incident_events_history_idx on public.fiscal_incident_events(organization_id,incident_id,id);
create index fiscal_incident_events_actor_idx on public.fiscal_incident_events(actor_id);
alter table public.fiscal_incidents enable row level security;
alter table public.fiscal_incident_events enable row level security;
revoke all on public.fiscal_incidents,public.fiscal_incident_events from public,anon,authenticated;
grant select on public.fiscal_incidents,public.fiscal_incident_events to authenticated;
create policy fiscal_incidents_read on public.fiscal_incidents for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fiscal_incident_events_read on public.fiscal_incident_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fiscal_incidents_audit after insert or update on public.fiscal_incidents for each row execute function private.audit_change();
create function private.fiscal_incident_resolution_valid(org uuid,job uuid,kind text) returns boolean language sql security invoker set search_path='' as $$
 select exists(select 1 from public.fiscal_simulation_status s where s.organization_id=org and s.id=job and
 case kind when 'reconciled' then s.status in ('simulated_accepted','simulated_rejected') and exists(select 1 from public.fiscal_simulation_events e where e.organization_id=org and e.job_id=job and e.event_kind='reconciled')
 when 'documented_rejection' then s.status='simulated_rejected'
 when 'documented_exhaustion' then s.status='exhausted'
 when 'abandoned' then s.status='cancelled' or s.effective_status in ('source_cancelled','route_invalidated')
 else false end)
$$;
revoke all on function private.fiscal_incident_resolution_valid(uuid,uuid,text) from public,anon,authenticated;
create function private.fiscal_incident_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype; i public.fiscal_incidents%rowtype; s public.fiscal_simulation_status%rowtype; note text; cat text; sev text; kind text; ev text; assignee uuid; result jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('incident.open','incident.assign','incident.note','incident.propose','incident.review') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8192 then raise exception 'invalid incident request' using errcode='22023';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 note:=private.catalog_text(p->>'note',1000,true);
 if length(note)<10 then raise exception 'incident note required' using errcode='22023';end if;
 if act='incident.open' then
  if (p-array['simulation_id','note'])<>'{}'::jsonb then raise exception 'invalid incident request' using errcode='22023';end if;
  select * into strict s from public.fiscal_simulation_status where organization_id=org and id=(p->>'simulation_id')::uuid;
  cat:=case s.effective_status when 'needs_reconciliation' then 'unknown' when 'simulated_rejected' then 'rejected' when 'exhausted' then 'exhausted' when 'route_invalidated' then 'route_invalidated' when 'source_cancelled' then 'source_cancelled' else null end;
  if cat is null then raise exception 'incident source not eligible' using errcode='22023';end if;
  if exists(select 1 from public.fiscal_incidents x where x.organization_id=org and x.simulation_id=s.id and x.category=cat) then raise exception 'incident already recorded for source' using errcode='23505';end if;
  sev:=case when cat in ('unknown','route_invalidated') then 'high' else 'medium' end;
  insert into public.fiscal_incidents(organization_id,simulation_id,category,severity,opened_by,due_at)
  values(org,s.id,cat,sev,actor,clock_timestamp()+case when sev='high' then interval '4 hours' else interval '24 hours' end) returning * into i;
  ev:='opened';
 else
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid incident revision' using errcode='22023';end if;
  select * into strict i from public.fiscal_incidents where organization_id=org and id=(p->>'id')::uuid for update;
  if i.revision<>(p->>'revision')::int or i.status='closed' then raise exception 'incident revision changed or closed' using errcode='22023';end if;
  if act='incident.assign' then
   if (p-array['id','revision','note','assignee'])<>'{}'::jsonb or i.status not in ('open','investigating') then raise exception 'invalid assignment' using errcode='22023';end if;
   assignee:=(p->>'assignee')::uuid;
   if assignee is null or (assignee<>actor and not private.has_role(org,array['owner','admin'])) then raise exception 'not authorized' using errcode='42501';end if;
   if not exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=assignee and m.active and m.role in ('owner','admin','accountant')) then raise exception 'incident assignee unavailable' using errcode='22023';end if;
   update public.fiscal_incidents set assigned_to=assignee,status='investigating' where organization_id=org and id=i.id;
   ev:='assigned';
  elsif act='incident.note' then
   if (p-array['id','revision','note'])<>'{}'::jsonb then raise exception 'invalid incident note' using errcode='22023';end if;
   ev:='noted';
  elsif act='incident.propose' then
   if (p-array['id','revision','note','resolution_kind'])<>'{}'::jsonb or i.status<>'investigating' or i.assigned_to is distinct from actor then raise exception 'assigned investigator required' using errcode='42501';end if;
   kind:=p->>'resolution_kind';
   if not private.fiscal_incident_resolution_valid(org,i.simulation_id,kind) then raise exception 'incident source still unresolved' using errcode='22023';end if;
   update public.fiscal_incidents set status='review_pending',proposed_by=actor,resolution_kind=kind,resolution_note=note where organization_id=org and id=i.id;
   ev:='proposed';
  else
   if (p-array['id','revision','note','decision'])<>'{}'::jsonb or i.status<>'review_pending' or coalesce(p->>'decision','') not in ('approve','reject') then raise exception 'invalid incident review' using errcode='22023';end if;
   if i.proposed_by=actor or not private.has_role(org,array['owner','admin']) then raise exception 'independent incident administrator required' using errcode='42501';end if;
   if p->>'decision'='approve' then
    if not private.fiscal_incident_resolution_valid(org,i.simulation_id,i.resolution_kind) then raise exception 'incident source still unresolved' using errcode='22023';end if;
    update public.fiscal_incidents set status='closed',closed_by=actor,closed_at=clock_timestamp() where organization_id=org and id=i.id;ev:='closed';
   else
    update public.fiscal_incidents set status='investigating',proposed_by=null,resolution_kind=null,resolution_note=null where organization_id=org and id=i.id;ev:='review_rejected';
   end if;
  end if;
  update public.fiscal_incidents set revision=revision+1,updated_at=clock_timestamp() where organization_id=org and id=i.id returning * into i;
 end if;
 insert into public.fiscal_incident_events(organization_id,incident_id,event_kind,actor_id,note) values(org,i.id,ev,actor,note);
 result:=jsonb_build_object('id',i.id,'status',i.status,'revision',i.revision);
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,result);
 return result;
end $$;
revoke all on function private.fiscal_incident_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fiscal_incident_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fiscal_incident_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.fiscal_incident_command(org,req,act,p)$$;
revoke all on function public.fiscal_incident_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fiscal_incident_command(uuid,uuid,text,jsonb) to authenticated;
create view public.fiscal_incident_status with(security_invoker=true) as
select i.*,s.internal_reference,s.document_kind,s.effective_status as simulation_status,
 (i.status<>'closed' and i.due_at<statement_timestamp()) as overdue,
 case when i.assigned_to is null then false else not exists(select 1 from public.memberships m where m.organization_id=i.organization_id and m.user_id=i.assigned_to and m.active and m.role in ('owner','admin','accountant')) end as assignee_unavailable
from public.fiscal_incidents i join public.fiscal_simulation_status s on s.organization_id=i.organization_id and s.id=i.simulation_id;
revoke all on public.fiscal_incident_status from public,anon,authenticated;
grant select on public.fiscal_incident_status to authenticated;
create view public.fiscal_incident_candidates with(security_invoker=true) as
select s.organization_id,s.id as simulation_id,s.internal_reference,s.document_kind,s.effective_status,s.updated_at,
 case s.effective_status when 'needs_reconciliation' then 'unknown' when 'simulated_rejected' then 'rejected' when 'exhausted' then 'exhausted' when 'route_invalidated' then 'route_invalidated' when 'source_cancelled' then 'source_cancelled' end category
from public.fiscal_simulation_status s
where s.effective_status in ('needs_reconciliation','simulated_rejected','exhausted','route_invalidated','source_cancelled')
and not exists(select 1 from public.fiscal_incidents i where i.organization_id=s.organization_id and i.simulation_id=s.id and (i.status<>'closed' or i.category=case s.effective_status when 'needs_reconciliation' then 'unknown' when 'simulated_rejected' then 'rejected' when 'exhausted' then 'exhausted' when 'route_invalidated' then 'route_invalidated' when 'source_cancelled' then 'source_cancelled' end));
revoke all on public.fiscal_incident_candidates from public,anon,authenticated;
grant select on public.fiscal_incident_candidates to authenticated;

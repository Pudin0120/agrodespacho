create or replace function private.fiscal_incident_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
   if assignee is null or ((assignee<>actor or (i.assigned_to is not null and i.assigned_to<>actor)) and not private.has_role(org,array['owner','admin'])) then raise exception 'not authorized' using errcode='42501';end if;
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

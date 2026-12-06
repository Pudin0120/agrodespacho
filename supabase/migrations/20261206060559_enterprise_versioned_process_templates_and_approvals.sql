create table public.workflow_templates(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations(id),
 rule_kind text not null check(rule_kind in ('receivable_overdue','fiscal_due','dispatch_overdue','ocr_failed','incident_overdue')),
 version integer not null check(version>0),title text not null check(length(title) between 3 and 120),
 definition jsonb not null check(jsonb_typeof(definition)='array' and jsonb_array_length(definition) between 1 and 12),
 active boolean not null default true,created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 retired_at timestamptz,retired_by uuid references auth.users(id),
 unique(organization_id,id),unique(organization_id,rule_kind,version),check(active=(retired_at is null and retired_by is null))
);
create unique index workflow_templates_active_idx on public.workflow_templates(organization_id,rule_kind) where active;
create index workflow_templates_creator_idx on public.workflow_templates(created_by);
create index workflow_templates_retired_idx on public.workflow_templates(retired_by);
create table public.workflow_processes(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,task_id uuid not null,template_id uuid not null,
 status text not null default 'active' check(status in ('active','completed','cancelled')),
 revision integer not null default 1 check(revision>0),created_at timestamptz not null default clock_timestamp(),
 created_by uuid references auth.users(id),finished_at timestamptz,cancel_reason text,
 foreign key(organization_id,task_id) references public.workflow_tasks(organization_id,id),
 foreign key(organization_id,template_id) references public.workflow_templates(organization_id,id),
 unique(organization_id,id),unique(organization_id,task_id),
 check((status='active')=(finished_at is null)),check((status='cancelled')=(cancel_reason is not null))
);
create index workflow_processes_queue_idx on public.workflow_processes(organization_id,status,created_at);
create index workflow_processes_template_idx on public.workflow_processes(organization_id,template_id);
create index workflow_processes_actor_idx on public.workflow_processes(created_by);
create table public.workflow_process_steps(
 organization_id uuid not null,process_id uuid not null,position int not null check(position between 1 and 12),
 title text not null check(length(title) between 3 and 120),depends_on int[] not null default '{}',requires_review boolean not null,
 status text not null default 'pending' check(status in ('pending','in_progress','review_pending','completed')),
 revision int not null default 1 check(revision>0),assignee_id uuid references auth.users(id),
 submitted_by uuid references auth.users(id),submitted_at timestamptz,reviewed_by uuid references auth.users(id),completed_at timestamptz,
 primary key(organization_id,process_id,position),foreign key(organization_id,process_id) references public.workflow_processes(organization_id,id),
 check((status='completed')=(completed_at is not null)),
 check(status not in ('review_pending','completed') or submitted_by is not null),
 check(reviewed_by is null or reviewed_by<>submitted_by)
);
create index workflow_process_steps_assignee_idx on public.workflow_process_steps(assignee_id);
create index workflow_process_steps_submitter_idx on public.workflow_process_steps(submitted_by);
create index workflow_process_steps_reviewer_idx on public.workflow_process_steps(reviewed_by);
create table public.workflow_process_events(
 id bigint generated always as identity primary key,organization_id uuid not null,process_id uuid not null,position int,
 event_kind text not null check(event_kind in ('created','assigned','submitted','approved','rejected','completed','cancelled')),
 actor_id uuid references auth.users(id),note text,occurred_at timestamptz not null default clock_timestamp(),
 foreign key(organization_id,process_id) references public.workflow_processes(organization_id,id),
 foreign key(organization_id,process_id,position) references public.workflow_process_steps(organization_id,process_id,position)
);
create index workflow_process_events_history_idx on public.workflow_process_events(organization_id,process_id,id);
create index workflow_process_events_step_idx on public.workflow_process_events(organization_id,process_id,position);
create index workflow_process_events_actor_idx on public.workflow_process_events(actor_id);
alter table public.workflow_templates enable row level security;
alter table public.workflow_processes enable row level security;
alter table public.workflow_process_steps enable row level security;
alter table public.workflow_process_events enable row level security;
revoke all on public.workflow_templates,public.workflow_processes,public.workflow_process_steps,public.workflow_process_events from public,anon,authenticated;
grant select on public.workflow_templates,public.workflow_processes,public.workflow_process_steps,public.workflow_process_events to authenticated;
create policy workflow_templates_read on public.workflow_templates for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_processes_read on public.workflow_processes for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_process_steps_read on public.workflow_process_steps for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy workflow_process_events_read on public.workflow_process_events for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger workflow_templates_audit after insert or update on public.workflow_templates for each row execute function private.audit_change();

create function private.workflow_validate_definition(p jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare row_value jsonb;dep jsonb;pos int:=0;deps int[];n int;normalized jsonb:='[]';label_value text;
begin
 if jsonb_typeof(p) is distinct from 'array' then raise exception 'invalid workflow definition' using errcode='22023';end if;
 if jsonb_array_length(p) not between 1 and 12 then raise exception 'invalid workflow definition' using errcode='22023';end if;
 for row_value in select value from jsonb_array_elements(p) loop
  pos:=pos+1;deps:='{}';
  if jsonb_typeof(row_value) is distinct from 'object' or (row_value-array['title','depends_on','requires_review'])<>'{}'::jsonb or jsonb_typeof(row_value->'title') is distinct from 'string' or jsonb_typeof(row_value->'requires_review') is distinct from 'boolean' or jsonb_typeof(row_value->'depends_on') is distinct from 'array' then raise exception 'invalid workflow step' using errcode='22023';end if;
  label_value:=btrim(row_value->>'title');
  if length(label_value) not between 3 and 120 or label_value~'[[:cntrl:]]' or jsonb_array_length(row_value->'depends_on')>11 then raise exception 'invalid workflow step' using errcode='22023';end if;
  for dep in select value from jsonb_array_elements(row_value->'depends_on') loop
   if jsonb_typeof(dep) is distinct from 'number' or dep::text!~'^[1-9][0-9]?$' then raise exception 'invalid workflow dependency' using errcode='22023';end if;
   n:=dep::text::int;
   if n>=pos or n=any(deps) then raise exception 'invalid workflow dependency' using errcode='22023';end if;
   deps:=array_append(deps,n);
  end loop;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('title',label_value,'depends_on',to_jsonb(deps),'requires_review',(row_value->>'requires_review')::boolean));
 end loop;return normalized;
end $$;
revoke all on function private.workflow_validate_definition(jsonb) from public,anon,authenticated;

create function private.workflow_create_process(t public.workflow_tasks,actor uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare v public.workflow_templates%rowtype;new_id uuid;step jsonb;pos int:=0;
begin
 select p.id into new_id from public.workflow_processes p where p.organization_id=t.organization_id and p.task_id=t.id;
 if found then return new_id;end if;
 select v0.* into v from public.workflow_templates v0 join public.automation_rules r on r.organization_id=v0.organization_id and r.kind=v0.rule_kind
 join public.automation_alerts a on a.organization_id=r.organization_id and a.rule_id=r.id
 where a.organization_id=t.organization_id and a.id=t.alert_id and v0.active;
 if not found then return null;end if;
 insert into public.workflow_processes(organization_id,task_id,template_id,created_by) values(t.organization_id,t.id,v.id,actor)
 on conflict(organization_id,task_id) do nothing returning id into new_id;
 if new_id is null then select id into strict new_id from public.workflow_processes where organization_id=t.organization_id and task_id=t.id;return new_id;end if;
 for step in select value from jsonb_array_elements(v.definition) loop
  pos:=pos+1;
  insert into public.workflow_process_steps(organization_id,process_id,position,title,depends_on,requires_review)
  values(t.organization_id,new_id,pos,step->>'title',array(select value::int from jsonb_array_elements_text(step->'depends_on')),(step->>'requires_review')::boolean);
 end loop;
 insert into public.workflow_process_events(organization_id,process_id,event_kind,actor_id) values(t.organization_id,new_id,'created',actor);
 return new_id;
end $$;
revoke all on function private.workflow_create_process(public.workflow_tasks,uuid) from public,anon,authenticated;
create function private.workflow_process_on_task() returns trigger language plpgsql security invoker set search_path='' as $$
begin perform private.workflow_create_process(new,auth.uid());return new;end $$;
revoke all on function private.workflow_process_on_task() from public,anon,authenticated;
create trigger workflow_process_on_task after insert on public.workflow_tasks for each row execute function private.workflow_process_on_task();

create function private.workflow_process_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;v public.workflow_templates%rowtype;t public.workflow_tasks%rowtype;w public.workflow_processes%rowtype;s public.workflow_process_steps%rowtype;
 answer jsonb;d jsonb;rule_value text;title_value text;note_value text;pos int;expected int;assignee uuid;ev text;process_key uuid;version_value int;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or act is null or act not in ('process.publish','process.retire','process.attach','process.assign','process.submit','process.review','process.cancel') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid process request' using errcode='22023';end if;
 if act in ('process.publish','process.retire','process.cancel','process.review') and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
 perform 1 from public.organizations where id=org for update;
 if not private.has_role(org,case when act in ('process.publish','process.retire','process.cancel','process.review') then array['owner','admin'] else array['owner','admin','accountant'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;
 end if;
 if act='process.publish' then
  if (p-array['rule_kind','title','definition','expected_version'])<>'{}'::jsonb or coalesce(p->>'expected_version','')!~'^[0-9]{1,9}$' then raise exception 'invalid process request' using errcode='22023';end if;
  rule_value:=p->>'rule_kind';title_value:=private.catalog_text(p->>'title',120,true);d:=private.workflow_validate_definition(p->'definition');
  select coalesce(max(version),0) into version_value from public.workflow_templates where organization_id=org and rule_kind=rule_value;
  if version_value<>(p->>'expected_version')::int then raise exception 'workflow template version changed' using errcode='22023';end if;
  update public.workflow_templates set active=false,retired_at=clock_timestamp(),retired_by=actor where organization_id=org and rule_kind=rule_value and active;
  insert into public.workflow_templates(organization_id,rule_kind,version,title,definition,created_by) values(org,rule_value,version_value+1,title_value,d,actor) returning * into v;
  answer:=jsonb_build_object('id',v.id,'version',v.version);
 elsif act='process.retire' then
  if (p-array['id'])<>'{}'::jsonb then raise exception 'invalid process request' using errcode='22023';end if;
  update public.workflow_templates set active=false,retired_at=clock_timestamp(),retired_by=actor where organization_id=org and id=(p->>'id')::uuid and active returning * into strict v;
  answer:=jsonb_build_object('id',v.id);
 elsif act='process.attach' then
  if (p-array['task_id'])<>'{}'::jsonb then raise exception 'invalid process request' using errcode='22023';end if;
  select * into strict t from public.workflow_tasks where organization_id=org and id=(p->>'task_id')::uuid for update;
  if t.status='resolved' then raise exception 'workflow source resolved' using errcode='22023';end if;
  if t.assigned_to is distinct from actor and not private.has_role(org,array['owner','admin']) then raise exception 'not authorized' using errcode='42501';end if;
  process_key:=private.workflow_create_process(t,actor);
  if process_key is null then raise exception 'workflow template unavailable' using errcode='22023';end if;
  answer:=jsonb_build_object('id',process_key);
 else
  select * into strict w from public.workflow_processes where organization_id=org and id=(p->>'id')::uuid for update;
  if w.status<>'active' then raise exception 'workflow process not active' using errcode='22023';end if;
  if coalesce(p->>'revision','')!~'^[1-9][0-9]{0,8}$' then raise exception 'invalid process revision' using errcode='22023';end if;
  expected:=(p->>'revision')::int;note_value:=private.catalog_text(p->>'note',500,true);
  if length(note_value)<5 then raise exception 'workflow note required' using errcode='22023';end if;
  if act='process.cancel' then
   if (p-array['id','revision','note'])<>'{}'::jsonb or w.revision<>expected then raise exception 'workflow process revision changed' using errcode='22023';end if;
   update public.workflow_processes set status='cancelled',finished_at=clock_timestamp(),cancel_reason=note_value,revision=revision+1 where id=w.id;
   insert into public.workflow_process_events(organization_id,process_id,event_kind,actor_id,note) values(org,w.id,'cancelled',actor,note_value);
  else
   if coalesce(p->>'position','')!~'^[1-9][0-9]?$' then raise exception 'invalid workflow position' using errcode='22023';end if;
   pos:=(p->>'position')::int;
   select * into strict s from public.workflow_process_steps where organization_id=org and process_id=w.id and position=pos for update;
   if s.revision<>expected or s.status='completed' then raise exception 'workflow step revision changed' using errcode='22023';end if;
   if exists(select 1 from public.workflow_process_steps x where x.organization_id=org and x.process_id=w.id and x.position=any(s.depends_on) and x.status<>'completed') then raise exception 'workflow dependencies incomplete' using errcode='22023';end if;
   if act='process.assign' then
    if (p-array['id','position','revision','note','assignee'])<>'{}'::jsonb or s.status not in ('pending','in_progress') then raise exception 'invalid workflow assignment' using errcode='22023';end if;
    assignee:=(p->>'assignee')::uuid;
    if assignee is null or ((assignee<>actor or (s.assignee_id is not null and s.assignee_id<>actor)) and not private.has_role(org,array['owner','admin'])) then raise exception 'not authorized' using errcode='42501';end if;
    if not exists(select 1 from public.memberships m where m.organization_id=org and m.user_id=assignee and m.active and m.role in ('owner','admin','accountant')) then raise exception 'workflow assignee unavailable' using errcode='22023';end if;
    update public.workflow_process_steps set status='in_progress',assignee_id=assignee,revision=revision+1 where organization_id=org and process_id=w.id and position=pos;ev:='assigned';
   elsif act='process.submit' then
    if (p-array['id','position','revision','note'])<>'{}'::jsonb or s.status<>'in_progress' or s.assignee_id is distinct from actor then raise exception 'assigned workflow investigator required' using errcode='42501';end if;
    update public.workflow_process_steps set status=case when s.requires_review then 'review_pending' else 'completed' end,submitted_by=actor,submitted_at=clock_timestamp(),completed_at=case when s.requires_review then null else clock_timestamp() end,revision=revision+1 where organization_id=org and process_id=w.id and position=pos;
    ev:=case when s.requires_review then 'submitted' else 'completed' end;
   else
    if (p-array['id','position','revision','note','decision'])<>'{}'::jsonb or s.status<>'review_pending' or coalesce(p->>'decision','') not in ('approve','reject') then raise exception 'invalid workflow review' using errcode='22023';end if;
    if s.submitted_by=actor then raise exception 'independent workflow reviewer required' using errcode='42501';end if;
    if p->>'decision'='approve' then
     update public.workflow_process_steps set status='completed',reviewed_by=actor,completed_at=clock_timestamp(),revision=revision+1 where organization_id=org and process_id=w.id and position=pos;ev:='approved';
    else
     update public.workflow_process_steps set status='in_progress',submitted_by=null,submitted_at=null,reviewed_by=null,revision=revision+1 where organization_id=org and process_id=w.id and position=pos;ev:='rejected';
    end if;
   end if;
   insert into public.workflow_process_events(organization_id,process_id,position,event_kind,actor_id,note) values(org,w.id,pos,ev,actor,note_value);
   update public.workflow_processes set revision=revision+1 where id=w.id;
   if not exists(select 1 from public.workflow_process_steps x where x.organization_id=org and x.process_id=w.id and x.status<>'completed') then
    update public.workflow_processes set status='completed',finished_at=clock_timestamp() where id=w.id;
    insert into public.workflow_process_events(organization_id,process_id,event_kind,actor_id) values(org,w.id,'completed',actor);
   end if;
  end if;
  answer:=jsonb_build_object('id',w.id);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.workflow_process_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.workflow_process_command(uuid,uuid,text,jsonb) to authenticated;
create function public.workflow_process_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.workflow_process_command(org,req,act,p)$$;
revoke all on function public.workflow_process_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.workflow_process_command(uuid,uuid,text,jsonb) to authenticated;
create view public.workflow_process_summary with(security_invoker=true) as
select p.*,v.title,v.version,v.rule_kind,t.status as source_task_status,t.assigned_to as task_assignee,
 a.source_label,(select count(*) from public.workflow_process_steps s where s.organization_id=p.organization_id and s.process_id=p.id) as total_steps,
 (select count(*) from public.workflow_process_steps s where s.organization_id=p.organization_id and s.process_id=p.id and s.status='completed') as completed_steps,
 (select count(*) from public.workflow_process_steps s where s.organization_id=p.organization_id and s.process_id=p.id and s.status='review_pending') as pending_reviews
from public.workflow_processes p join public.workflow_templates v on v.organization_id=p.organization_id and v.id=p.template_id
join public.workflow_tasks t on t.organization_id=p.organization_id and t.id=p.task_id
join public.automation_alerts a on a.organization_id=t.organization_id and a.id=t.alert_id;
create view public.workflow_process_step_status with(security_invoker=true) as
select s.*,not exists(select 1 from public.workflow_process_steps d where d.organization_id=s.organization_id and d.process_id=s.process_id and d.position=any(s.depends_on) and d.status<>'completed') as dependencies_ready
from public.workflow_process_steps s;
revoke all on public.workflow_process_summary,public.workflow_process_step_status from public,anon,authenticated;
grant select on public.workflow_process_summary,public.workflow_process_step_status to authenticated;

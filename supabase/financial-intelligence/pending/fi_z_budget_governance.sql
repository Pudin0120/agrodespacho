begin;
create table public.fi_budget_proposals(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 scenario_id uuid not null,scenario_revision_id uuid not null,
 replaces_budget_id uuid,
 start_month date not null,end_month_exclusive date not null,
 currency_code char(3) not null check(currency_code~'^[A-Z]{3}$'),
 scenario_input_sha256 text not null check(scenario_input_sha256~'^[0-9a-f]{64}$'),
 title text not null check(length(trim(title)) between 3 and 120),
 note text not null check(length(trim(note)) between 5 and 500),
 proposed_by uuid not null references auth.users(id),proposed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,scenario_revision_id),
 foreign key(organization_id,scenario_id,scenario_revision_id) references public.fi_scenario_revisions(organization_id,scenario_id,id),
 foreign key(organization_id,replaces_budget_id) references public.fi_budget_proposals(organization_id,id),
 check(start_month<end_month_exclusive and extract(day from start_month)=1 and extract(day from end_month_exclusive)=1 and end_month_exclusive<=start_month+interval '36 months'),
 check(replaces_budget_id is distinct from id)
);
create index fi_budget_scope_idx on public.fi_budget_proposals(organization_id,start_month,end_month_exclusive);
create index fi_budget_scenario_idx on public.fi_budget_proposals(organization_id,scenario_id,scenario_revision_id);
create index fi_budget_replace_idx on public.fi_budget_proposals(organization_id,replaces_budget_id);
create index fi_budget_proposer_idx on public.fi_budget_proposals(proposed_by);
create table public.fi_budget_decisions(
 organization_id uuid not null,budget_id uuid not null,
 decision text not null check(decision in ('approved','rejected','withdrawn')),
 decided_by uuid not null references auth.users(id),decided_at timestamptz not null default clock_timestamp(),
 note text not null check(length(trim(note)) between 5 and 500),
 primary key(organization_id,budget_id),
 foreign key(organization_id,budget_id) references public.fi_budget_proposals(organization_id,id)
);
create index fi_budget_decider_idx on public.fi_budget_decisions(decided_by);
alter table public.fi_budget_proposals enable row level security;
alter table public.fi_budget_decisions enable row level security;
revoke all on public.fi_budget_proposals,public.fi_budget_decisions from public,anon,authenticated;
grant select on public.fi_budget_proposals,public.fi_budget_decisions to authenticated;
create policy fi_budget_proposal_read on public.fi_budget_proposals for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create policy fi_budget_decision_read on public.fi_budget_decisions for select to authenticated using(private.has_role(organization_id,array['owner','admin','accountant']));
create trigger fi_budget_proposal_immutable before update or delete on public.fi_budget_proposals for each row execute function private.fi_immutable();
create trigger fi_budget_decision_immutable before update or delete on public.fi_budget_decisions for each row execute function private.fi_immutable();

create view public.fi_budget_status with(security_invoker=true) as
select p.*,r.revision scenario_revision,r.created_by scenario_created_by,
 d.decision,d.decided_by,d.decided_at,d.note decision_note,
 successor.id replaced_by_budget_id,
 case when d.decision is null then 'pending'
      when d.decision='approved' and successor.id is not null then 'superseded'
      else d.decision end status
from public.fi_budget_proposals p
join public.fi_scenario_revisions r on r.organization_id=p.organization_id and r.scenario_id=p.scenario_id and r.id=p.scenario_revision_id
left join public.fi_budget_decisions d on d.organization_id=p.organization_id and d.budget_id=p.id
left join lateral(
 select s.id from public.fi_budget_proposals s
 join public.fi_budget_decisions sd on sd.organization_id=s.organization_id and sd.budget_id=s.id and sd.decision='approved'
 where s.organization_id=p.organization_id and s.replaces_budget_id=p.id
 order by sd.decided_at,s.id limit 1
) successor on true;
revoke all on public.fi_budget_status from public,anon,authenticated;
grant select on public.fi_budget_status to authenticated;

create function private.fi_budget_check_scope(org uuid,first_month date,last_month date,cc text,predecessor uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare old public.fi_budget_status%rowtype;
begin
 if predecessor is not null then
  select * into old from public.fi_budget_status where organization_id=org and id=predecessor;
  if not found or old.status<>'approved' then raise exception 'budget predecessor is no longer active' using errcode='40001';end if;
  if old.start_month<>first_month or old.end_month_exclusive<>last_month or old.currency_code<>cc then raise exception 'budget replacement must preserve scope' using errcode='22023';end if;
 end if;
 if exists(select 1 from public.fi_budget_status b where b.organization_id=org and b.status='approved'
 and b.id is distinct from predecessor and b.start_month<last_month and b.end_month_exclusive>first_month)
 then raise exception 'active budget overlaps requested horizon' using errcode='40001';end if;
end $$;
revoke all on function private.fi_budget_check_scope(uuid,date,date,text,uuid) from public,anon,authenticated;

create function private.fi_budget_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();prior private.command_requests%rowtype;
 proposal public.fi_budget_status%rowtype;sr public.fi_scenario_revisions%rowtype;
 source public.fi_scenarios%rowtype;snap public.ledger_close_snapshots%rowtype;
 revision_key uuid;scenario_key uuid;budget_key uuid;predecessor uuid;
 first_month date;last_month date;decision_value text;note_value text;answer jsonb;
begin
 if actor is null or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('fi.budget.propose','fi.budget.decide') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>8000 then raise exception 'invalid budget command' using errcode='22023';end if;
 -- Serialize all financial governance commands at organization level, including replacement decisions.
 perform 1 from public.organizations where id=org for update;
 if not found or not private.has_role(org,array['owner','admin','accountant']) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then
  if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 if jsonb_typeof(p->'note') is distinct from 'string' or length(trim(p->>'note')) not between 5 and 500 then raise exception 'budget decision reason required' using errcode='22023';end if;
 note_value:=trim(p->>'note');
 if act='fi.budget.propose' then
  perform private.fi_event_keys(p,array['scenario_id','scenario_revision_id','replaces_budget_id','title','note']);
  if jsonb_typeof(p->'title') is distinct from 'string' or length(trim(p->>'title')) not between 3 and 120 then raise exception 'invalid budget title' using errcode='22023';end if;
  scenario_key:=(p->>'scenario_id')::uuid;revision_key:=(p->>'scenario_revision_id')::uuid;predecessor:=(p->>'replaces_budget_id')::uuid;
  select * into strict sr from public.fi_scenario_revisions where organization_id=org and scenario_id=scenario_key and id=revision_key;
  select * into strict source from public.fi_scenarios where organization_id=org and id=scenario_key;
  select s.* into strict snap from public.ledger_close_snapshots s join public.fi_classification_status c on c.organization_id=s.organization_id and c.period_id=s.period_id
   where c.organization_id=org and c.id=source.classification_version_id and c.status='approved';
  first_month:=(snap.month_start+interval '1 month')::date;
  last_month:=(first_month+make_interval(months=>sr.months))::date;
  perform private.fi_budget_check_scope(org,first_month,last_month,snap.currency_code,predecessor);
  insert into public.fi_budget_proposals(organization_id,scenario_id,scenario_revision_id,replaces_budget_id,start_month,end_month_exclusive,currency_code,scenario_input_sha256,title,note,proposed_by)
   values(org,scenario_key,revision_key,predecessor,first_month,last_month,snap.currency_code,sr.input_sha256,trim(p->>'title'),note_value,actor) returning id into budget_key;
  answer:=jsonb_build_object('id',budget_key,'status','pending');
 else
  perform private.fi_event_keys(p,array['id','decision','note']);
  budget_key:=(p->>'id')::uuid;
  decision_value:=private.fi_event_choice(p,'decision',array['approved','rejected','withdrawn']);
  select * into strict proposal from public.fi_budget_status where organization_id=org and id=budget_key;
  if proposal.status<>'pending' then raise exception 'budget decision already recorded' using errcode='40001';end if;
  if decision_value='withdrawn' then
   if actor<>proposal.proposed_by then raise exception 'only proposer may withdraw' using errcode='42501';end if;
  else
   if not private.has_role(org,array['owner','admin']) or actor=proposal.proposed_by or actor=proposal.scenario_created_by then raise exception 'independent management review required' using errcode='42501';end if;
   if decision_value='approved' then
    perform private.fi_budget_check_scope(org,proposal.start_month,proposal.end_month_exclusive,proposal.currency_code,proposal.replaces_budget_id);
   end if;
  end if;
  insert into public.fi_budget_decisions(organization_id,budget_id,decision,decided_by,note) values(org,budget_key,decision_value,actor,note_value);
  answer:=jsonb_build_object('id',budget_key,'status',decision_value);
 end if;
 insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);
 return answer;
end $$;
revoke all on function private.fi_budget_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.fi_budget_command(uuid,uuid,text,jsonb) to authenticated;
create function public.fi_budget_command(org uuid,req uuid,act text,p jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.fi_budget_command(org,req,act,p)$$;
revoke all on function public.fi_budget_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fi_budget_command(uuid,uuid,text,jsonb) to authenticated;
commit;

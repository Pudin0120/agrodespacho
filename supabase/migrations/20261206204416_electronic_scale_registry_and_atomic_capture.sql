create table public.scale_devices(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,branch_id uuid not null,
 code text not null check(code~'^[A-Z0-9-]{2,40}$'),name text not null check(length(trim(name)) between 2 and 100),serial_number text not null check(length(trim(serial_number)) between 2 and 100),
 protocol text not null check(protocol in ('stable_gross_csv','stable_gross_ascii')),
 baud_rate integer not null check(baud_rate in (1200,2400,4800,9600,19200,38400,57600,115200)),
 parity text not null check(parity in ('none','even','odd')),data_bits integer not null check(data_bits in (7,8)),stop_bits integer not null check(stop_bits in (1,2)),
 capacity_kg numeric(12,3) not null check(capacity_kg>0),division_kg numeric(12,3) not null check(division_kg>0 and division_kg<=capacity_kg and mod(capacity_kg,division_kg)=0),
 verification_reference text not null check(length(trim(verification_reference)) between 5 and 300),verification_valid_until date not null,
 active boolean not null default true,revision integer not null default 1 check(revision>0),changed_by uuid not null references auth.users(id),changed_at timestamptz not null default clock_timestamp(),
 unique(organization_id,id),unique(organization_id,code),unique(organization_id,serial_number),foreign key(organization_id,branch_id) references public.branches(organization_id,id)
);
create index scale_device_branch_idx on public.scale_devices(organization_id,branch_id);
create index scale_device_actor_idx on public.scale_devices(changed_by);
create table public.scale_capture_evidence(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,device_id uuid not null,ticket_id uuid not null,session_id uuid not null,
 device_revision integer not null,device_snapshot jsonb not null,transport text not null check(transport='browser_serial'),
 gross_frames jsonb not null check(jsonb_typeof(gross_frames)='array'),tare_frames jsonb not null check(jsonb_typeof(tare_frames)='array'),
 gross_kg numeric(12,3) not null check(gross_kg>0),tare_kg numeric(12,3) not null check(tare_kg>=0 and tare_kg<=gross_kg),
 capture_sha256 text not null check(capture_sha256~'^[0-9a-f]{64}$'),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 unique(organization_id,session_id),unique(organization_id,ticket_id),
 foreign key(organization_id,device_id) references public.scale_devices(organization_id,id),
 foreign key(organization_id,ticket_id) references public.weighing_tickets(organization_id,id)
);
create index scale_capture_device_idx on public.scale_capture_evidence(organization_id,device_id);
create index scale_capture_actor_idx on public.scale_capture_evidence(created_by);
do $$declare t text;begin
 foreach t in array array['scale_devices','scale_capture_evidence'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy scale_read on public.%I for select to authenticated using(private.has_role(organization_id,array[''owner'',''admin'',''logistics'',''accountant'']))',t);
 execute format('create trigger scale_audit after insert or update on public.%I for each row execute function private.audit_change()',t);
 end loop;
end $$;
create function private.scale_frame_weight(proto text,raw text) returns numeric language plpgsql immutable security invoker set search_path='' as $$
declare m text[];
begin
 if raw is null or length(raw)>80 then raise exception 'invalid scale frame' using errcode='22023';end if;
 if proto='stable_gross_csv' then m:=regexp_match(raw,'^ST,GS,([+]?[0-9]{1,9}(\.[0-9]{1,3})?),kg$');
 elsif proto='stable_gross_ascii' then m:=regexp_match(raw,'^ST[ ]+GS[ ]+([+]?[0-9]{1,9}(\.[0-9]{1,3})?)[ ]+kg$');
 else raise exception 'unsupported scale protocol' using errcode='22023';end if;
 if m is null then raise exception 'invalid or unstable gross scale frame' using errcode='22023';end if;
 return m[1]::numeric;
end $$;
revoke all on function private.scale_frame_weight(text,text) from public,anon,authenticated;
create function private.scale_stable_window(frames jsonb,proto text,capacity numeric,division numeric,now_value timestamptz) returns jsonb language plpgsql immutable security invoker set search_path='' as $$
declare f jsonb;ms bigint;first_ms bigint;last_ms bigint;w numeric;weight_value numeric;now_ms bigint:=floor(extract(epoch from now_value)*1000);
begin
 if jsonb_typeof(frames) is distinct from 'array' or jsonb_array_length(frames) not between 3 and 10 then raise exception 'three to ten scale samples required' using errcode='22023';end if;
 for f in select value from jsonb_array_elements(frames) loop
  if jsonb_typeof(f) is distinct from 'object' or (f-array['raw','at_ms'])<>'{}'::jsonb or jsonb_typeof(f->'raw') is distinct from 'string' or jsonb_typeof(f->'at_ms') is distinct from 'number' or coalesce(f->>'at_ms','')!~'^[0-9]{13}$' then raise exception 'invalid scale sample' using errcode='22023';end if;
  ms:=(f->>'at_ms')::bigint;
  if ms>now_ms+5000 or ms<now_ms-43200000 or (last_ms is not null and (ms<=last_ms or ms-last_ms>3000)) then raise exception 'invalid or stale scale sample time' using errcode='22023';end if;
  w:=private.scale_frame_weight(proto,f->>'raw');
  if w>capacity or mod(w,division)<>0 then raise exception 'scale reading exceeds capacity or resolution' using errcode='22023';end if;
  if weight_value is not null and w<>weight_value then raise exception 'unstable scale sample window' using errcode='22023';end if;
  weight_value:=w;first_ms:=coalesce(first_ms,ms);last_ms:=ms;
 end loop;
 if last_ms-first_ms not between 500 and 10000 then raise exception 'scale sample window duration invalid' using errcode='22023';end if;
 return jsonb_build_object('weight',weight_value,'first_ms',first_ms,'last_ms',last_ms);
end $$;
revoke all on function private.scale_stable_window(jsonb,text,numeric,numeric,timestamptz) from public,anon,authenticated;
create function private.scale_device_command(org uuid,req uuid,act text,p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); prior private.command_requests%rowtype;d public.scale_devices%rowtype;s record;rid uuid;device_key uuid;session_key uuid;branch_key uuid;rev integer;g jsonb;t jsonb;gross numeric;tare numeric;today date;tz text;current_time_value timestamptz;payload jsonb;answer jsonb;cfg jsonb;note_value text;
begin
 if actor is null or not private.has_role(org,array['owner','admin','logistics']) then raise exception 'not authorized' using errcode='42501';end if;
 if req is null or coalesce(act,'') not in ('scale.configure','scale.capture') or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>16000 then raise exception 'invalid scale command' using errcode='22023';end if;
 select timezone into strict tz from public.organizations where id=org for update;
 current_time_value:=clock_timestamp();today:=(current_time_value at time zone tz)::date;
 if not private.has_role(org,case when act='scale.configure' then array['owner','admin'] else array['owner','admin','logistics'] end) then raise exception 'not authorized' using errcode='42501';end if;
 select * into prior from private.command_requests where organization_id=org and request_id=req;
 if found then if prior.actor_id<>actor or prior.action<>act or prior.payload<>p then raise exception 'idempotency key conflict' using errcode='23505';end if;return prior.result;end if;
 if act='scale.configure' then
  if (p-array['id','revision','branch_id','code','name','serial_number','protocol','baud_rate','parity','data_bits','stop_bits','capacity_kg','division_kg','verification_reference','verification_valid_until','active'])<>'{}'::jsonb or coalesce(p->>'revision','')!~'^[0-9]{1,9}$' or jsonb_typeof(p->'active') is distinct from 'boolean' or coalesce(p->>'capacity_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' or coalesce(p->>'division_kg','')!~'^[0-9]{1,9}(\.[0-9]{1,3})?$' then raise exception 'invalid scale configuration' using errcode='22023';end if;
  device_key:=nullif(p->>'id','')::uuid;rev:=(p->>'revision')::int;branch_key:=(p->>'branch_id')::uuid;
  if not exists(select 1 from public.branches where organization_id=org and id=branch_key and active) then raise exception 'invalid scale branch' using errcode='22023';end if;
  if device_key is null then
   if rev<>0 then raise exception 'scale revision changed' using errcode='22023';end if;
   insert into public.scale_devices(organization_id,branch_id,code,name,serial_number,protocol,baud_rate,parity,data_bits,stop_bits,capacity_kg,division_kg,verification_reference,verification_valid_until,active,changed_by)
   values(org,branch_key,upper(trim(p->>'code')),private.catalog_text(p->>'name',100,true),private.catalog_text(p->>'serial_number',100,true),p->>'protocol',(p->>'baud_rate')::int,p->>'parity',(p->>'data_bits')::int,(p->>'stop_bits')::int,(p->>'capacity_kg')::numeric,(p->>'division_kg')::numeric,private.catalog_text(p->>'verification_reference',300,true),(p->>'verification_valid_until')::date,(p->>'active')::boolean,actor) returning id into rid;
  else
   select * into strict d from public.scale_devices where organization_id=org and id=device_key;
   if d.revision<>rev then raise exception 'scale revision changed' using errcode='22023';end if;
   update public.scale_devices set branch_id=branch_key,code=upper(trim(p->>'code')),name=private.catalog_text(p->>'name',100,true),serial_number=private.catalog_text(p->>'serial_number',100,true),protocol=p->>'protocol',baud_rate=(p->>'baud_rate')::int,parity=p->>'parity',data_bits=(p->>'data_bits')::int,stop_bits=(p->>'stop_bits')::int,capacity_kg=(p->>'capacity_kg')::numeric,division_kg=(p->>'division_kg')::numeric,verification_reference=private.catalog_text(p->>'verification_reference',300,true),verification_valid_until=(p->>'verification_valid_until')::date,active=(p->>'active')::boolean,revision=revision+1,changed_by=actor,changed_at=current_time_value where id=device_key;
   rid:=device_key;
  end if;
 else
  if (p-array['device_id','device_revision','session_id','source_kind','source_id','previous_id','ticket_reference','gross_frames','tare_frames','evidence_id','note'])<>'{}'::jsonb or coalesce(p->>'device_revision','')!~'^[0-9]{1,9}$' then raise exception 'invalid electronic capture' using errcode='22023';end if;
  device_key:=(p->>'device_id')::uuid;session_key:=(p->>'session_id')::uuid;
  if session_key is null then raise exception 'capture session required' using errcode='22023';end if;
  select * into strict d from public.scale_devices where organization_id=org and id=device_key;
  if d.revision<>(p->>'device_revision')::int or not d.active then raise exception 'scale revision changed or inactive' using errcode='22023';end if;
  if d.verification_valid_until<today then raise exception 'scale verification expired' using errcode='22023';end if;
  select * into strict s from public.weighing_sources where organization_id=org and source_kind=p->>'source_kind' and source_id=(p->>'source_id')::uuid;
  if s.branch_id<>d.branch_id or not exists(select 1 from public.branches where organization_id=org and id=d.branch_id and active) then raise exception 'scale branch mismatch' using errcode='22023';end if;
  if exists(select 1 from public.scale_capture_evidence where organization_id=org and session_id=session_key) then raise exception 'scale capture session reused' using errcode='23505';end if;
  g:=private.scale_stable_window(p->'gross_frames',d.protocol,d.capacity_kg,d.division_kg,current_time_value);
  t:=private.scale_stable_window(p->'tare_frames',d.protocol,d.capacity_kg,d.division_kg,current_time_value);
  if not ((g->>'last_ms')::bigint<(t->>'first_ms')::bigint or (t->>'last_ms')::bigint<(g->>'first_ms')::bigint) then raise exception 'gross and tare windows overlap' using errcode='22023';end if;
  if (to_timestamp((g->>'last_ms')::numeric/1000) at time zone tz)::date<>today or (to_timestamp((t->>'last_ms')::numeric/1000) at time zone tz)::date<>today then raise exception 'scale capture requires same local business date' using errcode='22023';end if;
  gross:=(g->>'weight')::numeric;tare:=(t->>'weight')::numeric;
  if gross<=0 or tare>gross then raise exception 'invalid weighing measurement' using errcode='22023';end if;
  payload:=jsonb_build_object('source_kind',p->>'source_kind','source_id',p->>'source_id','previous_id',p->'previous_id','measured_on',today,'scale_name',d.code||' / '||d.name,'ticket_reference',p->>'ticket_reference','gross_kg',gross::text,'tare_kg',tare::text,'evidence_id',p->'evidence_id','note',p->>'note');
  answer:=private.weighing_command(org,gen_random_uuid(),'weighing.record',payload);rid:=(answer->>'id')::uuid;
  cfg:=to_jsonb(d)-array['changed_by','changed_at','organization_id'];
  insert into public.scale_capture_evidence(organization_id,device_id,ticket_id,session_id,device_revision,device_snapshot,transport,gross_frames,tare_frames,gross_kg,tare_kg,capture_sha256,created_by)
  values(org,d.id,rid,session_key,d.revision,cfg,'browser_serial',p->'gross_frames',p->'tare_frames',gross,tare,encode(sha256(convert_to(jsonb_build_object('session_id',session_key,'ticket_id',rid,'device',cfg,'gross',p->'gross_frames','tare',p->'tare_frames')::text,'UTF8')),'hex'),actor);
 end if;
 answer:=jsonb_build_object('id',rid);insert into private.command_requests(organization_id,request_id,actor_id,action,payload,result) values(org,req,actor,act,p,answer);return answer;
end $$;
revoke all on function private.scale_device_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.scale_device_command(uuid,uuid,text,jsonb) to authenticated;
create function public.scale_device_command(org uuid,req uuid,act text,p jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.scale_device_command(org,req,act,p)$$;
revoke all on function public.scale_device_command(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.scale_device_command(uuid,uuid,text,jsonb) to authenticated;

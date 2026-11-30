create index daily_prices_created_by_idx on public.daily_prices(created_by);
create function private.set_price_actor() returns trigger language plpgsql set search_path='' as $$ begin
 if auth.uid() is not null then NEW.created_by:=auth.uid(); end if;
 NEW.created_at:=now(); return NEW;
 end $$;
revoke all on function private.set_price_actor() from public,anon,authenticated;
create trigger price_actor before insert on public.daily_prices for each row execute function private.set_price_actor();
create function private.prevent_key_change() returns trigger language plpgsql set search_path='' as $$ begin
 if (to_jsonb(NEW)->'id') is distinct from (to_jsonb(OLD)->'id') or
 (to_jsonb(NEW)->'party_id') is distinct from (to_jsonb(OLD)->'party_id') or
 (to_jsonb(NEW)->'user_id') is distinct from (to_jsonb(OLD)->'user_id') or
 (to_jsonb(NEW)->'product_id') is distinct from (to_jsonb(OLD)->'product_id') or
 (to_jsonb(NEW)->'created_at') is distinct from (to_jsonb(OLD)->'created_at')
 then raise exception 'record identity is immutable'; end if; return NEW;
 end $$;
revoke all on function private.prevent_key_change() from public,anon,authenticated;
do $$ declare t text; begin foreach t in array array['branches','parties','party_roles','products','presentations','vehicles','driver_profiles','memberships'] loop
 execute format('create trigger key_immutable before update on public.%I for each row execute function private.prevent_key_change()',t); end loop; end $$;
revoke update on public.party_roles from authenticated;

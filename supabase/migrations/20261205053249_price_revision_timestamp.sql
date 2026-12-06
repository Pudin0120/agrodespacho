create or replace function private.set_price_actor() returns trigger language plpgsql set search_path='' as $$
begin
 if auth.uid() is not null then new.created_by:=auth.uid();end if;
 new.created_at:=clock_timestamp();
 return new;
end $$;
create index daily_prices_analytics_revision_idx on public.daily_prices(organization_id,product_id,presentation_id,market,price_date,price_type,currency_code,created_at desc,id desc);

-- Called every couple of days by a scheduled GitHub Action so the free-tier
-- project is never paused for inactivity. Reads nothing, writes nothing.
create function public.keep_alive()
returns timestamptz language sql stable set search_path = '' as $$
  select pg_catalog.now();
$$;
revoke execute on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;

-- Image generation limits. Only the generate function (service role) can read
-- or write these tables, so a signed-in user cannot reset their own count.

create table public.generation_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index generation_usage_user on public.generation_usage (user_id);
create index generation_usage_day on public.generation_usage (created_at);

-- Accounts with no personal allowance (still counted towards the daily cap).
create table public.generation_unlimited (
  user_id uuid primary key references auth.users (id) on delete cascade
);

alter table public.generation_usage enable row level security;
alter table public.generation_unlimited enable row level security;
revoke all on public.generation_usage, public.generation_unlimited from anon, authenticated;

-- Check both limits and record the image in one step. The lock stops several
-- simultaneous requests from all passing the same check.
create function public.reserve_generation(p_user uuid, p_free int, p_daily int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  unlimited boolean;
  used int;
  today int;
  new_id bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('generation_usage'));
  unlimited := exists (select 1 from public.generation_unlimited u where u.user_id = p_user);
  select count(*) into used from public.generation_usage g where g.user_id = p_user;
  if not unlimited and used >= p_free then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'allowance');
  end if;
  select count(*) into today from public.generation_usage g
    where g.created_at >= pg_catalog.date_trunc('day', pg_catalog.now(), 'UTC');
  if today >= p_daily then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily');
  end if;
  insert into public.generation_usage (user_id) values (p_user) returning id into new_id;
  return pg_catalog.jsonb_build_object(
    'ok', true, 'id', new_id,
    'remaining', case when unlimited then null else p_free - used - 1 end);
end $$;

-- Give the image back when generation fails.
create function public.release_generation(p_id bigint)
returns void language sql security definer set search_path = '' as $$
  delete from public.generation_usage where id = p_id;
$$;

revoke execute on function public.reserve_generation(uuid, int, int), public.release_generation(bigint) from public, anon, authenticated;
grant execute on function public.reserve_generation(uuid, int, int), public.release_generation(bigint) to service_role;

-- Fair-use safeguard: at most 200 charts a day per account (UK days).
-- Only stops automated misuse; no real stitcher comes near it.
create table if not exists public.chart_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);
alter table public.chart_usage enable row level security;

create or replace function public.reserve_chart()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  d date := (now() at time zone 'Europe/London')::date;
  n int;
  lim constant int := 200;
begin
  if uid is null then
    return jsonb_build_object('ok', true, 'signedIn', false);
  end if;
  insert into chart_usage (user_id, day, count) values (uid, d, 1)
  on conflict (user_id, day) do update set count = chart_usage.count + 1
  returning count into n;
  if n > lim then
    update chart_usage set count = lim where user_id = uid and day = d;
    return jsonb_build_object('ok', false, 'limit', lim);
  end if;
  return jsonb_build_object('ok', true, 'used', n, 'limit', lim);
end;
$$;

revoke execute on function public.reserve_chart() from public, anon;
grant execute on function public.reserve_chart() to authenticated;

-- Accounts whose pictures storage cleanup never removes (the owner's own work).
create table if not exists public.storage_cleanup_exempt (
  user_id uuid primary key,
  note text,
  created_at timestamptz not null default now()
);
alter table public.storage_cleanup_exempt enable row level security;
revoke all on public.storage_cleanup_exempt from anon, authenticated;
insert into public.storage_cleanup_exempt (user_id, note)
values ('9c661488-73eb-4faf-9dae-e7da031d2c83', 'Delaney (owner): never clean up her pictures')
on conflict (user_id) do nothing;

create or replace function public.unused_design_images(p_days int default 14, p_limit int default 500)
returns table(name text)
language sql stable security definer set search_path to ''
as $function$
  with refs as (
    select coalesce(d.thumbnail_url, '') || ' ' || d.design_meta::text as t from public.designs d
    union all select coalesce(m.thumbnail_url, '') from public.motifs m
    union all select o.order_details::text from public.orders o
  )
  select o.name
  from storage.objects o
  where o.bucket_id = 'designs'
    and o.created_at < pg_catalog.now() - pg_catalog.make_interval(days => greatest(p_days, 7))
    and not exists (select 1 from public.storage_cleanup_exempt e where pg_catalog.split_part(o.name, '/', 1) = e.user_id::text)
    and not exists (select 1 from refs where pg_catalog.strpos(refs.t, o.name) > 0)
  order by o.created_at
  limit least(greatest(p_limit, 0), 1000);
$function$;
revoke all on function public.unused_design_images(int, int) from public, anon, authenticated;
grant execute on function public.unused_design_images(int, int) to service_role;

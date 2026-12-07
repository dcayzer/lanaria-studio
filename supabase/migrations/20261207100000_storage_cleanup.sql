-- Pictures in the designs bucket that nothing uses any more.
--
-- Kept: anything a saved design (thumbnail or design settings, which hold the
-- source picture), a saved motif or an order mentions, and anything newer
-- than p_days. Orders point at designs, so a bought canvas keeps its design
-- and that design's pictures. Only the storage-cleanup function may call this.
create or replace function public.unused_design_images(p_days int default 14, p_limit int default 500)
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  with refs as (
    select coalesce(d.thumbnail_url, '') || ' ' || d.design_meta::text as t from public.designs d
    union all select coalesce(m.thumbnail_url, '') from public.motifs m
    union all select o.order_details::text from public.orders o
  )
  select o.name
  from storage.objects o
  where o.bucket_id = 'designs'
    and o.created_at < pg_catalog.now() - pg_catalog.make_interval(days => greatest(p_days, 7))
    and not exists (select 1 from refs where pg_catalog.strpos(refs.t, o.name) > 0)
  order by o.created_at
  limit least(greatest(p_limit, 0), 1000);
$$;

revoke all on function public.unused_design_images(int, int) from public, anon, authenticated;
grant execute on function public.unused_design_images(int, int) to service_role;

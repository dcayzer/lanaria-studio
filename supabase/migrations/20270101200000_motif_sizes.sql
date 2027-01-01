-- Library motifs in smaller sizes (Delaney, 1 Jan 2027).
--
-- Most library motifs are wider than a 5 x 5 inch canvas. Each can have a
-- Medium and a Small version, charted again from its original picture in its
-- own threads. The motif itself is the Large size and is never changed.
-- A size is shown in the app only once Delaney has approved it. Nobody can
-- write here from the app.
create table public.motif_sizes (
  motif_id uuid not null references public.motifs(id) on delete cascade,
  size text not null check (size in ('small', 'medium')),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  -- { "codes": [thread codes], "rows": ["..AAB"] }, see src/lib/motif-sizes.ts
  art jsonb not null,
  approved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (motif_id, size)
);

grant select on public.motif_sizes to anon, authenticated;
grant all on public.motif_sizes to service_role;

alter table public.motif_sizes enable row level security;

create policy "Anyone can view approved motif sizes"
  on public.motif_sizes for select
  to anon, authenticated
  using (approved);

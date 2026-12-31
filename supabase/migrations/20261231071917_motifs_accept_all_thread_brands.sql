-- A motif can be saved from a chart in any thread brand the app offers
-- (Delaney, 31 Dec 2026). Before this, saving from Silk & Ivory, Pepper Pot
-- or Planet Earth Silk was refused.
alter table public.motifs drop constraint if exists motifs_brand_check;
alter table public.motifs add constraint motifs_brand_check
  check (brand = any (array['appletons', 'dmc', 'silk-ivory', 'pepper-pot', 'planet-earth-silk']::text[]));

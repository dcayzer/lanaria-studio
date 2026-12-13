-- Apply only after the app that stores pictures under "<user id>/" is live.
-- New pictures: only the signed-in owner can add or read them. Pictures from
-- before (under uploads/) stay readable so older saved designs still show.
drop policy if exists designs_insert on storage.objects;
drop policy if exists designs_select on storage.objects;

create policy designs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'designs' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy designs_select_own on storage.objects for select to authenticated
  using (bucket_id = 'designs' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (storage.foldername(name))[1] = 'uploads'));

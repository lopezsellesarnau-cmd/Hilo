-- Hilo: the files of family photos that no longer have their row (plan: vault Senior-App/17-fotos-plan, step 8).
-- A photo deleted by whoever shared it (if the app couldn't remove the file), a deleted account or family
-- (the rows go with it, on delete cascade), an upload that never got its row. privacy-cleanup deletes them every hour.
-- An hour of grace: a photo being shared right now has its file before its row.

create function public.orphan_family_photos(max_files int default 500)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'family-photos'
    and o.created_at < now() - interval '1 hour'
    and not exists (select 1 from public.family_photos p where p.path = o.name)
  limit max_files;
$$;

-- Only the cleanup function (service role) may ask
revoke all on function public.orphan_family_photos(int) from public, anon, authenticated;
grant execute on function public.orphan_family_photos(int) to service_role;

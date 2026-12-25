insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('capone-season-reports', 'capone-season-reports', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

create policy "capone_reports_member_authenticated_download"
on storage.objects for select to authenticated
using (
  bucket_id = 'capone-season-reports'
  and storage.allow_only_operation('object.get_authenticated')
  and exists (
    select 1 from public.capone_team_members as member
    where member.user_id = (select auth.uid())
  )
);

create policy "capone_reports_owner_select"
on storage.objects for select to authenticated
using (
  bucket_id = 'capone-season-reports'
  and exists (
    select 1 from public.capone_team_members as member
    where member.user_id = (select auth.uid()) and member.role = 'owner'
  )
);

create policy "capone_reports_owner_upload"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'capone-season-reports'
  and name ~ '^2027/(spring|summer|autumn|winter)\.pdf$'
  and exists (
    select 1 from public.capone_team_members as member
    where member.user_id = (select auth.uid()) and member.role = 'owner'
  )
);

create policy "capone_reports_owner_update"
on storage.objects for update to authenticated
using (
  bucket_id = 'capone-season-reports'
  and exists (
    select 1 from public.capone_team_members as member
    where member.user_id = (select auth.uid()) and member.role = 'owner'
  )
)
with check (
  bucket_id = 'capone-season-reports'
  and name ~ '^2027/(spring|summer|autumn|winter)\.pdf$'
  and exists (
    select 1 from public.capone_team_members as member
    where member.user_id = (select auth.uid()) and member.role = 'owner'
  )
);

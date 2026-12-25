create table public.capone_2027_season_dossiers (
  id text primary key,
  content jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.capone_2027_season_dossiers enable row level security;
revoke all on public.capone_2027_season_dossiers from public, anon, authenticated;
grant select on public.capone_2027_season_dossiers to authenticated;
grant all on public.capone_2027_season_dossiers to service_role;
create policy capone_2027_dossiers_member_read
on public.capone_2027_season_dossiers for select to authenticated
using (exists (
  select 1 from public.capone_team_members as member
  where member.user_id = (select auth.uid())
));
-- Research content is seeded privately in the CAPONE LAB database, not in this public repository.

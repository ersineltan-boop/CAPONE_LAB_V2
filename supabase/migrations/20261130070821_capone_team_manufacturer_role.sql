begin;

alter table public.capone_team_members
  drop constraint capone_team_members_role_check,
  add constraint capone_team_members_role_check
    check (role in ('owner', 'partner', 'employee', 'manufacturer'));

alter table public.capone_team_notes
  drop constraint capone_team_notes_author_role_check,
  add constraint capone_team_notes_author_role_check
    check (author_role in ('owner', 'partner', 'employee', 'manufacturer'));

create or replace function public.capone_apply_team_member_enrollment()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $function$
declare
  enrollment jsonb := new.raw_app_meta_data -> 'capone_member_enrollment';
  requester uuid;
  handle text;
  member_role text;
  member_name text;
begin
  if enrollment is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and (old.raw_app_meta_data -> 'capone_member_enrollment') is not null then
    return new;
  end if;

  if jsonb_typeof(enrollment) is distinct from 'object' then
    raise exception 'Invalid CAPONE enrollment' using errcode = '22023';
  end if;
  requester := (enrollment ->> 'requested_by')::uuid;
  handle := enrollment ->> 'username';
  member_role := enrollment ->> 'role';
  member_name := enrollment ->> 'display_name';

  if requester is null or handle is null or handle collate "C" !~ '^[a-z][a-z0-9_-]{2,31}$'
    or new.email is distinct from (handle || '@accounts.capone.invalid')
    or member_role is null or member_role not in ('partner', 'employee', 'manufacturer')
    or member_name is null
  then
    raise exception 'Invalid CAPONE enrollment' using errcode = '22023';
  end if;

  -- Hold the owner's membership through this transaction to serialize with revocation.
  perform member.user_id
  from public.capone_team_members as member
  where member.user_id = requester and member.role = 'owner'
  for share;
  if not found then
    raise exception 'CAPONE owner membership is required' using errcode = '42501';
  end if;

  insert into public.capone_team_members (user_id, display_name, role)
  values (new.id, member_name, member_role);
  return new;
end;
$function$;

commit;

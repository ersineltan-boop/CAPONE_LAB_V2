begin;

alter table public.capone_team_saved_products
  add column note text check (
    note is null or (
      char_length(note) between 1 and 4000
      and note = btrim(note)
      and note ~ '[^[:space:]]'
      and translate(note, E'\t\r\n', '') !~ '[[:cntrl:]]'
    )
  );

grant insert (note), update (note) on public.capone_team_saved_products to authenticated;

drop policy capone_team_saved_products_delete_own on public.capone_team_saved_products;
create policy capone_team_saved_products_delete_own_or_owner
  on public.capone_team_saved_products for delete to authenticated
  using (
    user_id = (select auth.uid()) or exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid()) and member.role = 'owner'
    )
  );

create policy capone_team_saved_products_update_note
  on public.capone_team_saved_products for update to authenticated
  using (
    user_id = (select auth.uid()) or exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid()) and member.role = 'owner'
    )
  )
  with check (
    user_id = (select auth.uid()) or exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid()) and member.role = 'owner'
    )
  );

create function public.capone_guard_saved_product_note_update()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $function$
begin
  if old.user_id <> (select auth.uid()) and new.note is not null then
    raise exception 'Only the saver may write a note' using errcode = '42501';
  end if;
  return new;
end;
$function$;
revoke all on function public.capone_guard_saved_product_note_update() from public, anon, authenticated, service_role;
create trigger capone_team_saved_products_guard_note_update
  before update on public.capone_team_saved_products
  for each row execute function public.capone_guard_saved_product_note_update();

grant delete on public.capone_team_notes to authenticated;
create policy capone_team_notes_delete_own_or_owner
  on public.capone_team_notes for delete to authenticated
  using (
    author_id = (select auth.uid()) or exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid()) and member.role = 'owner'
    )
  );

commit;

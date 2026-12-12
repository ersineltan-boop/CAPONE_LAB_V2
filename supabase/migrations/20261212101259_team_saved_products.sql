begin;

create table public.capone_team_saved_products (
  user_id uuid not null,
  model_family_id text not null check (
    char_length(model_family_id) between 1 and 300
    and model_family_id !~ '[[:space:][:cntrl:]]'
  ),
  saver_name text not null,
  saver_username text not null,
  saver_role text not null check (saver_role in ('owner', 'partner', 'employee', 'manufacturer')),
  created_at timestamptz not null default now(),
  primary key (user_id, model_family_id)
);

create index capone_team_saved_products_recent_idx
  on public.capone_team_saved_products (created_at desc, user_id, model_family_id);

alter table public.capone_team_saved_products enable row level security;
revoke all on public.capone_team_saved_products from public, anon, authenticated, service_role;
grant select on public.capone_team_saved_products to authenticated, service_role;
grant insert (model_family_id) on public.capone_team_saved_products to authenticated;
grant delete on public.capone_team_saved_products to authenticated;

create policy capone_team_saved_products_read
  on public.capone_team_saved_products for select to authenticated
  using (
    exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid())
        and (member.role in ('owner', 'partner')
          or public.capone_team_saved_products.user_id = (select auth.uid()))
    )
  );

create policy capone_team_saved_products_insert_own
  on public.capone_team_saved_products for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.capone_team_members as member
      where member.user_id = (select auth.uid())
    )
  );

create policy capone_team_saved_products_delete_own
  on public.capone_team_saved_products for delete to authenticated
  using (user_id = (select auth.uid()));

create function public.capone_set_saved_product_owner()
  returns trigger
  language plpgsql
  security invoker
  set search_path = ''
as $function$
declare
  login_email text := auth.jwt() ->> 'email';
begin
  select member.user_id, member.display_name, member.role
    into new.user_id, new.saver_name, new.saver_role
  from public.capone_team_members as member
  where member.user_id = (select auth.uid());
  if not found then
    raise exception 'Approved CAPONE team membership is required' using errcode = '42501';
  end if;
  if login_email is null or login_email !~ '^[a-z][a-z0-9_-]{2,31}@accounts[.]capone[.]invalid$' then
    raise exception 'CAPONE team login is required' using errcode = '42501';
  end if;
  new.saver_username := split_part(login_email, '@', 1);
  new.created_at := now();
  return new;
end;
$function$;

revoke all on function public.capone_set_saved_product_owner() from public, anon, authenticated, service_role;
create trigger capone_team_saved_products_set_owner
  before insert on public.capone_team_saved_products
  for each row execute function public.capone_set_saved_product_owner();

commit;

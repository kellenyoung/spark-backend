-- Spark teacher accounts. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- Every sign-up gets a profile with approved = false. To approve a teacher,
-- open Table Editor -> profiles and tick "approved" on their row.
-- Teachers can read their own profile and change their display name,
-- but they cannot approve themselves.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Teachers read own profile" on public.profiles;
create policy "Teachers read own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Teachers update own profile" on public.profiles;
create policy "Teachers update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Row-level policies cover which rows; these grants cover which columns.
-- Signed-in users may only ever change display_name, never approved.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Create the profile automatically when someone signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

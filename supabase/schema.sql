-- Spark teacher accounts. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- Spark shares this Supabase project with another app, so everything here is
-- prefixed "spark_" and nothing is attached to auth.users itself: a Spark
-- profile is created by the Spark pages the first time someone signs in to
-- Spark. Sign-ups for the other app are not affected.
--
-- Every Spark profile starts with approved = false. To approve a teacher,
-- open Table Editor -> spark_profiles and tick "approved" on their row.
-- Teachers can create and read their own profile and change their display
-- name, but they cannot approve themselves.

create table if not exists public.spark_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.spark_profiles enable row level security;

drop policy if exists "Spark teachers read own profile" on public.spark_profiles;
create policy "Spark teachers read own profile"
  on public.spark_profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Spark teachers create own profile" on public.spark_profiles;
create policy "Spark teachers create own profile"
  on public.spark_profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Spark teachers update own profile" on public.spark_profiles;
create policy "Spark teachers update own profile"
  on public.spark_profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Row-level policies cover which rows; these grants cover which columns.
-- Signed-in users may only ever set id and display_name, never approved,
-- so every self-created profile starts unapproved.
revoke all on public.spark_profiles from anon, authenticated;
grant select on public.spark_profiles to authenticated;
grant insert (id, display_name) on public.spark_profiles to authenticated;
grant update (display_name) on public.spark_profiles to authenticated;

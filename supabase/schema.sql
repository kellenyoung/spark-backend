-- Spark teacher accounts. Run once in Supabase: SQL Editor -> New query -> paste -> Run.
--
-- Spark shares this Supabase project with another app, so everything here is
-- prefixed "spark_" and nothing is attached to auth.users itself: a Spark
-- profile is created by the Spark pages the first time someone signs in to
-- Spark. Sign-ups for the other app are not affected.
--
-- Interim setup: the Spark pages never send email (sign-up and password
-- reset are off), because email templates are shared with the other app.
--
-- To add a teacher:
--   1. Authentication -> Users -> Add user -> Create new user: their email,
--      a starting password, and tick "Auto Confirm User" (sends no email).
--   2. Table Editor -> spark_profiles -> Insert row: id = the new user's UID
--      (copy it from the Users list), display_name = the name students see,
--      approved = true.
--   3. Send them the email and password yourself.
-- To reset a password, don't use "Send password recovery" (that emails the
-- teacher using the other app's template). Instead run in SQL Editor:
--   update auth.users
--     set encrypted_password = extensions.crypt('NEW-PASSWORD', extensions.gen_salt('bf'))
--     where email = 'teacher@example.com';
-- and send them the new password yourself.
--
-- Anyone else with an account in this project who signs in to Spark gets a
-- pending Spark profile (approved = false) and cannot teach. To approve them,
-- tick "approved" on their row in spark_profiles.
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

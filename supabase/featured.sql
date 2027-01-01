-- Spark homepage: the "Coming in opening week" row.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again; it changes nothing that already exists.
--
-- Each row is one teacher's upcoming class. Only rows with
-- show_on_homepage ticked are visible to the public, and only the columns
-- below: nothing from teacher accounts (emails, approvals) is exposed.
-- The homepage shows real rows as soon as there is at least one; until
-- then it shows the labeled example classes.
--
-- To feature a teacher (after approving them, see schema.sql):
--   1. Optional photo: Storage -> spark-public -> Upload file, then click the
--      file -> Get URL (or Copy URL). A landscape photo works best.
--   2. Table Editor -> spark_featured_classes -> Insert row:
--        teacher_name      the name students see, e.g. Maya Lin
--        title             the class, e.g. Morning Yoga Flow
--        category          yoga, meditation, sound or breath
--        description       optional, one short sentence
--        photo_url         optional, the https:// link from step 1
--        starts_at         optional date and time; empty shows "Opening week"
--        sort_order        optional; lower numbers show first
--        show_on_homepage  tick it to publish
--   3. Save. The homepage picks it up the next time it's opened.
-- To hide a class, untick show_on_homepage (or delete the row).
-- Only the Supabase dashboard can add or change rows; the website can only read.

create table if not exists public.spark_featured_classes (
  id uuid primary key default gen_random_uuid(),
  teacher_name text not null check (char_length(teacher_name) between 1 and 80),
  title text not null check (char_length(title) between 1 and 120),
  category text not null default 'yoga' check (category in ('yoga', 'meditation', 'sound', 'breath')),
  description text not null default '' check (char_length(description) <= 300),
  photo_url text check (photo_url is null or photo_url ~ '^https://'),
  starts_at timestamptz,
  sort_order integer not null default 0,
  show_on_homepage boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.spark_featured_classes enable row level security;

drop policy if exists "Anyone can see featured Spark classes" on public.spark_featured_classes;
create policy "Anyone can see featured Spark classes"
  on public.spark_featured_classes for select
  to anon, authenticated
  using (show_on_homepage);

-- Read-only for the website; the dashboard (which bypasses these) does the writing.
revoke all on public.spark_featured_classes from anon, authenticated;
grant select on public.spark_featured_classes to anon, authenticated;

-- A public folder for teacher and class photos. Public means anyone with a
-- file's link can view it, which is what the homepage needs.
insert into storage.buckets (id, name, public)
values ('spark-public', 'spark-public', true)
on conflict (id) do nothing;

-- Spark scheduled classes: what makes invite links work ahead of time.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Safe to run again. Needs schema.sql (spark_profiles) to have been run first.
--
-- Approved teachers schedule classes from the Create page; each class gets
-- a permanent invite link (join.html?room=c-<id>). Anyone with the link can
-- see the class's title, teacher, time and photo. Only the teacher who made
-- a class can change, delete or start it, and only approved teachers can
-- create one. The teacher's name is always copied from their profile, so it
-- can't be faked.

create table if not exists public.spark_classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  teacher_name text not null default '',
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  starts_at timestamptz not null,
  duration_minutes integer not null default 60 check (duration_minutes between 10 and 240),
  class_image text check (class_image is null or (char_length(class_image) <= 250000 and class_image like 'data:image/%')),
  created_at timestamptz not null default now()
);

create index if not exists spark_classes_starts_at on public.spark_classes (starts_at);
create index if not exists spark_classes_teacher on public.spark_classes (teacher_id, starts_at);

-- Fill in who scheduled it and their display name; never trust the browser for these.
create or replace function public.spark_classes_set_teacher()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.teacher_id := auth.uid();
  else
    new.teacher_id := old.teacher_id;
  end if;
  new.teacher_name := coalesce(
    (select p.display_name from public.spark_profiles p where p.id = new.teacher_id),
    ''
  );
  return new;
end;
$$;

drop trigger if exists spark_classes_set_teacher on public.spark_classes;
create trigger spark_classes_set_teacher
  before insert or update on public.spark_classes
  for each row execute function public.spark_classes_set_teacher();

alter table public.spark_classes enable row level security;

-- Anyone with the link can see a class.
drop policy if exists "Anyone can see Spark classes" on public.spark_classes;
create policy "Anyone can see Spark classes"
  on public.spark_classes for select
  to anon, authenticated
  using (true);

-- Only approved teachers can schedule, and only as themselves.
drop policy if exists "Approved teachers schedule classes" on public.spark_classes;
create policy "Approved teachers schedule classes"
  on public.spark_classes for insert
  to authenticated
  with check (
    teacher_id = (select auth.uid())
    and exists (select 1 from public.spark_profiles p where p.id = (select auth.uid()) and p.approved)
  );

drop policy if exists "Teachers change own classes" on public.spark_classes;
create policy "Teachers change own classes"
  on public.spark_classes for update
  to authenticated
  using (teacher_id = (select auth.uid()))
  with check (teacher_id = (select auth.uid()));

drop policy if exists "Teachers delete own classes" on public.spark_classes;
create policy "Teachers delete own classes"
  on public.spark_classes for delete
  to authenticated
  using (teacher_id = (select auth.uid()));

-- Column access: the public sees the class, not the teacher's account id.
revoke all on public.spark_classes from anon, authenticated;
grant select (id, teacher_name, title, description, starts_at, duration_minutes, class_image)
  on public.spark_classes to anon;
grant select on public.spark_classes to authenticated;
grant insert (title, description, starts_at, duration_minutes, class_image) on public.spark_classes to authenticated;
grant update (title, description, starts_at, duration_minutes, class_image) on public.spark_classes to authenticated;
grant delete on public.spark_classes to authenticated;

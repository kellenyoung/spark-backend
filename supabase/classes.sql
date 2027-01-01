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

-- ---------------------------------------------------------------------------
-- RSVPs: students tap "Save my spot" on the invite page so the teacher knows
-- who's coming. No account needed. A student's browser keeps a random key,
-- which is the only way to change or cancel that RSVP. Only the class's
-- teacher can read the names; nobody can read them through the public API.

create table if not exists public.spark_rsvps (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.spark_classes (id) on delete cascade,
  device_key uuid not null,
  name text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (class_id, device_key)
);

create index if not exists spark_rsvps_class on public.spark_rsvps (class_id, created_at);

alter table public.spark_rsvps enable row level security;

-- Teachers see the RSVPs for their own classes.
drop policy if exists "Teachers see RSVPs for their classes" on public.spark_rsvps;
create policy "Teachers see RSVPs for their classes"
  on public.spark_rsvps for select
  to authenticated
  using (exists (
    select 1 from public.spark_classes c
    where c.id = class_id and c.teacher_id = (select auth.uid())
  ));

revoke all on public.spark_rsvps from anon, authenticated;
grant select on public.spark_rsvps to authenticated;

-- Save (or rename) a spot. Only for classes that haven't finished, and at
-- most 500 per class, so a shared link can't be flooded without limit.
create or replace function public.spark_rsvp(p_class uuid, p_key uuid, p_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean text := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 40);
begin
  if clean = '' or p_key is null then
    raise exception 'A name is needed' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.spark_classes c
    where c.id = p_class
      and c.starts_at + make_interval(mins => c.duration_minutes) > now()
  ) then
    raise exception 'Class not found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.spark_rsvps r where r.class_id = p_class) >= 500
     and not exists (select 1 from public.spark_rsvps r where r.class_id = p_class and r.device_key = p_key) then
    raise exception 'This class is full' using errcode = '53400';
  end if;
  insert into public.spark_rsvps (class_id, device_key, name)
  values (p_class, p_key, clean)
  on conflict (class_id, device_key) do update set name = excluded.name;
end;
$$;

-- Cancel a spot (only with the same browser key that saved it).
create or replace function public.spark_unrsvp(p_class uuid, p_key uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.spark_rsvps where class_id = p_class and device_key = p_key;
$$;

revoke all on function public.spark_rsvp(uuid, uuid, text) from public;
revoke all on function public.spark_unrsvp(uuid, uuid) from public;
grant execute on function public.spark_rsvp(uuid, uuid, text) to anon, authenticated;
grant execute on function public.spark_unrsvp(uuid, uuid) to anon, authenticated;

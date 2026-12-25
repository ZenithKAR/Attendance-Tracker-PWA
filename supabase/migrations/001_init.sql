-- Attendance Tracker PWA — Initial Schema & Row Level Security
-- Note: The `daily-reminder` Edge Function and `parse-timetable` rate limiter
-- use SUPABASE_SERVICE_ROLE_KEY (server-side only; never exposed to clients).

-- =============================================================================
-- 1. Shared Last-Write-Wins BEFORE UPDATE trigger
-- =============================================================================
-- If an incoming update carries an older updated_at than the stored row,
-- return OLD (a safe no-op that satisfies PostgREST — NEVER return NULL).
create or replace function public.enforce_lww_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.updated_at < old.updated_at then
    return old;
  end if;
  return new;
end;
$$;

-- =============================================================================
-- 2. Tables
-- =============================================================================

create table if not exists public.semesters (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  target_pct integer not null default 75 check (target_pct >= 0 and target_pct <= 100),
  holidays jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  check (end_date >= start_date)
);

create index if not exists idx_semesters_user_updated
  on public.semesters (user_id, updated_at);

drop trigger if exists trg_semesters_lww on public.semesters;
create trigger trg_semesters_lww
  before update on public.semesters
  for each row execute function public.enforce_lww_updated_at();

create table if not exists public.subjects (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  semester_id uuid not null references public.semesters(id) on delete cascade,
  name text not null,
  code text not null,
  baseline_attended integer not null default 0 check (baseline_attended >= 0),
  baseline_total integer not null default 0 check (baseline_total >= 0),
  baseline_date date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null
);

create index if not exists idx_subjects_user_updated
  on public.subjects (user_id, updated_at);
create index if not exists idx_subjects_semester
  on public.subjects (semester_id);

drop trigger if exists trg_subjects_lww on public.subjects;
create trigger trg_subjects_lww
  before update on public.subjects
  for each row execute function public.enforce_lww_updated_at();

create table if not exists public.timetable_versions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  semester_id uuid not null references public.semesters(id) on delete cascade,
  effective_from date not null,
  slots jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null
);

create index if not exists idx_timetable_versions_user_updated
  on public.timetable_versions (user_id, updated_at);
create index if not exists idx_timetable_versions_semester_effective
  on public.timetable_versions (semester_id, effective_from desc);

drop trigger if exists trg_timetable_versions_lww on public.timetable_versions;
create trigger trg_timetable_versions_lww
  before update on public.timetable_versions
  for each row execute function public.enforce_lww_updated_at();

create table if not exists public.attendance_logs (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  date date not null,
  slot_id uuid not null,
  slot_index integer not null default 0,
  start_time text not null,
  status text not null check (status in ('PRESENT', 'ABSENT', 'CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  constraint uq_attendance_logs_natural unique (user_id, subject_id, date, slot_id)
);

create index if not exists idx_attendance_logs_user_updated
  on public.attendance_logs (user_id, updated_at);
create index if not exists idx_attendance_logs_date
  on public.attendance_logs (user_id, date);

drop trigger if exists trg_attendance_logs_lww on public.attendance_logs;
create trigger trg_attendance_logs_lww
  before update on public.attendance_logs
  for each row execute function public.enforce_lww_updated_at();

create table if not exists public.push_subscriptions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_user_updated
  on public.push_subscriptions (user_id, updated_at);

drop trigger if exists trg_push_subscriptions_lww on public.push_subscriptions;
create trigger trg_push_subscriptions_lww
  before update on public.push_subscriptions
  for each row execute function public.enforce_lww_updated_at();

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  notify_time text not null default '16:30'
    check (
      notify_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and notify_time >= '16:00'
      and notify_time <= '17:00'
    ),
  timezone text not null default 'UTC',
  last_notified_date date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_settings_user_updated
  on public.user_settings (user_id, updated_at);

drop trigger if exists trg_user_settings_lww on public.user_settings;
create trigger trg_user_settings_lww
  before update on public.user_settings
  for each row execute function public.enforce_lww_updated_at();

-- Helper table for parse-timetable Edge Function per-user rate limiting (10 req / hour).
-- Accessed via service role key inside the Edge Function.
create table if not exists public.parse_rate_limits (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists idx_parse_rate_limits_user_created
  on public.parse_rate_limits (user_id, created_at desc);

-- =============================================================================
-- 3. Row Level Security (every table enabled)
-- =============================================================================

alter table public.semesters enable row level security;
alter table public.subjects enable row level security;
alter table public.timetable_versions enable row level security;
alter table public.attendance_logs enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.user_settings enable row level security;
alter table public.parse_rate_limits enable row level security;

-- semesters
drop policy if exists "semesters_select_own" on public.semesters;
create policy "semesters_select_own" on public.semesters
  for select using (auth.uid() = user_id);
drop policy if exists "semesters_insert_own" on public.semesters;
create policy "semesters_insert_own" on public.semesters
  for insert with check (auth.uid() = user_id);
drop policy if exists "semesters_update_own" on public.semesters;
create policy "semesters_update_own" on public.semesters
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "semesters_delete_own" on public.semesters;
create policy "semesters_delete_own" on public.semesters
  for delete using (auth.uid() = user_id);

-- subjects
drop policy if exists "subjects_select_own" on public.subjects;
create policy "subjects_select_own" on public.subjects
  for select using (auth.uid() = user_id);
drop policy if exists "subjects_insert_own" on public.subjects;
create policy "subjects_insert_own" on public.subjects
  for insert with check (auth.uid() = user_id);
drop policy if exists "subjects_update_own" on public.subjects;
create policy "subjects_update_own" on public.subjects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "subjects_delete_own" on public.subjects;
create policy "subjects_delete_own" on public.subjects
  for delete using (auth.uid() = user_id);

-- timetable_versions
drop policy if exists "timetable_versions_select_own" on public.timetable_versions;
create policy "timetable_versions_select_own" on public.timetable_versions
  for select using (auth.uid() = user_id);
drop policy if exists "timetable_versions_insert_own" on public.timetable_versions;
create policy "timetable_versions_insert_own" on public.timetable_versions
  for insert with check (auth.uid() = user_id);
drop policy if exists "timetable_versions_update_own" on public.timetable_versions;
create policy "timetable_versions_update_own" on public.timetable_versions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "timetable_versions_delete_own" on public.timetable_versions;
create policy "timetable_versions_delete_own" on public.timetable_versions
  for delete using (auth.uid() = user_id);

-- attendance_logs
drop policy if exists "attendance_logs_select_own" on public.attendance_logs;
create policy "attendance_logs_select_own" on public.attendance_logs
  for select using (auth.uid() = user_id);
drop policy if exists "attendance_logs_insert_own" on public.attendance_logs;
create policy "attendance_logs_insert_own" on public.attendance_logs
  for insert with check (auth.uid() = user_id);
drop policy if exists "attendance_logs_update_own" on public.attendance_logs;
create policy "attendance_logs_update_own" on public.attendance_logs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "attendance_logs_delete_own" on public.attendance_logs;
create policy "attendance_logs_delete_own" on public.attendance_logs
  for delete using (auth.uid() = user_id);

-- push_subscriptions
drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions
  for select using (auth.uid() = user_id);
drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions
  for insert with check (auth.uid() = user_id);
drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions
  for delete using (auth.uid() = user_id);

-- user_settings
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own" on public.user_settings
  for select using (auth.uid() = user_id);
drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own" on public.user_settings
  for insert with check (auth.uid() = user_id);
drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own" on public.user_settings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own" on public.user_settings
  for delete using (auth.uid() = user_id);

-- parse_rate_limits (users may only read/manage their own rows; Edge Function uses service role)
drop policy if exists "parse_rate_limits_select_own" on public.parse_rate_limits;
create policy "parse_rate_limits_select_own" on public.parse_rate_limits
  for select using (auth.uid() = user_id);
drop policy if exists "parse_rate_limits_insert_own" on public.parse_rate_limits;
create policy "parse_rate_limits_insert_own" on public.parse_rate_limits
  for insert with check (auth.uid() = user_id);
drop policy if exists "parse_rate_limits_update_own" on public.parse_rate_limits;
create policy "parse_rate_limits_update_own" on public.parse_rate_limits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "parse_rate_limits_delete_own" on public.parse_rate_limits;
create policy "parse_rate_limits_delete_own" on public.parse_rate_limits
  for delete using (auth.uid() = user_id);

-- =============================================================================
-- 4. Optional pg_cron schedule for daily-reminder (uncomment after deploying)
-- =============================================================================
-- Replace <PROJECT_REF> and <CRON_SECRET> before running in Supabase SQL Editor.
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
--
-- select cron.schedule(
--   'daily-attendance-reminder',
--   '*/5 * * * *',
--   $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/daily-reminder',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', '<CRON_SECRET>'
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );

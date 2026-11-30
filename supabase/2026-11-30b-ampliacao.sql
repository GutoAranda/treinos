-- Atualização: sono detalhado e energia no diário, histórico de medicações e hábitos.
-- Rode uma vez no SQL Editor do Supabase. Pode ser rodado de novo sem perder dados.

alter table public.mood_entries add column if not exists bed_time text;
alter table public.mood_entries add column if not exists wake_time text;
alter table public.mood_entries add column if not exists energy smallint check (energy between -2 and 2);

create table if not exists public.medication_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  date date not null,
  medication_name text not null,
  description text not null
);
create index if not exists medication_events_user_date on public.medication_events (user_id, date);

create table if not exists public.habits (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null check (char_length(name) between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.habit_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  habit_id bigint not null references public.habits (id) on delete cascade,
  date date not null,
  unique (user_id, habit_id, date)
);

alter table public.medication_events enable row level security;
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;

drop policy if exists medication_events_own on public.medication_events;
create policy medication_events_own on public.medication_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists habits_own on public.habits;
create policy habits_own on public.habits for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists habit_logs_own on public.habit_logs;
create policy habit_logs_own on public.habit_logs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.medication_events, public.habits, public.habit_logs from anon;
grant select, insert, update, delete on public.medication_events, public.habits, public.habit_logs to authenticated;

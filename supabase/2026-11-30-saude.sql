-- Atualização: tabelas de humor e medicações. Rode uma vez no SQL Editor do Supabase.
-- (O mesmo conteúdo já está incluído em schema.sql para instalações novas.)

-- ===================== Saúde: humor e medicações =====================

-- Registro diário de humor: uma linha por dia.
-- Escalas: 0 = nenhum, 1 = leve, 2 = moderado, 3 = grave.
create table if not exists public.mood_entries (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  date date not null,
  depression smallint not null check (depression between 0 and 3),
  elevation smallint not null check (elevation between 0 and 3),
  irritability smallint not null check (irritability between 0 and 3),
  anxiety smallint not null check (anxiety between 0 and 3),
  sleep_hours numeric check (sleep_hours between 0 and 24),
  alcohol boolean not null default false,
  note text not null default '',
  unique (user_id, date)
);

create table if not exists public.medications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null check (char_length(name) between 1 and 80),
  dose text not null default '',
  times jsonb not null default '[]', -- horários fixos, ex.: ["08:00", "22:00"]
  as_needed boolean not null default false, -- uso "se necessário", sem horário fixo
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.medication_logs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  medication_id bigint not null references public.medications (id) on delete cascade,
  date date not null,
  slot text, -- horário previsto ("08:00"); nulo para dose avulsa
  taken_at timestamptz not null default now()
);
create index if not exists medication_logs_user_date on public.medication_logs (user_id, date);
-- Cada horário previsto só pode ser marcado uma vez por dia.
create unique index if not exists medication_logs_one_per_slot
  on public.medication_logs (user_id, medication_id, date, slot) where slot is not null;

alter table public.mood_entries enable row level security;
alter table public.medications enable row level security;
alter table public.medication_logs enable row level security;

drop policy if exists mood_entries_own on public.mood_entries;
create policy mood_entries_own on public.mood_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists medications_own on public.medications;
create policy medications_own on public.medications for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists medication_logs_own on public.medication_logs;
create policy medication_logs_own on public.medication_logs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.mood_entries, public.medications, public.medication_logs from anon;
grant select, insert, update, delete on public.mood_entries, public.medications, public.medication_logs to authenticated;

-- Treinos: esquema do banco no Supabase.
-- Rode este arquivo inteiro uma vez em: Supabase > SQL Editor > New query > Run.
-- Pode ser rodado de novo sem perder dados.

create table if not exists public.exercises (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade default auth.uid(), -- nulo = exercício da biblioteca padrão
  name text not null check (char_length(name) between 1 and 80),
  muscle_group text not null,
  equipment text not null default 'Outro'
);
create unique index if not exists exercises_name_per_owner
  on public.exercises (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table if not exists public.routines (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null check (char_length(name) between 1 and 80),
  notes text not null default '',
  exercises jsonb not null default '[]', -- [{exercise_id, target_sets, target_reps, rest_seconds}]
  created_at timestamptz not null default now()
);

create table if not exists public.workouts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  routine_id bigint references public.routines (id) on delete set null,
  name text not null,
  notes text not null default '',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  exercises jsonb not null default '[]' -- [{exercise_id, rest_seconds, notes, sets: [{type, weight, reps, done}]}]
);
create index if not exists workouts_user_started on public.workouts (user_id, started_at desc);
-- Só um treino em andamento por pessoa.
create unique index if not exists workouts_one_active on public.workouts (user_id) where finished_at is null;

create table if not exists public.schedule (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  weekday smallint not null check (weekday between 0 and 6),
  routine_id bigint not null references public.routines (id) on delete cascade,
  primary key (user_id, weekday)
);

create table if not exists public.measurements (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  date date not null,
  weight_kg numeric,
  body_fat numeric,
  waist_cm numeric,
  unique (user_id, date)
);

-- Segurança por linha: cada pessoa só enxerga e altera os próprios dados.
-- Sem isto, qualquer um com a chave pública (que fica visível no site) leria tudo.
alter table public.exercises enable row level security;
alter table public.routines enable row level security;
alter table public.workouts enable row level security;
alter table public.schedule enable row level security;
alter table public.measurements enable row level security;

drop policy if exists exercises_read on public.exercises;
create policy exercises_read on public.exercises for select to authenticated
  using (user_id is null or user_id = (select auth.uid()));
drop policy if exists exercises_insert on public.exercises;
create policy exercises_insert on public.exercises for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists exercises_update on public.exercises;
create policy exercises_update on public.exercises for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists exercises_delete on public.exercises;
create policy exercises_delete on public.exercises for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists routines_own on public.routines;
create policy routines_own on public.routines for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists workouts_own on public.workouts;
create policy workouts_own on public.workouts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists schedule_own on public.schedule;
create policy schedule_own on public.schedule for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists measurements_own on public.measurements;
create policy measurements_own on public.measurements for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.exercises, public.routines, public.workouts, public.schedule, public.measurements from anon;
grant select, insert, update, delete on public.exercises, public.routines, public.workouts, public.schedule, public.measurements to authenticated;

-- Biblioteca padrão de exercícios.
insert into public.exercises (user_id, name, muscle_group, equipment)
select null, v.name, v.muscle_group, v.equipment from (values
  ('Supino reto', 'Peito', 'Barra'),
  ('Supino inclinado', 'Peito', 'Barra'),
  ('Supino reto com halteres', 'Peito', 'Halteres'),
  ('Supino inclinado com halteres', 'Peito', 'Halteres'),
  ('Crucifixo', 'Peito', 'Halteres'),
  ('Crossover', 'Peito', 'Cabo'),
  ('Peck deck', 'Peito', 'Máquina'),
  ('Flexão de braço', 'Peito', 'Peso corporal'),
  ('Paralelas', 'Peito', 'Peso corporal'),
  ('Barra fixa', 'Costas', 'Peso corporal'),
  ('Puxada frontal', 'Costas', 'Cabo'),
  ('Puxada com triângulo', 'Costas', 'Cabo'),
  ('Remada curvada', 'Costas', 'Barra'),
  ('Remada unilateral', 'Costas', 'Halteres'),
  ('Remada baixa', 'Costas', 'Cabo'),
  ('Remada cavalinho', 'Costas', 'Barra'),
  ('Pulldown', 'Costas', 'Cabo'),
  ('Levantamento terra', 'Costas', 'Barra'),
  ('Desenvolvimento militar', 'Ombros', 'Barra'),
  ('Desenvolvimento com halteres', 'Ombros', 'Halteres'),
  ('Elevação lateral', 'Ombros', 'Halteres'),
  ('Elevação lateral no cabo', 'Ombros', 'Cabo'),
  ('Elevação frontal', 'Ombros', 'Halteres'),
  ('Crucifixo inverso', 'Ombros', 'Halteres'),
  ('Face pull', 'Ombros', 'Cabo'),
  ('Encolhimento', 'Ombros', 'Halteres'),
  ('Rosca direta', 'Bíceps', 'Barra'),
  ('Rosca alternada', 'Bíceps', 'Halteres'),
  ('Rosca martelo', 'Bíceps', 'Halteres'),
  ('Rosca scott', 'Bíceps', 'Máquina'),
  ('Rosca no cabo', 'Bíceps', 'Cabo'),
  ('Rosca concentrada', 'Bíceps', 'Halteres'),
  ('Tríceps pulley', 'Tríceps', 'Cabo'),
  ('Tríceps corda', 'Tríceps', 'Cabo'),
  ('Tríceps testa', 'Tríceps', 'Barra'),
  ('Tríceps francês', 'Tríceps', 'Halteres'),
  ('Supino fechado', 'Tríceps', 'Barra'),
  ('Mergulho no banco', 'Tríceps', 'Peso corporal'),
  ('Agachamento livre', 'Pernas', 'Barra'),
  ('Agachamento frontal', 'Pernas', 'Barra'),
  ('Agachamento búlgaro', 'Pernas', 'Halteres'),
  ('Leg press', 'Pernas', 'Máquina'),
  ('Hack machine', 'Pernas', 'Máquina'),
  ('Cadeira extensora', 'Pernas', 'Máquina'),
  ('Mesa flexora', 'Pernas', 'Máquina'),
  ('Cadeira flexora', 'Pernas', 'Máquina'),
  ('Stiff', 'Pernas', 'Barra'),
  ('Afundo', 'Pernas', 'Halteres'),
  ('Cadeira adutora', 'Pernas', 'Máquina'),
  ('Cadeira abdutora', 'Pernas', 'Máquina'),
  ('Elevação pélvica', 'Glúteos', 'Barra'),
  ('Glúteo no cabo', 'Glúteos', 'Cabo'),
  ('Panturrilha em pé', 'Panturrilhas', 'Máquina'),
  ('Panturrilha sentado', 'Panturrilhas', 'Máquina'),
  ('Panturrilha no leg press', 'Panturrilhas', 'Máquina'),
  ('Abdominal supra', 'Abdômen', 'Peso corporal'),
  ('Abdominal infra', 'Abdômen', 'Peso corporal'),
  ('Prancha', 'Abdômen', 'Peso corporal'),
  ('Abdominal no cabo', 'Abdômen', 'Cabo'),
  ('Elevação de pernas na barra', 'Abdômen', 'Peso corporal'),
  ('Esteira', 'Cardio', 'Máquina'),
  ('Bicicleta ergométrica', 'Cardio', 'Máquina'),
  ('Elíptico', 'Cardio', 'Máquina'),
  ('Remo ergométrico', 'Cardio', 'Máquina')
) as v (name, muscle_group, equipment)
where not exists (
  select 1 from public.exercises e where e.user_id is null and lower(e.name) = lower(v.name)
);

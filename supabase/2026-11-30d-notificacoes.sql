-- Atualização: notificações (Web Push).
-- Rode uma vez no SQL Editor do Supabase. O agendamento fica em um segundo arquivo, com o segredo preenchido por você.

-- Cada aparelho que ativou as notificações.
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Preferências de lembretes (uma linha por pessoa).
create table if not exists public.notification_settings (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  timezone text not null default 'America/Sao_Paulo',
  vapid_public_key text,
  dose boolean not null default true,
  late boolean not null default true,
  late_minutes integer not null default 45 check (late_minutes between 5 and 240),
  daily boolean not null default true,
  daily_time text not null default '21:00',
  workout boolean not null default false,
  workout_time text not null default '18:00',
  weekly boolean not null default true,
  weekly_time text not null default '18:00'
);

-- Registro do que já foi enviado, para nunca repetir o mesmo aviso. Só a função do servidor acessa.
create table if not exists public.notification_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.push_subscriptions enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_log enable row level security;

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists notification_settings_own on public.notification_settings;
create policy notification_settings_own on public.notification_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.push_subscriptions, public.notification_settings, public.notification_log from anon;
revoke all on public.notification_log from authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.notification_settings to authenticated;

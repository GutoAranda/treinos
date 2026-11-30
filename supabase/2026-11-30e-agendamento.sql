-- Agendamento das notificações: chama a função "notify" a cada minuto.
-- ANTES de rodar: troque COLE_AQUI_O_CRON_SECRET pelo mesmo valor que você salvou no segredo CRON_SECRET
-- da função. Não guarde este arquivo preenchido no repositório.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule(jobid) from cron.job where jobname = 'treinos-notify';

select cron.schedule(
  'treinos-notify',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://kguzghsgvasftowuzmhn.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'COLE_AQUI_O_CRON_SECRET'),
    body := '{}'::jsonb
  );
  $$
);

-- Para parar os avisos:  select cron.unschedule('treinos-notify');

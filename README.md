# Treinos

App pessoal de saúde e treinos: registro de musculação (rotinas, séries, timer de descanso, histórico,
evolução), diário de humor e sono, controle de medicações e medidas corporais.

É um site estático (React + Vite) publicado no **GitHub Pages**, **local-first**: tudo é lido e gravado primeiro
no próprio aparelho (IndexedDB) e sincronizado em segundo plano com o **Supabase**, que guarda a cópia central
e o login. Por isso o app funciona igual com ou sem internet e os dados aparecem em todos os aparelhos.

## Funcionalidades

**Treinos**
- Rotinas com séries, repetições-alvo, descanso por exercício e supersets; plano semanal por dia.
- Registro de treino com valores do treino anterior, tipos de série, anotações e salvamento automático.
- Timer de descanso, aviso de recorde pessoal, sugestão de aumento de carga ao bater a meta,
  reordenação de exercícios e calculadora de anilhas.
- Cardio com tempo e distância; cargas em kg ou lb.
- Biblioteca com 876 exercícios (base aberta free-exercise-db, domínio público): duas fotos alternando para mostrar
  o movimento, passo a passo em português e músculos principais e secundários. Consultável no meio do treino.
- Mapa do corpo com os músculos trabalhados em cada treino e nos últimos 7 dias.
- Pastas de rotinas, duplicar rotina e salvar um treino feito como rotina.
- Treino que se ajusta: sugestão de carga por dupla progressão e por repetições em reserva (RIR), séries de
  aquecimento calculadas, semana de deload sugerida a cada N semanas (metade das séries, ~10% menos carga)
  e volume semanal por grupo muscular contra metas.
- Troca de exercício no meio do treino, anotação fixa e link de execução por exercício.
- Histórico com calendário, treinos editáveis, recordes e gráficos de evolução por exercício.

**Saúde**
- Diário de humor e sono: escalas de 0 a 3, energia, horário de dormir e acordar, anotação.
- Medicações: horários fixos ou "se necessário", doses do dia, adesão, histórico de mudanças
  notificações no celular e lembretes exportáveis para o calendário (.ics).
- Sono importado da exportação do Apple Saúde (ou de um CSV), lido no próprio aparelho.
- Hábitos diários e medidas corporais.
- Visão combinada de 30 dias (humor, sono, doses, treinos) e relatório por período para imprimir ou salvar em PDF.

**Geral**
- Instalável na tela de início e totalmente utilizável sem internet: as alterações ficam em uma fila no aparelho
  e sobem quando a conexão volta. Só o primeiro acesso em cada aparelho exige conexão.
- Backup completo em arquivo (exportar e restaurar) e troca de senha pelo app.

O app é um diário pessoal: não interpreta os dados nem substitui avaliação profissional.

## Configuração (uma vez)

### 1. Supabase

1. No painel do projeto, abra o **SQL Editor**, cole o conteúdo de [`supabase/schema.sql`](supabase/schema.sql)
   e execute. Ele cria as tabelas, as regras de segurança e a biblioteca de exercícios.
   Em um banco já instalado, rode apenas os arquivos de atualização datados da pasta `supabase/` que ainda não rodou.
2. Em **Authentication > Users**, crie o seu usuário (e-mail e senha), já confirmado.
3. Nas configurações de **Authentication**, desative o cadastro de novos usuários, para que ninguém mais
   crie conta no seu projeto.
4. Copie a **URL do projeto** e coloque em `web/.env`, na linha `VITE_SUPABASE_URL=`.

### 2. GitHub Pages

1. Em **Settings > Pages**, escolha **GitHub Actions** como fonte.
2. A cada push na branch `main`, o workflow `.github/workflows/deploy.yml` roda os testes, gera o site e publica.

No plano gratuito do GitHub, o Pages só funciona em repositório **público**.

### 3. Notificações (opcional)

Avisos no celular com o app fechado, enviados por uma função no Supabase que roda a cada minuto.

1. Rode `supabase/2026-11-30d-notificacoes.sql` no SQL Editor.
2. No app, em **Ajustes > Notificações**, toque em "Gerar chaves de notificação" e copie os três valores.
3. No Supabase, em **Edge Functions > Secrets**, crie `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `CRON_SECRET` com esses valores.
4. Crie uma Edge Function chamada `notify`, cole o conteúdo de `supabase/functions/notify.bundle.ts` e desative a
   verificação de JWT dessa função (ela é protegida pelo `CRON_SECRET`).
5. Rode `supabase/2026-11-30e-agendamento.sql`, trocando o marcador pelo seu `CRON_SECRET`.
6. De volta ao app, toque em "Ativar neste aparelho" em cada aparelho.

Lembretes disponíveis, todos opcionais: dose no horário (só se não marcada), um único aviso de dose atrasada,
fechamento do dia (só se faltar algo), treino do dia e resumo semanal. O código-fonte da função fica em
`supabase/functions/notify/`; depois de alterá-lo, rode `npm run build:function` para gerar o arquivo de colar.

## Segurança

- A chave em `web/.env` é a chave **pública** (publishable) do Supabase: ela aparece no site de qualquer
  forma e pode ficar no repositório. **Nunca** coloque a chave secreta (`sb_secret_...` / `service_role`) no código.
- Os dados também ficam guardados no navegador de cada aparelho em que você entra. Sair da conta apaga essa cópia local.
- Quem protege os dados é a segurança por linha (RLS) criada em `supabase/schema.sql`: sem login ninguém lê nada,
  e cada usuário só acessa os próprios registros.

## Desenvolvimento

Requer Node.js 20 ou superior.

```bash
npm install
npm run dev
```

```bash
npm test
```

## Estrutura

- `supabase/schema.sql` — tabelas, regras de segurança e exercícios iniciais.
- `web/src/data/` — camada de dados: `logic.js` (regras e cálculos), `store.js` (operações do app),
  `local-db.js` (réplica no aparelho, fila de envio e sincronização) e `memory-db.js` (motor de consultas em memória).
- `web/src/pages/`, `web/src/components/` — telas e componentes.
- `supabase/functions/notify/` — função de notificações: regras (`logic.js`), execução (`run.js`) e envio Web Push (`webpush.js`).

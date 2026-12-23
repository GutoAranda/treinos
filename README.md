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
- Os dados também ficam guardados no navegador de cada aparelho em que você entra. Sair da conta apaga essa cópia local; o que outra aba guardou depois do aviso de saída espera você entrar de novo.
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

## Integração com o Real e o Manga (mesmo endereço)

Os três apps usam a mesma conta e o mesmo projeto Supabase, e serão publicados no mesmo endereço, cada um numa pasta.
O contrato completo está no `INTEGRACAO.md` do repositório do Real. Do lado do Aranda:

- **Custo planejado nas tarefas.** A Rotina lê os documentos `plan` e `fixed` da tabela `real_docs` e mostra o valor ao
  lado da tarefa que tem custo (`web/src/data/real.js`, itens R1 e R2 do contrato: no `plan`, o item com
  `src: "aranda"` e `ref` igual ao id da tarefa). Se a tabela não existir, a rede cair ou a resposta vier fora do
  formato, a Rotina aparece como sempre foi, sem aviso. A tabela `todos` não muda e não há SQL novo.
- **Custo digitado na tarefa (item R5 do contrato).** Na tela Tarefas, ao criar ("+ Quanto custa?") ou ao tocar numa
  tarefa, há o campo opcional "Quanto custa?". É a única coisa que o Aranda grava em `real_docs`: o item da
  tarefa no documento `plan`, com o id fixo `ar-<id da tarefa>` (cria, muda o valor ou apaga; nunca duplica, nunca toca em custo já lançado, em "não
  gastei" nem em conta fixa do Real). O valor aparece na hora e fica numa fila no aparelho (`<conta>:custos`) até chegar
  ao Real: depende de rede e de as tarefas já terem sido enviadas. A gravação lê o documento, acerta só o item, carimba
  como o Real carimba e confere `updated_at`; se alguém gravou no meio, lê de novo (`aplicarCustos` e `enviarCustos`).
  Roteiro de conferência e capturas: `node scripts/custo-na-rotina.cjs depois` (banco de mentira; nada foi conferido na
  conta de verdade).
- **Atalhos para o Real e o Manga.** As pastas vêm de `web/.env` (`VITE_REAL_BASE=/real/`, `VITE_MANGA_BASE=/manga/`; o
  Aranda fica em `/treinos/`) e são lidas só em `web/src/irmaos.js`. Variável vazia: nenhum atalho ou link é desenhado.
  Só vale caminho absoluto no mesmo site (`/pasta/`). Onde aparecem: no PC, na barra lateral, abaixo das abas; no
  celular e no tablet, numa linha "Outros apps" no fim das telas da Rotina e dos Ajustes. A barra de baixo, de uso
  diário, continua só com as quatro abas.
- **Cada app limpa só o que é dele.** O guardião de arquivos (`web/public/sw.js`) só apaga caches com o prefixo
  `aranda-`. Só resposta em HTML é guardada como página: abrir `manifest.webmanifest` ou um ícone na barra de
  endereço não troca a página guardada (antes trocava, e sem rede o app mostrava o texto do manifesto). Ao abrir sem sessão, ou com outra conta, a réplica de outra conta no aparelho (IndexedDB `treinos`) é
  apagada **se não tiver nada por enviar**; com alteração não enviada ela fica **enxuta**, esperando a mesma conta: só
  a fila de envio (as linhas que faltam enviar), sob o id da conta, e a data em que a espera começou. As tabelas
  (treinos, humor, sono, medicações, medidas, tarefas) saem do aparelho e voltam da conta quando ela entrar
  (`dropIdleCopies` em `web/src/data/local-db.js`). A espera vale por 30 dias (`COPY_WAIT_DAYS`, uma constante só;
  **suposição, aguardando decisão do dono**); depois disso a cópia é apagada com a fila. A tela de entrada avisa que há
  alterações à espera, diz até que dia ficam e tem o botão Descartar. É a mesma regra do Real. O que isso piora: depois
  de uma saída por fora com fila, a conta precisa de internet na primeira abertura (a réplica é baixada de novo), como
  num primeiro acesso. Se a pessoa sair pelo Real ou pelo Manga, eles fazem esse enxugamento sem o Aranda ser aberto.
  O relógio é o do aparelho: se ele for atrasado para antes da data gravada, a espera recomeça de "agora" e o prazo de
  30 dias é renovado (limite aceito; tratar data no futuro como vencida apagaria alteração não enviada de quem só
  acertou o relógio; `waitStart`, em `web/src/data/local-db.js`).
  Ao sair pelo Aranda, a cópia do Real (`real:v1`) e a do Manga (`manga:v1`) perdem o que a conta já tem e guardam o que
  falta enviar (`web/src/vizinhos.js`, igual nos três repositórios; regra no `INTEGRACAO.md` do Real). As fotos de progresso só existem no aparelho e não são apagadas.
- **Duas abas abertas (C9).** A réplica e a fila de envio são uma só para todas as abas da conta. Cada aba grava só a
  diferença dela, numa transação que lê o que está no aparelho; `meta.rev` diz se outra aba gravou, e
  `web/src/abas.js` avisa as outras para relerem (o aviso leva só o id da conta). Um envio por vez entre as abas
  (`navigator.locks`). O aviso de saída conta a fila de todas as abas e volta se aparecer mais alguma coisa com ele
  aberto. Limites: em telas de edição com botão Salvar (rotina, treino antigo), se as duas abas editam o MESMO registro,
  vale a última que salvar; o que foi digitado e ainda não gravado numa aba (até 0,7 s no treino) não entra na conta do
  aviso de saída da outra. Entre aparelhos diferentes nada mudou: vale o último envio, registro a registro.
- **Política de conteúdo (CSP).** Entra no build (`web/src/csp.js`, usado pelo `vite.config.js`): script só do próprio
  site, rede só para o site e o projeto Supabase. Em desenvolvimento (`npm run dev`) não há política.

Roteiros de conferência no navegador, com dados fictícios e Supabase de mentira (precisam do Playwright, que não é
dependência deste repositório): `scripts/conferir-integracao.cjs`, `scripts/troca-de-conta.cjs`,
`scripts/abre-sem-rede.cjs`, `scripts/capturar-entrada.cjs` (tela de entrada com o aviso: capturas, contraste, toque e
sobreposição), `scripts/enderecos-estranhos.cjs` e `scripts/duas-abas.cjs` (duas abas de verdade; monta e serve sozinho). Nada disto foi conferido na conta de verdade.

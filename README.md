# Treinos

App pessoal de saúde e treinos: registro de musculação (rotinas, séries, timer de descanso, histórico,
evolução), diário de humor e sono, controle de medicações e medidas corporais.

É um site estático (React + Vite) publicado no **GitHub Pages**. Os dados e o login ficam no **Supabase**,
então tudo sincroniza entre celular e computador. Não há servidor próprio.

## Funcionalidades

- **Rotinas**: monte treinos com exercícios, séries, repetições-alvo e descanso por exercício.
- **Plano semanal**: associe uma rotina a cada dia da semana; a tela inicial mostra o treino do dia.
- **Registro de treino**: carga e repetições por série, valores do treino anterior ao lado, tipos de série
  (normal, aquecimento, drop set, até a falha), anotações e salvamento automático.
- **Timer de descanso**: inicia ao concluir uma série, com ajuste de ±15s, aviso sonoro e vibração.
- **Histórico**: calendário mensal e detalhe de cada treino (duração, volume, séries).
- **Exercícios**: biblioteca com 64 exercícios, filtro por grupo muscular e exercícios personalizados.
  Cada exercício tem recordes pessoais e gráfico de evolução (1RM estimado, carga máxima, volume).
- **Histórico editável**: corrija nome, data, duração, exercícios e séries de treinos já concluídos.
- **Progresso**: treinos, volume e minutos por semana e séries por grupo muscular.
- **Diário de humor**: registro diário com escalas de 0 a 3, horas de sono e anotação; gráfico de 30 dias
  e exportação em CSV.
- **Medicações**: cadastro com horários fixos ou uso "se necessário", marcação das doses do dia e adesão
  dos últimos 7 dias.
- **Medidas corporais**: peso, gordura e cintura.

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

## Segurança

- A chave em `web/.env` é a chave **pública** (publishable) do Supabase: ela aparece no site de qualquer
  forma e pode ficar no repositório. **Nunca** coloque a chave secreta (`sb_secret_...` / `service_role`) no código.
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
- `web/src/data/` — camada de dados: `logic.js` (regras e cálculos, sem rede) e `store.js` (operações no Supabase).
- `web/src/pages/`, `web/src/components/` — telas e componentes.

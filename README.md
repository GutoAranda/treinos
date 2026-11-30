# Treinos

App pessoal para controle de treinos de musculação: rotinas, registro de séries, timer de descanso,
histórico, gráficos de evolução, plano semanal e medidas corporais.

## Funcionalidades

- **Rotinas**: monte treinos com exercícios, séries, repetições-alvo e descanso por exercício.
- **Plano semanal**: associe uma rotina a cada dia da semana; a tela inicial mostra o treino do dia.
- **Registro de treino**: carga e repetições por série, valores do treino anterior ao lado, tipos de série
  (normal, aquecimento, drop set, até a falha), anotações e salvamento automático.
- **Timer de descanso**: inicia ao concluir uma série, com ajuste de ±15s, aviso sonoro e vibração.
- **Histórico**: calendário mensal e detalhe de cada treino (duração, volume, séries).
- **Exercícios**: biblioteca com mais de 60 exercícios, filtro por grupo muscular e exercícios personalizados.
  Cada exercício tem recordes pessoais e gráfico de evolução (1RM estimado, carga máxima, volume).
- **Progresso**: treinos, volume e minutos por semana, séries por grupo muscular e medidas corporais.

## Como rodar

Requer Node.js 22.5 ou superior (usa o SQLite embutido do Node, sem dependências nativas).

```bash
npm install
npm run build
npm start
```

Abra http://127.0.0.1:3001. Os dados ficam em `data/treinos.db`.

Para desenvolvimento, com recarga automática (frontend em http://localhost:5173):

```bash
npm run dev
```

Testes da API:

```bash
npm test
```

## Configuração

| Variável  | Padrão            | Descrição                                   |
|-----------|-------------------|---------------------------------------------|
| `PORT`    | `3001`            | Porta do servidor                           |
| `HOST`    | `127.0.0.1`       | Use `0.0.0.0` para acessar de outros aparelhos da rede |
| `DB_PATH` | `data/treinos.db` | Caminho do arquivo SQLite                   |

**Atenção:** o app é de usuário único e não tem login. Não o exponha diretamente na internet sem colocar
uma camada de autenticação na frente (proxy com senha, VPN ou similar).

## Estrutura

- `server/` — API REST em Express (`app.js`), esquema e acesso ao SQLite (`db.js`), exercícios iniciais (`seed.js`).
- `web/` — frontend em React + Vite. Em produção, o servidor entrega `web/dist`.

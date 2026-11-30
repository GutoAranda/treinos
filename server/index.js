import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || join(root, 'data', 'treinos.db');

const PASSWORD = process.env.APP_PASSWORD || '';

// Sem login, o app só pode escutar na própria máquina.
const local = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
if (!PASSWORD && !local) {
  console.error('APP_PASSWORD não definida: recusando iniciar em um endereço acessível pela rede. Defina APP_PASSWORD.');
  process.exit(1);
}
if (PASSWORD && PASSWORD.length < 8) {
  console.error('APP_PASSWORD precisa ter ao menos 8 caracteres.');
  process.exit(1);
}

const db = openDb(DB_PATH);
const app = createApp(db, {
  staticDir: join(root, 'web', 'dist'),
  password: PASSWORD,
  trustProxy: process.env.TRUST_PROXY === '1',
});

app.listen(PORT, HOST, () => {
  console.log(`Treinos rodando em http://${HOST}:${PORT} (banco: ${DB_PATH}, senha: ${PASSWORD ? 'ativada' : 'desativada'})`);
});

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '127.0.0.1';
const DB_PATH = process.env.DB_PATH || join(root, 'data', 'treinos.db');

const db = openDb(DB_PATH);
const app = createApp(db, { staticDir: join(root, 'web', 'dist') });

app.listen(PORT, HOST, () => {
  console.log(`Treinos rodando em http://${HOST}:${PORT} (banco: ${DB_PATH})`);
});

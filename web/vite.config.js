import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { cspPlugin } from './src/csp.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_');
  return {
    base: './', // caminhos relativos: funciona em qualquer subpasta do GitHub Pages
    plugins: [react(), cspPlugin(env.VITE_SUPABASE_URL)], // a política de conteúdo entra só no build (ver src/csp.js)
    server: { port: 5173 },
  };
});

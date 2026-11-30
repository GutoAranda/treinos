import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './', // caminhos relativos: funciona em qualquer subpasta do GitHub Pages
  plugins: [react()],
  server: { port: 5173 },
});

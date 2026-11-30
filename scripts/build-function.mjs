// Gera supabase/functions/notify.bundle.ts: a função inteira em um arquivo só, para colar no editor do Supabase.
import { build } from 'esbuild';

await build({
  entryPoints: ['supabase/functions/notify/index.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'supabase/functions/notify.bundle.ts',
  banner: { js: '// ARQUIVO GERADO por "npm run build:function" a partir de supabase/functions/notify/. Não edite à mão.\n// Cole este conteúdo inteiro no editor de Edge Functions do Supabase, na função "notify".\n// @ts-nocheck' },
});

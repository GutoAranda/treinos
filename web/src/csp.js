// Política de conteúdo (CSP) do Aranda, no mesmo molde do Real: só roda script do próprio site, e a rede só fala
// com o próprio site e com o projeto Supabase. Os três apps dividem o endereço: uma falha aqui alcançaria os dados dos outros.
//
// Diferença para o Real: lá a política fica escrita no index.html; aqui ela entra NO BUILD (vite.config.js usa este
// arquivo). Motivo: em desenvolvimento, o plugin do React injeta um script em linha que a política barraria.
// Os scripts em linha do index.html (tema e tela de abertura) entram pelo hash, calculado na hora: não há lista para manter.
// Este arquivo roda no Node (build e testes); não faz parte do app.
import { createHash } from 'node:crypto';

/** A origem do projeto Supabase (https://xxxx.supabase.co), ou '' se o valor não for um endereço https simples. */
export function origemSupabase(url) {
  try {
    const u = new URL(String(url ?? '').trim());
    return u.protocol === 'https:' && !u.username && !u.password && /^[a-z0-9.-]+$/i.test(u.hostname) ? u.origin : '';
  } catch { return ''; }
}

/** O conteúdo dos scripts em linha da página (os que não têm src). */
export const scriptsEmLinha = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, attrs, code]) => !/\bsrc\s*=/i.test(attrs) && code.trim() !== '').map(([, , code]) => code);

/** O texto da política para esta página. */
export function politica(html, supabaseUrl) {
  const hashes = scriptsEmLinha(html).map((code) => `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`);
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'", // estilos em linha do React e da tela de abertura
    "img-src 'self' data: blob:", // fotos de progresso ficam no aparelho (data: e blob:)
    "font-src 'self' data:",
    ["connect-src 'self'", origemSupabase(supabaseUrl)].filter(Boolean).join(' '),
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

/** A página com a política, logo depois do charset e antes de qualquer script. */
export function comPolitica(html, supabaseUrl) {
  if (/http-equiv="Content-Security-Policy"/i.test(html)) throw new Error('A página já tem uma política de conteúdo.');
  const charset = html.match(/<meta charset="[^"]*"\s*\/?>/i);
  if (!charset) throw new Error('index.html sem <meta charset>: não sei onde pôr a política.');
  const at = charset.index + charset[0].length;
  return `${html.slice(0, at)}\n    <meta http-equiv="Content-Security-Policy" content="${politica(html, supabaseUrl)}" />${html.slice(at)}`;
}

/** Plugin do Vite: só no build. */
export const cspPlugin = (supabaseUrl) => ({
  name: 'aranda-csp',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      if (!origemSupabase(supabaseUrl)) console.warn('CSP: VITE_SUPABASE_URL ausente ou fora do formato https; a política só libera o próprio site.');
      return comPolitica(html, supabaseUrl);
    },
  },
});

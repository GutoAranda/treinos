import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'treinos_session';
const SESSION_DAYS = 30;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;

const sha = (s) => createHash('sha256').update(s).digest();
const safeEqual = (a, b) => timingSafeEqual(sha(a), sha(b));

function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/**
 * Proteção por senha única. Sem senha configurada, o app fica aberto (uso local).
 * A sessão é um cookie assinado com chave derivada da senha: sobrevive a reinícios
 * do servidor e é invalidada automaticamente quando a senha muda.
 */
export function createAuth(password) {
  const enabled = !!password;
  const key = enabled ? sha(`treinos-session:${password}`) : null;
  const sign = (exp) => createHmac('sha256', key).update(String(exp)).digest('hex');
  const failures = new Map(); // ip -> { count, resetAt }

  const isAuthenticated = (req) => {
    if (!enabled) return true;
    const [exp, sig] = (readCookie(req, COOKIE) ?? '').split('.');
    if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
    return safeEqual(sig, sign(exp));
  };

  const cookie = (req, value, maxAgeSeconds) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${req.secure ? '; Secure' : ''}`;

  return {
    enabled,
    isAuthenticated,

    session: (req, res) => res.json({ auth_required: enabled, authenticated: isAuthenticated(req) }),

    login: (req, res) => {
      if (!enabled) return res.json({ authenticated: true });
      const now = Date.now();
      const f = failures.get(req.ip);
      if (f && f.resetAt > now && f.count >= MAX_FAILURES) {
        res.set('Retry-After', String(Math.ceil((f.resetAt - now) / 1000)));
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' });
      }
      const given = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!safeEqual(given, password)) {
        const cur = f && f.resetAt > now ? f : { count: 0, resetAt: now + WINDOW_MS };
        cur.count += 1;
        failures.set(req.ip, cur);
        if (failures.size > 5000) for (const [ip, v] of failures) if (v.resetAt <= now) failures.delete(ip);
        return res.status(401).json({ error: 'Senha incorreta.' });
      }
      failures.delete(req.ip);
      const exp = now + SESSION_DAYS * 86400 * 1000;
      res.set('Set-Cookie', cookie(req, `${exp}.${sign(exp)}`, SESSION_DAYS * 86400));
      return res.json({ authenticated: true });
    },

    logout: (req, res) => {
      res.set('Set-Cookie', cookie(req, '', 0));
      res.status(204).end();
    },

    guard: (req, res, next) => {
      if (isAuthenticated(req)) return next();
      return res.status(401).json({ error: 'Sessão expirada. Entre novamente.', auth_required: true });
    },
  };
}

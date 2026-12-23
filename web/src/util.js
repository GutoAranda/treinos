export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WEEKDAYS_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // semana começando na segunda
export const REST_OPTIONS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
export const SET_TYPES = {
  normal: { short: null, label: 'Normal' },
  warmup: { short: 'A', label: 'Aquecimento' },
  drop: { short: 'D', label: 'Drop set' },
  failure: { short: 'F', label: 'Até a falha' },
};

const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
export const fmtNum = (n) => nf.format(n ?? 0);
const nf2 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
/** Horas com até duas casas (ex.: 5,25). */
export const fmtHours = (n) => nf2.format(n ?? 0);

// ---------- Unidade de carga: os dados ficam sempre em kg; a conversão é só na tela ----------
const UNIT_KEY = 'treinos.unit';
const LB_PER_KG = 2.20462;
export const getUnit = () => { try { return localStorage.getItem(UNIT_KEY) === 'lb' ? 'lb' : 'kg'; } catch { return 'kg'; } };
export const setUnit = (unit) => { try { localStorage.setItem(UNIT_KEY, unit); } catch { /* armazenamento indisponível */ } };
/** kg guardado -> número na unidade escolhida. */
export const toDisplay = (kg) => (kg == null || kg === '' ? kg : getUnit() === 'lb' ? Math.round(kg * LB_PER_KG * 10) / 10 : kg);
/** Valor digitado na unidade escolhida -> kg. Mantém vazio/ inválido como está para a validação tratar. */
export const toKg = (value) => {
  if (value == null || value === '') return value;
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) return value;
  return getUnit() === 'lb' ? Math.round((n / LB_PER_KG) * 100) / 100 : n;
};
export const fmtKg = (n) => `${fmtNum(toDisplay(n ?? 0))} ${getUnit()}`;
const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
/** Volume total: sem casas decimais (ninguém precisa de "7.492,5 kg"). */
export const fmtVolume = (n) => `${nf0.format(toDisplay(n ?? 0))} ${getUnit()}`;

export function fmtDuration(sec) {
  const m = Math.max(0, Math.round((sec ?? 0) / 60));
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}min` : `${m}min`;
}

export function fmtClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const fmtRest = (sec) => (sec === 0 ? 'Sem descanso' : sec % 60 === 0 ? `${sec / 60}min` : sec > 60 ? `${Math.floor(sec / 60)}min ${sec % 60}s` : `${sec}s`);

export const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(iso).toLocaleDateString('pt-BR', opts);
export const fmtShort = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
export const fmtTime = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Chave AAAA-MM-DD no fuso local. */
export function dateKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/** Segunda-feira (00:00 local) da semana da data. */
export function startOfWeek(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export const isCardio = (x) => x?.muscle_group === 'Cardio';

export const fmtSet = (s) => {
  if (!s) return '—';
  if (s.minutes != null || s.km != null) {
    return [s.km != null && `${fmtNum(s.km)} km`, s.minutes != null && `${fmtNum(s.minutes)} min`].filter(Boolean).join(' · ');
  }
  if (s.seconds != null) return [s.weight ? fmtKg(s.weight) : null, `${s.seconds} s`].filter(Boolean).join(' × ');
  const w = s.weight ? fmtKg(s.weight) : null;
  const r = s.reps != null ? `${s.reps}` : null;
  if (w && r) return `${w} × ${r}`;
  return w ?? (r ? `${r} reps` : '—');
};

/** Converte as cargas de um treino entre kg (dados) e a unidade da tela. */
export const mapWeights = (workout, fn) => ({
  ...workout,
  exercises: workout.exercises.map((x) => ({ ...x, sets: x.sets.map((s) => ({ ...s, weight: fn(s.weight) })) })),
});

// ---------- Tema: 'system' (segue o aparelho), 'light' ou 'dark' ----------
const THEME_KEY = 'treinos.theme';
export const getTheme = () => { try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch { return 'system'; } };
export function setTheme(theme) {
  try { if (theme === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme); } catch { /* armazenamento indisponível */ }
  if (theme === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', theme);
  // Cor da barra do navegador/celular acompanha o fundo.
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
}

/**
 * O teclado do celular está mesmo na tela? Só o foco num campo não basta: no Android o botão voltar fecha o teclado
 * sem tirar o foco, e no iPhone tocar num botão também não tira. Vale a altura visível: com teclado ela encolhe.
 * `grace`: logo após o foco o teclado ainda está subindo, então conta como aberto. Sem medida de altura, vale o foco.
 */
export const keyboardOpen = ({ typing, grace = false, baseHeight, viewHeight }) =>
  !!typing && (grace || viewHeight == null || baseHeight == null || baseHeight - viewHeight > 120);

/**
 * Quanto o que é fixo no rodapé precisa descer para ficar na borda de baixo da área visível.
 * No iPhone, depois que o teclado fecha, a área visível pode ficar deslocada em relação à página
 * (o rodapé fixo aparece no meio da tela e a barra do topo some). Com zoom de pinça não se mexe em nada.
 */
export const viewportShift = ({ offsetTop = 0, viewHeight, innerHeight, scale = 1 }) => {
  if (viewHeight == null || innerHeight == null || Math.abs(scale - 1) > 0.01) return 0;
  const shift = Math.round(offsetTop + viewHeight - innerHeight);
  return shift > 2 ? shift : 0;
};
/** Até onde a página pode ficar rolada depois que a folga de digitação (extra, em px) sai do rodapé. */
export const scrollAfterKeyboard = ({ scrollY, scrollHeight, innerHeight, extra }) => Math.max(0, Math.min(scrollY, scrollHeight - extra - innerHeight));

/**
 * Área visível da tela (a que sobra acima do teclado): onde começa e quanto mede, para a tela de treino ocupá-la.
 * Com zoom de pinça ou medida inválida, devolve nulo e a tela usa a altura normal.
 */
export const viewportBox = ({ offsetTop = 0, viewHeight, scale = 1 }) => {
  if (!(viewHeight > 100) || Math.abs(scale - 1) > 0.01) return null;
  return { top: Math.max(0, Math.round(offsetTop)), height: Math.round(viewHeight) };
};

/**
 * Link que veio do banco (nota de exercício, por exemplo): só vira href se for http(s).
 * Qualquer outra coisa ("javascript:", "data:", texto solto) devolve nulo e o link não é desenhado.
 */
export const safeUrl = (url) => (typeof url === 'string' && /^https?:\/\/[^\s]+$/i.test(url.trim()) ? url.trim() : null);

/** Busca de vídeos da execução de um exercício (TikTok), usada quando ele não tem ficha própria nem link salvo. */
export const videoSearch = (name) => `https://www.tiktok.com/search?q=${encodeURIComponent(`${name} execução correta`)}`;

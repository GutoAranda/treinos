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
export const fmtKg = (n) => `${fmtNum(n)} kg`;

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

export const fmtSet = (s) => {
  if (!s) return '—';
  const w = s.weight ? `${fmtNum(s.weight)} kg` : null;
  const r = s.reps != null ? `${s.reps}` : null;
  if (w && r) return `${w} × ${r}`;
  return w ?? (r ? `${r} reps` : '—');
};

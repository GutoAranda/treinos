import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { addPhoto } from '../photos.js';
import { dateKey, fmtNum } from '../util.js';
import { BodyFigure } from './BodyMap.jsx';
import { ask } from './Dialog.jsx';
import Icon from './Icon.jsx';

/**
 * Medidas do registro guiado, na ordem em que são perguntadas.
 * `tape`: onde a fita passa na figura de frente [cx, cy, raio]; `view`: enquadramento da figura; `hot`: músculos destacados.
 * Braço, coxa e panturrilha seguem a convenção de medir o lado direito (à esquerda de quem olha a figura).
 */
export const BODY_STEPS = [
  { key: 'weight_kg', label: 'Peso', title: 'Quanto você está pesando?', unit: 'kg', step: 0.1, max: 500, how: 'De manhã, em jejum e depois de ir ao banheiro, com pouca roupa. Sempre na mesma balança.' },
  { key: 'body_fat', label: 'Gordura', title: 'Percentual de gordura', unit: '%', step: 0.1, max: 100, how: 'Se você tem uma balança de bioimpedância ou uma avaliação recente. Se não tem, pule.' },
  { key: 'chest_cm', label: 'Peito', title: 'Peito', unit: 'cm', step: 0.5, max: 300, tape: [362, 400, 124], view: [112, 250, 500, 330], hot: ['chest'], how: 'Fita na altura dos mamilos, passando por baixo das axilas. Meça ao final de uma expiração normal.' },
  { key: 'arm_cm', label: 'Braço', title: 'Braço', unit: 'cm', step: 0.5, max: 300, tape: [208, 440, 34], view: [40, 322, 430, 236], hot: ['biceps', 'triceps'], how: 'Braço direito solto ao lado do corpo. Fita no meio do caminho entre o ombro e o cotovelo, sem contrair.' },
  { key: 'waist_cm', label: 'Cintura', title: 'Cintura', unit: 'cm', step: 0.5, max: 300, tape: [362, 545, 92], view: [112, 400, 500, 330], hot: ['abdominals'], how: 'Na parte mais estreita do tronco, entre a última costela e o osso do quadril. Solte o ar sem encolher a barriga.' },
  { key: 'abdomen_cm', label: 'Abdômen', title: 'Abdômen', unit: 'cm', step: 0.5, max: 300, tape: [362, 610, 98], view: [112, 450, 500, 330], hot: ['abdominals'], how: 'Fita na altura do umbigo, paralela ao chão. Barriga relaxada.' },
  { key: 'hip_cm', label: 'Quadril', title: 'Quadril', unit: 'cm', step: 0.5, max: 300, tape: [362, 700, 120], view: [112, 540, 500, 330], hot: ['glutes', 'abductors'], how: 'Pés juntos. Fita na parte mais larga dos glúteos, paralela ao chão.' },
  { key: 'thigh_cm', label: 'Coxa', title: 'Coxa', unit: 'cm', step: 0.5, max: 300, tape: [292, 860, 62], view: [112, 690, 500, 330], hot: ['quadriceps'], how: 'Coxa direita, no meio do caminho entre a virilha e o joelho. Peso do corpo dividido nas duas pernas.' },
  { key: 'calf_cm', label: 'Panturrilha', title: 'Panturrilha', unit: 'cm', step: 0.5, max: 300, tape: [287, 1120, 42], view: [112, 950, 500, 330], hot: ['calves'], how: 'Em pé, na parte mais larga da panturrilha direita.' },
];
export const POSES = [
  { key: 'front', label: 'Frente', title: 'Foto de frente', tips: ['Corpo relaxado, braços um pouco afastados do tronco', 'Pés na largura do quadril, olhando para a câmera'] },
  { key: 'side', label: 'Lado', title: 'Foto de lado', tips: ['Vire 90°, olhando para a frente', 'Braços soltos ao lado do corpo, sem encolher a barriga'] },
  { key: 'back', label: 'Costas', title: 'Foto de costas', tips: ['Mesma posição da foto de frente, de costas para a câmera', 'Braços um pouco afastados do tronco'] },
];
const SETUP = 'Câmera na altura do umbigo, a uns 2 metros, com a mesma luz e no mesmo lugar da última vez.';
export const poseLabel = (key) => POSES.find((p) => p.key === key)?.label ?? null;

const text = (v) => (v == null || v === '' ? '' : String(v).replace('.', ','));
const value = (s) => { const n = Number(String(s).replace(',', '.')); return s === '' || !Number.isFinite(n) ? null : n; };

/** Figura com a fita desenhada no ponto de medida. */
function TapeFigure({ step }) {
  const [cx, cy, rx] = step.tape;
  return (
    <BodyFigure side="front" view={step.view} load={Object.fromEntries(step.hot.map((m) => [m, 1]))} label={`Onde medir: ${step.label.toLowerCase()}`}>
      <ellipse className="tape" cx={cx} cy={cy} rx={rx} ry={Math.max(9, rx * 0.14)} />
      <circle className="tape-end" cx={cx + rx} cy={cy} r="9" />
    </BodyFigure>
  );
}

/**
 * Registro guiado do corpo: uma medida ou uma pose por tela, todas opcionais, com resumo antes de salvar.
 * `last` é o registro anterior (para mostrar o valor da última vez e a variação).
 */
export default function BodyFlow({ last = null, onClose, onSaved }) {
  const date = dateKey(new Date());
  const [i, setI] = useState(0);
  const [a, setA] = useState(() => Object.fromEntries(BODY_STEPS.map((s) => [s.key, ''])));
  const [shots, setShots] = useState({}); // pose -> { file, url }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const steps = useMemo(() => [...BODY_STEPS.map((s) => ({ ...s, kind: 'measure' })), ...POSES.map((p) => ({ ...p, kind: 'photo' })), { key: 'summary', kind: 'summary', title: 'Registro de hoje' }], []);
  const step = steps[i];
  const touched = Object.values(a).some((v) => v !== '') || Object.keys(shots).length > 0;
  const close = async () => { if (!touched || await ask('Sair sem salvar este registro?')) onClose(); };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  });
  // As prévias das fotos são endereços temporários: liberados ao fechar.
  useEffect(() => () => { for (const s of Object.values(shots)) URL.revokeObjectURL(s.url); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => setI((n) => Math.min(n + 1, steps.length - 1));
  const set = (key, v) => setA((cur) => ({ ...cur, [key]: v }));
  const nudge = (s, dir) => {
    const cur = value(a[s.key]) ?? last?.[s.key] ?? null;
    if (cur == null) return; // sem ponto de partida: a pessoa digita o primeiro valor
    const digits = s.step < 1 ? 1 : 0;
    const v = value(a[s.key]) == null ? cur : Math.min(s.max, Math.max(0, cur + dir * s.step));
    set(s.key, text(Number(v.toFixed(digits))));
  };
  const pickPhoto = (pose) => (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setShots((cur) => { if (cur[pose]) URL.revokeObjectURL(cur[pose].url); return { ...cur, [pose]: { file, url: URL.createObjectURL(file) } }; });
  };
  const dropPhoto = (pose) => setShots((cur) => { const { [pose]: gone, ...rest } = cur; if (gone) URL.revokeObjectURL(gone.url); return rest; });
  const filled = BODY_STEPS.filter((s) => value(a[s.key]) != null);
  const delta = (s) => {
    const now = value(a[s.key]); const before = last?.[s.key];
    if (now == null || before == null) return '';
    const d = Math.round((now - before) * 10) / 10;
    return d === 0 ? 'igual' : `${d > 0 ? '+' : '−'}${fmtNum(Math.abs(d))}`;
  };
  const finish = async () => {
    if (!filled.length && !Object.keys(shots).length) { setError('Informe ao menos uma medida ou uma foto.'); return; }
    setBusy(true);
    try {
      if (filled.length) await api('/measurements', { method: 'POST', body: { date, ...Object.fromEntries(BODY_STEPS.map((s) => [s.key, value(a[s.key])])) } });
      for (const p of POSES) if (shots[p.key]) await addPhoto(shots[p.key].file, date, p.key);
      onSaved();
    } catch (x) { setError(x.message || 'Não foi possível guardar o registro.'); setBusy(false); }
  };

  const answered = step.kind === 'measure' ? value(a[step.key]) != null : step.kind === 'photo' ? !!shots[step.key] : true;
  const before = step.kind === 'measure' ? last?.[step.key] : null;

  return (
    <div className="flow-bg" onClick={close}>
      <div className="flow" role="dialog" aria-modal="true" aria-label="Registro do corpo" onClick={(e) => e.stopPropagation()}>
        <div className="flow-top">
          <button type="button" className="icon-btn" onClick={() => setI(i - 1)} disabled={i === 0} aria-label="Tela anterior"><Icon name="voltar" /></button>
          <div className="flow-bar" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label={`Tela ${i + 1} de ${steps.length}`}>
            {steps.map((s, n) => <i key={s.key} className={n <= i ? 'on' : ''} />)}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Fechar o registro"><Icon name="fechar" /></button>
        </div>

        <div className="flow-body" key={step.key}>
          <p className="eyebrow">Corpo · {step.kind === 'summary' ? 'resumo' : `${i + 1} de ${steps.length - 1} · opcional`}</p>
          <h1>{step.title}</h1>

          {step.kind === 'measure' && (
            <>
              {step.tape && <div className="body-guide"><TapeFigure step={step} /></div>}
              <p className="muted">{step.how}</p>
              <div className="measure-entry">
                <button type="button" onClick={() => nudge(step, -1)} aria-label={`Menos ${text(step.step)} ${step.unit}`}>−</button>
                <label>
                  <input id={`corpo-${step.key}`} type="text" inputMode="decimal" value={a[step.key]} placeholder={before != null ? text(before) : '—'} aria-label={`${step.label} em ${step.unit}`}
                    onChange={(e) => /^\d{0,3}([.,]\d{0,2})?$/.test(e.target.value) && set(step.key, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && next()} />
                  <span>{step.unit}</span>
                </label>
                <button type="button" onClick={() => nudge(step, 1)} aria-label={`Mais ${text(step.step)} ${step.unit}`}>+</button>
              </div>
              {before != null
                ? <p className="center small muted">Da última vez: {fmtNum(before)} {step.unit}. {value(a[step.key]) == null && <button type="button" className="linklike" onClick={() => set(step.key, text(before))}>Continua igual</button>}</p>
                : <p className="center small muted">Primeira vez desta medida.</p>}
            </>
          )}

          {step.kind === 'photo' && (
            <>
              <div className="body-guide pose">
                {shots[step.key] ? <img src={shots[step.key].url} alt={`Sua foto de ${step.label.toLowerCase()}`} /> : <BodyFigure side={step.key} label={`Pose: ${step.label.toLowerCase()}`} />}
              </div>
              {shots[step.key]
                ? <p className="center small muted">Foto escolhida. <button type="button" className="linklike" onClick={() => dropPhoto(step.key)}>Remover</button></p>
                : <ul className="pose-tips">{[...step.tips, SETUP].map((t) => <li key={t}>{t}</li>)}</ul>}
            </>
          )}

          {step.kind === 'summary' && (
            <>
              {filled.length > 0
                ? <div className="tiles">{filled.map((s) => <div key={s.key}><b>{fmtNum(value(a[s.key]))}<small> {s.unit}</small></b><span>{s.label}{delta(s) ? ` · ${delta(s)}` : ''}</span></div>)}</div>
                : <p className="muted">Nenhuma medida informada.</p>}
              <div className="pose-row">
                {POSES.map((p) => (
                  <button type="button" key={p.key} className={`pose-slot${shots[p.key] ? ' has' : ''}`} onClick={() => setI(steps.findIndex((s) => s.key === p.key))} aria-label={`${p.label}: ${shots[p.key] ? 'foto escolhida' : 'sem foto'}. Tocar para voltar a esta pose.`}>
                    {shots[p.key] ? <img src={shots[p.key].url} alt="" /> : <BodyFigure side={p.key} label="" />}
                    <span>{p.label}{shots[p.key] ? '' : ' · sem foto'}</span>
                  </button>
                ))}
              </div>
              <p className="muted small">As medidas acompanham a sua conta. As fotos ficam guardadas só neste aparelho.</p>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="flow-foot">
          {step.kind === 'photo' && !shots[step.key] && (
            <>
              <label className="btn primary block">Tirar foto<input type="file" accept="image/*" capture="environment" hidden onChange={pickPhoto(step.key)} aria-label={`Tirar a foto de ${step.label.toLowerCase()}`} /></label>
              <div className="row">
                <label className="btn grow">Da galeria<input type="file" accept="image/*" hidden onChange={pickPhoto(step.key)} aria-label={`Escolher da galeria a foto de ${step.label.toLowerCase()}`} /></label>
                <button type="button" className="btn ghost grow" onClick={next}>Pular</button>
              </div>
            </>
          )}
          {step.kind === 'summary' && <button type="button" className="btn primary block" onClick={finish} disabled={busy}>{busy ? 'Guardando…' : 'Salvar registro'}</button>}
          {(step.kind === 'measure' || (step.kind === 'photo' && shots[step.key])) && <button type="button" className="btn primary block" onClick={next}>{answered ? 'Próxima' : 'Pular'}</button>}
        </div>
      </div>
    </div>
  );
}

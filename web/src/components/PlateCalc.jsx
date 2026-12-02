import { useState } from 'react';
import { fmtNum, getUnit } from '../util.js';
import Icon from './Icon.jsx';

const PLATES = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] };

/** Anilhas por lado para chegar à carga total, usando primeiro as mais pesadas. */
export function platesPerSide(total, bar, sizes) {
  let rest = Math.round(((total - bar) / 2) * 1000) / 1000;
  const plates = [];
  for (const p of sizes) {
    while (rest >= p - 1e-9) { plates.push(p); rest = Math.round((rest - p) * 1000) / 1000; }
  }
  return { plates, missing: Math.max(0, rest) };
}

export default function PlateCalc({ initial, onClose }) {
  const unit = getUnit();
  const [total, setTotal] = useState(initial ?? '');
  const [bar, setBar] = useState(unit === 'lb' ? 45 : 20);
  const t = Number(String(total).replace(',', '.'));
  const b = Number(String(bar).replace(',', '.'));
  const valid = Number.isFinite(t) && Number.isFinite(b) && t >= b && b >= 0;
  const result = valid ? platesPerSide(t, b, PLATES[unit]) : null;
  const grouped = result ? [...new Set(result.plates)].map((p) => [p, result.plates.filter((x) => x === p).length]) : [];
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ height: 'auto' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Calculadora de anilhas">
        <div className="row between">
          <h2>Calculadora de anilhas</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button>
        </div>
        <div className="row">
          <label className="field grow">Carga total ({unit})
            <input type="number" inputMode="decimal" step="any" min="0" value={total} onChange={(e) => setTotal(e.target.value)} autoFocus />
          </label>
          <label className="field grow">Barra ({unit})
            <input type="number" inputMode="decimal" step="any" min="0" value={bar} onChange={(e) => setBar(e.target.value)} />
          </label>
        </div>
        <div className="card" aria-live="polite">
          {!valid && <p className="muted">Informe uma carga total maior ou igual ao peso da barra.</p>}
          {valid && result.plates.length === 0 && <p>Só a barra.</p>}
          {valid && result.plates.length > 0 && (
            <>
              <p className="muted small">Em cada lado da barra:</p>
              <p style={{ fontSize: '1.2rem', fontWeight: 700 }} className="tabnum">{grouped.map(([p, n]) => `${n} × ${fmtNum(p)}`).join('  +  ')}</p>
            </>
          )}
          {valid && result.missing > 0 && <p className="small" style={{ color: 'var(--warn)' }}>Sobram {fmtNum(result.missing * 2)} {unit} que não fecham com as anilhas padrão.</p>}
        </div>
      </div>
    </div>
  );
}

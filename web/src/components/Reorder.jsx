import { useRef } from 'react';

/**
 * Lista que se reordena arrastando pela alça (⠿). Funciona com dedo e com mouse; a rolagem da página
 * continua normal fora da alça. No teclado, com o foco na alça, as setas para cima e para baixo movem o item.
 *
 * Com `hold`, no toque é preciso segurar a alça por um instante antes de arrastar: evita mover um item sem querer
 * ao rolar a tela ou esbarrar na alça.
 *
 * renderItem(item, índice, alça) devolve o conteúdo; `alça` é o botão pronto para ser colocado onde convier.
 */
const HOLD_MS = 280;
const HOLD_SLOP = 8;

/** Área que rola em volta da lista: um ancestral com rolagem própria, ou nulo quando é a página que rola. */
const scrollBox = (el) => {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  return null;
};
const sy = (sc) => (sc ? sc.scrollTop : window.scrollY);

export default function SortList({ items, keyOf, onMove, renderItem, className = '', itemClassName = '', as: Tag = 'div', label = 'item', hold = false }) {
  const list = useRef(null);
  const drag = useRef(null);
  const pending = useRef(null);
  const cancelPending = () => { if (pending.current) { clearTimeout(pending.current.timer); pending.current.el.classList.remove('arming'); pending.current = null; } };

  const children = () => [...list.current.children];
  const clear = () => {
    for (const el of children()) { el.style.transform = ''; el.style.transition = ''; el.classList.remove('dragging'); }
    document.body.classList.remove('sorting');
    if (drag.current?.timer) clearInterval(drag.current.timer);
    drag.current = null;
  };

  const layout = (clientY) => {
    const d = drag.current;
    const dy = clientY - d.startY + (sy(d.sc) - d.scrollY);
    const me = d.rects[d.from];
    // A posição de referência é a do dedo: com cartões altos, o item troca de lugar quando o dedo cruza o meio do vizinho.
    const center = clientY + sy(d.sc);
    let to = d.from;
    children().forEach((el, j) => {
      if (j === d.from) { el.style.transform = `translateY(${dy}px)`; return; }
      const r = d.rects[j];
      const mid = r.top + r.height / 2;
      let shift = 0;
      if (j < d.from && center < mid) { shift = me.height + d.gap; to -= 1; }
      if (j > d.from && center > mid) { shift = -(me.height + d.gap); to += 1; }
      el.style.transition = 'transform 0.15s ease-out';
      el.style.transform = shift ? `translateY(${shift}px)` : '';
    });
    d.to = to;
  };

  const down = (i) => (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    try { target.setPointerCapture(e.pointerId); } catch { /* ponteiro já encerrado */ }
    if (hold && e.pointerType !== 'mouse') {
      cancelPending();
      const p = { id: e.pointerId, x: e.clientX, y: e.clientY, el: target };
      target.classList.add('arming');
      p.timer = setTimeout(() => { pending.current = null; target.classList.remove('arming'); begin(i, p.id, p.y); }, HOLD_MS);
      pending.current = p;
      return;
    }
    begin(i, e.pointerId, e.clientY);
  };
  const begin = (i, pointerId, clientY) => {
    const e = { pointerId, clientY };
    const els = children();
    // A lista pode estar numa área com rolagem própria (tela de treino no celular) em vez de rolar a página.
    const sc = scrollBox(list.current);
    const rects = els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top + sy(sc), height: r.height }; });
    const gap = rects.length > 1 ? Math.max(0, rects[1].top - (rects[0].top + rects[0].height)) : 0;
    drag.current = { id: e.pointerId, from: i, to: i, startY: e.clientY, lastY: e.clientY, scrollY: sy(sc), sc, rects, gap };
    els[i].classList.add('dragging');
    document.body.classList.add('sorting');
    navigator.vibrate?.(8);
    // Perto das bordas da tela, a página rola sozinha enquanto o item está sendo arrastado.
    drag.current.timer = setInterval(() => {
      const d = drag.current;
      if (!d) return;
      const edge = 90;
      const box = d.sc ? d.sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const step = d.lastY < box.top + edge ? -12 : d.lastY > box.bottom - edge ? 12 : 0;
      if (step) { (d.sc ?? window).scrollBy(0, step); layout(d.lastY); }
    }, 16);
  };
  const move = (e) => {
    const p = pending.current;
    // Mexeu antes de completar o tempo: era rolagem ou esbarrão, não um arrasto.
    if (p && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > HOLD_SLOP) cancelPending();
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.lastY = e.clientY;
    layout(e.clientY);
  };
  const up = (e) => {
    cancelPending();
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const { from, to } = d;
    clear();
    if (to !== from) onMove(from, to);
  };
  const key = (i) => (e) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = i + step;
    if (to >= 0 && to < items.length) onMove(i, to);
  };

  return (
    <Tag ref={list} className={`sortlist ${className}`}>
      {items.map((item, i) => {
        const handle = (
          <button type="button" className="drag-handle" aria-label={`Mover ${label} ${i + 1} de ${items.length}. Arraste, ou use as setas para cima e para baixo.`}
            onPointerDown={down(i)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { cancelPending(); clear(); }} onContextMenu={(e) => e.preventDefault()} onKeyDown={key(i)}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" /><circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" /></svg>
          </button>
        );
        return <div key={keyOf(item)} className={`sortitem ${itemClassName}`}>{renderItem(item, i, handle)}</div>;
      })}
    </Tag>
  );
}

/** Nova lista com o item da posição `from` levado para `to`. */
export const moved = (list, from, to) => { const next = [...list]; const [x] = next.splice(from, 1); next.splice(to, 0, x); return next; };

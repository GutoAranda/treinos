// Padrões da marca em miniatura, para a faixa no topo de cada aba (azulejos de 30 × 30).
const G = '#F4EFE2';
const enc = (svg) => `url("data:image/svg+xml;utf8,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
const pt = (cx, cy, r, a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
const sol = (x, c = '#D99A06') => `<rect x='${x}' width='30' height='30' fill='${c}'/>${[195, 225, 255, 285, 315, 345].map((a) => { const [x1, y1] = pt(x + 15, 25, 5, a), [x2, y2] = pt(x + 15, 25, 14, a); return `<path d='M${x1} ${y1}L${x2} ${y2}' stroke='${G}' stroke-width='3' stroke-linecap='round'/>`; }).join('')}`;
const onda = (x, c = '#1F4FA8') => `<rect x='${x}' width='30' height='30' fill='${c}'/>${[8, 16, 24].map((y) => `<path d='M${x - 2} ${y}q4 -3 8 0t8 0 8 0 8 0' fill='none' stroke='${G}' stroke-width='2.6'/>`).join('')}`;
const anilha = (x, c = '#D24E2A') => `<rect x='${x}' width='30' height='30' fill='${c}'/><circle cx='${x + 15}' cy='15' r='9' fill='none' stroke='${G}' stroke-width='3'/><circle cx='${x + 15}' cy='15' r='3' fill='${G}'/>`;
const strip = (body, w) => enc(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} 30' width='${w}' height='30'>${body}</svg>`);

export const STRIPS = {
  '': strip(sol(0) + onda(30) + anilha(60), 90),
  rotinas: strip(anilha(0) + anilha(30, '#B8432A'), 60),
  saude: strip(onda(0) + onda(30, '#2A5CB8'), 60),
  agenda: strip(sol(0) + sol(30, '#C48A05'), 60),
};

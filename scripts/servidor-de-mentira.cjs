// Supabase de mentira, em memória, para os roteiros de conferência (Playwright). Tudo aqui é FICTÍCIO.
// Nenhuma requisição sai para a internet: o que não é localhost é respondido aqui ou abortado.
// O build conferido tem de ser feito com um projeto fictício, para nunca tocar o de verdade:
//   VITE_SUPABASE_URL=https://projeto-ficticio.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=chave-ficticia npx vite build web --outDir /tmp/aranda-teste
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const CHAVE_SESSAO = 'sb-projeto-ficticio-auth-token';
const sessao = (uid) => ({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', exp: 4102444800, aud: 'authenticated' })}.x`, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: `r-${uid}`, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: `${uid}@exemplo.test` } });
const quem = (req) => { try { return JSON.parse(Buffer.from((req.headers().authorization || '').split('.')[1], 'base64url').toString()).sub; } catch (e) { return null; } };
const dia = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Tarefas fictícias da Rotina e os documentos do Real que dão custo a algumas delas. */
function dadosFicticios(uid = 'u-a') {
  const hoje = dia(0), amanha = dia(1), mes = hoje.slice(0, 7), t = (id, text, date, done = false) => ({ id, user_id: uid, text, date, done, created_at: `2026-01-01T00:00:${String(id % 60).padStart(2, '0')}Z` });
  return {
    todos: [t(101, 'Cinema com a turma', hoje), t(102, 'Comprar presente do amigo secreto', hoje), t(103, 'Regar as plantas', hoje), t(104, 'Pagar internet fictícia', hoje),
      t(105, 'Levar a bicicleta inventada para a revisão anual completa, com troca de pneus e freios', hoje), t(106, 'Almoço de domingo', hoje, true), t(107, 'Lavar o carro', amanha), t(108, 'Ligar para a oficina', amanha)],
    user_settings: [{ user_id: uid, data: { todo_plan: { 102: { date: hoje, start: 600, dur: 60, remind: 10 } } } }],
    real_docs: [
      { id: 'plan', user_id: uid, updated_at: '2026-01-01T00:00:00+00:00', data: { u: {}, items: [
        { id: 'p1', src: 'aranda', ref: 101, name: '', d: hoje, v: 70, g: 'lazer' }, { id: 'p2', src: 'aranda', ref: 102, name: '', d: hoje, v: 55, g: 'compras' },
        { id: 'p3', src: 'aranda', ref: 105, name: '', d: hoje, v: 1234.56, g: 'compras' }, { id: 'p4', src: 'aranda', ref: 106, name: '', d: hoje, v: 89.9, g: 'lazer', entry: 'e1' },
        { id: 'p5', src: 'aranda', ref: 107, name: '', d: amanha, v: 150, g: 'compras' }, { id: 'p6', src: 'manga', ref: amanha, name: 'Ida ao mercado', d: amanha, v: 260, g: 'mercado' }] } },
      { id: 'fixed', user_id: uid, updated_at: '2026-01-01T00:00:00+00:00', data: { items: [{ id: 'f1', kind: 'conta', name: 'Internet fictícia', v: 119.9, day: 5, task: { [mes]: 104 }, paid: {} }] } },
    ],
  };
}

/**
 * Devolve o tratador de rotas. `contas`: { uid: { tabela: linhas } }. Opções mutáveis em `estado`:
 *   semReal: 'tabela' (real_docs não existe: 404 PGRST205) | 'rede' (cai) | 'torto' (resposta sem sentido) | null
 *   semEnvio: true = toda gravação falha como rede caída
 *   disputa: N = as próximas N gravações condicionais em real_docs não acham a linha (alguém gravou no meio)
 */
function servidor(contas, estado = {}) {
  estado.pedidos = []; estado.gravados = [];
  return async function handler(route) {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname !== 'projeto-ficticio.supabase.co') { estado.pedidos.push(`FORA ${req.method()} ${url.origin}`); return route.abort(); }
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    const uid = quem(req);
    if (url.pathname.startsWith('/auth/v1/token')) { const b = req.postDataJSON() || {}; const id = String(b.refresh_token || '').slice(2); return contas[id] ? json(200, sessao(id)) : json(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'x' }); }
    if (url.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: cors, body: '' });
    if (url.pathname.startsWith('/auth/v1/')) return json(200, sessao(uid).user);
    if (!contas[uid]) return json(401, { message: 'sem sessão' });
    const tabela = url.pathname.replace('/rest/v1/', '');
    estado.pedidos.push(`${req.method()} ${tabela}${url.search}`);
    if (tabela === 'real_docs') {
      if (estado.semReal === 'tabela') return json(404, { code: 'PGRST205', message: "Could not find the table 'public.real_docs' in the schema cache" });
      if (estado.semReal === 'rede') return route.abort('internetdisconnected');
      if (estado.semReal === 'torto') return json(200, [{ id: 'plan', data: { items: 'isto não é uma lista' } }, { id: 'fixed', data: 7 }, null]);
      // Como o PostgREST: filtros id=eq.X, id=in.(a,b), updated_at=eq.T; um objeto só quando quem pede aceita só um.
      const docs = (contas[uid].real_docs ||= []), f = (k) => url.searchParams.get(k);
      const casa = (d) => (!f('id') || (f('id').startsWith('eq.') ? d.id === f('id').slice(3) : f('id').slice(4, -1).split(',').includes(d.id))) && (!f('updated_at') || d.updated_at === f('updated_at').slice(3)) && (!f('user_id') || f('user_id') === `eq.${uid}`);
      if (req.method() === 'GET') { const achados = docs.filter(casa); return /vnd\.pgrst\.object/.test(req.headers().accept || '') ? (achados.length === 1 ? json(200, achados[0]) : json(406, { code: 'PGRST116', message: 'x' })) : json(200, achados); }
      // Gravação (o custo de uma tarefa, a partir da ordem C6): só o plano, e só se a conta ainda está como foi lida.
      if (estado.semEnvio) return route.abort('internetdisconnected');
      const corpo = req.postDataJSON(); estado.gravados.push(`${req.method()} real_docs`);
      if (req.method() === 'POST') { if (docs.some((d) => d.id === corpo.id)) return json(409, { code: '23505', message: 'duplicate key' }); docs.push({ ...corpo, user_id: uid }); return json(201, []); }
      if (req.method() === 'PATCH') { const alvo = docs.filter(casa); if (estado.disputa > 0) { estado.disputa -= 1; return json(200, []); } alvo.forEach((d) => Object.assign(d, corpo)); return json(200, alvo.map((d) => ({ id: d.id }))); }
      return json(405, { message: 'o Aranda só lê e acerta o plano' });
    }
    if (req.method() === 'GET') return json(200, contas[uid][tabela] || []);
    if (estado.semEnvio) return route.abort('internetdisconnected');
    const corpo = req.postDataJSON();
    estado.gravados.push(`${req.method()} ${tabela}`);
    if (req.method() === 'POST') { const linhas = Array.isArray(corpo) ? corpo : [corpo]; const t = (contas[uid][tabela] ||= []); const chave = (url.searchParams.get('on_conflict') || 'id').split(',').filter((k) => k !== 'user_id'); for (const l of linhas) { const i = t.findIndex((x) => chave.every((k) => x[k] != null && x[k] === l[k])); if (i >= 0) t[i] = { ...t[i], ...l }; else t.push({ user_id: uid, ...l }); } return json(201, []); }
    if (req.method() === 'DELETE') { const fs = [...url.searchParams].filter(([, v]) => v.startsWith('eq.')); contas[uid][tabela] = (contas[uid][tabela] || []).filter((x) => !fs.length || !fs.every(([k, v]) => String(x[k]) === v.slice(3))); return json(200, []); }
    return json(200, []);
  };
}

/** Põe a sessão fictícia no navegador antes de a página carregar (uma vez por contexto, se `uid` for dado). */
const entrarComo = (ctx, uid) => ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('__ja')) { sessionStorage.setItem('__ja', '1'); if (s) localStorage.setItem(k, s); } }, [CHAVE_SESSAO, uid ? JSON.stringify(sessao(uid)) : null]);

module.exports = { servidor, dadosFicticios, sessao, entrarComo, dia, CHAVE_SESSAO };

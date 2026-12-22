// Controle de Anuais — app web (PWA). Dados e regras ficam no Supabase.
const SB_URL = 'https://rykiniuhmtgwrudxybog.supabase.co';
const SB_KEY = 'sb_publishable_NQ2JFeZWkXSCO6YurDM4Tw_bXqaBlvm'; // chave pública (segura: o acesso é controlado por RLS)
const sb = supabase.createClient(SB_URL, SB_KEY);
const $app = document.getElementById('app');
const S = { user: null, perfil: null, aba: 'lista', emp: [], listas: {}, cfg: {}, perfis: [], busca: '', filt: {}, ord: {}, permCat: [], papelPerm: [], subUsr: 'usuarios' };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtData = d => { if (!d) return ''; const [y, m, dd] = String(d).split('-'); return `${m}/${dd}/${y}`; };
function toast(t) { const e = document.getElementById('toast'); e.textContent = t; e.classList.add('on'); setTimeout(() => e.classList.remove('on'), 2600); }
const FUSO = 'America/Fortaleza'; // o mesmo fuso usado pelo banco para "atrasado" e "vence hoje"
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: FUSO }); // yyyy-mm-dd em Fortaleza

// ---------- Autenticação ----------
// Um único "ouvinte" de login, registrado uma vez só (antes era registrado de novo a cada iniciar()).
// O setTimeout segue a recomendação do Supabase de não chamar o cliente direto dentro do callback.
let recuperando = /type=recovery/.test(location.hash); // chegou pelo link de "redefinir senha"
sb.auth.onAuthStateChange((ev, s) => setTimeout(() => aoMudarLogin(ev, s), 0));
function aoMudarLogin(ev, s) {
  const novo = s?.user || null;
  if (ev === 'SIGNED_OUT') recuperando = false;
  if (ev === 'PASSWORD_RECOVERY' || (recuperando && novo)) { recuperando = true; S.user = novo; return telaNovaSenha(); }
  if (ev === 'INITIAL_SESSION' || novo?.id !== S.user?.id) { S.user = novo; iniciar(); }
}

async function iniciar() {
  fechaPop(); document.querySelectorAll('.modal').forEach(x => x.remove());
  if (!S.user) return telaLogin();
  const { data: p, error } = await sb.from('perfis').select('*').eq('id', S.user.id).maybeSingle();
  if (error) return telaErro(error.message);
  S.perfil = p; M.carregado = false; M.op = ''; // outro usuário pode ter entrado: as mensais são por operador
  if (!p || p.status !== 'aprovado') return telaEspera(p);
  if (!(await carregarTudo())) return;
  desenhar();
}

function telaErro(msg) {
  $app.innerHTML = `<div class="center"><div class="card"><h1>Não foi possível carregar</h1>
    <p>${navigator.onLine ? esc(msg) : 'Sem conexão com a internet. Conecte-se e tente de novo.'}</p>
    <button class="btn full" id="rf">Tentar de novo</button><button class="btn sec full" id="sair">Sair</button></div></div>`;
  document.getElementById('rf').onclick = iniciar;
  document.getElementById('sair').onclick = () => sb.auth.signOut();
}

const URL_APP = () => location.origin + location.pathname; // endereço para onde os e-mails do Supabase devolvem

function telaLogin(modo = 'entrar', aviso = '', ok = false) {
  const cad = modo === 'cadastro', esq = modo === 'esqueci';
  const txt = cad ? 'Crie sua conta. O administrador precisa liberar o acesso.' : esq ? 'Informe seu e-mail. Vamos enviar um link para você criar uma nova senha.' : 'Entre com seu e-mail e senha.';
  $app.innerHTML = `<div class="center"><form class="card" id="fl">
    <h1>Controle de Anuais</h1><p>${txt}</p>
    ${cad ? '<label>Nome</label><input id="nome" required autocomplete="name">' : ''}
    <label>E-mail</label><input id="em" type="email" required autocomplete="email">
    ${esq ? '' : `<label>Senha</label><input id="pw" type="password" required minlength="6" autocomplete="${cad ? 'new-password' : 'current-password'}">`}
    <button class="btn full" id="env">${cad ? 'Criar conta' : esq ? 'Enviar link' : 'Entrar'}</button>
    ${aviso ? `<div class="msg ${ok ? 'ok' : ''}">${esc(aviso)}</div>` : ''}
    <div style="text-align:center">
      <button type="button" class="link" id="troca">${cad || esq ? 'Já tenho conta' : 'Criar conta'}</button>
      ${modo === 'entrar' ? '<br><button type="button" class="link" id="esq">Esqueci minha senha</button>' : ''}
    </div>
  </form></div>`;
  document.getElementById('troca').onclick = () => telaLogin(cad || esq ? 'entrar' : 'cadastro');
  if (modo === 'entrar') document.getElementById('esq').onclick = () => telaLogin('esqueci');
  document.getElementById('fl').onsubmit = async e => {
    e.preventDefault();
    const bt = document.getElementById('env'); bt.disabled = true;
    const email = document.getElementById('em').value.trim(), password = document.getElementById('pw')?.value;
    if (esq) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: URL_APP() });
      if (error) return telaLogin('esqueci', traduz(error.message));
      return telaLogin('entrar', 'Se este e-mail tiver conta, enviamos um link para criar uma nova senha. Confira também o spam.', true);
    }
    if (cad) {
      const nome = document.getElementById('nome').value.trim();
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { nome }, emailRedirectTo: URL_APP() } });
      if (error) return telaLogin('cadastro', traduz(error.message));
      if (!data.session) return telaLogin('entrar', 'Conta criada. Confirme o e-mail que enviamos e depois entre. O administrador liberará seu acesso.', true);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return telaLogin('entrar', traduz(error.message));
    }
  };
}

function telaNovaSenha(aviso = '') {
  $app.innerHTML = `<div class="center"><form class="card" id="fn">
    <h1>Nova senha</h1><p>Escolha uma nova senha para sua conta.</p>
    <label>Nova senha</label><input id="n1" type="password" required minlength="6" autocomplete="new-password">
    <label>Repita a nova senha</label><input id="n2" type="password" required minlength="6" autocomplete="new-password">
    <button class="btn full" id="env">Salvar nova senha</button>
    ${aviso ? `<div class="msg">${esc(aviso)}</div>` : ''}
  </form></div>`;
  document.getElementById('fn').onsubmit = async e => {
    e.preventDefault();
    const a = document.getElementById('n1').value, b = document.getElementById('n2').value;
    if (a !== b) return telaNovaSenha('As duas senhas não são iguais.');
    document.getElementById('env').disabled = true;
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) return telaNovaSenha(traduz(error.message));
    recuperando = false; history.replaceState(null, '', URL_APP());
    toast('Senha alterada.'); iniciar();
  };
}

const traduz = m => /Invalid login/i.test(m) ? 'E-mail ou senha incorretos.' : /already registered/i.test(m) ? 'Este e-mail já tem conta.'
  : /Email not confirmed/i.test(m) ? 'Confirme seu e-mail antes de entrar.' : /at least/i.test(m) ? 'A senha precisa de pelo menos 6 caracteres.'
  : /should be different/i.test(m) ? 'A nova senha precisa ser diferente da anterior.' : /rate limit|security purposes/i.test(m) ? 'Muitas tentativas. Aguarde um minuto e tente de novo.'
  : /pwned|leaked|weak/i.test(m) ? 'Esta senha é fraca ou já apareceu em vazamentos. Escolha outra.'
  : /Failed to fetch|NetworkError/i.test(m) ? 'Sem conexão com a internet.' : m;

function telaEspera(p) {
  const rec = p?.status === 'recusado';
  $app.innerHTML = `<div class="center"><div class="card"><h1>${rec ? 'Acesso não liberado' : 'Aguardando liberação'}</h1>
    <p>${rec ? 'O administrador não liberou este acesso.' : 'Sua conta foi criada. Assim que o administrador aprovar, você poderá usar o sistema.'}</p>
    <button class="btn full" id="rf">Verificar novamente</button><button class="btn sec full" id="sair">Sair</button></div></div>`;
  document.getElementById('rf').onclick = iniciar;
  document.getElementById('sair').onclick = () => sb.auth.signOut();
}

// ---------- Dados ----------
// O Supabase devolve no máximo 1000 linhas por pedido, então as empresas vêm em páginas.
async function todasEmpresas() {
  const pg = 1000, out = [];
  for (let i = 0; ; i += pg) {
    const { data, error } = await sb.from('empresas_v').select('*').order('ordem').order('id').range(i, i + pg - 1);
    if (error) return { error };
    out.push(...data);
    if (data.length < pg) return { data: out };
  }
}

// Devolve true se carregou tudo; em caso de erro mostra a mensagem e devolve false.
async function carregarTudo() {
  const [e, l, c, p, pc, pp] = await Promise.all([
    todasEmpresas(),
    sb.from('listas').select('*').order('ordem'),
    sb.from('configuracoes').select('*').eq('id', 1).maybeSingle(),
    S.perfil.is_admin ? sb.from('perfis').select('*').order('criado_em', { ascending: false }) : Promise.resolve({ data: [] }),
    sb.from('permissoes').select('*').order('ordem'),
    sb.from('papel_permissoes').select('*')
  ]);
  const err = e.error || l.error || c.error || p.error || pc.error || pp.error;
  S.permCat = pc.data || []; S.papelPerm = pp.data || [];
  if (err) { if (S.emp.length) toast('Erro ao carregar: ' + traduz(err.message)); else telaErro(traduz(err.message)); return false; }
  S.emp = e.data;
  S.listas = {};
  l.data.forEach(x => (S.listas[x.tipo] ||= []).push(x.valor));
  S.cfg = c.data || {};
  S.perfis = p.data || [];
  S.convites = [];
  if (S.perfil.is_admin) { const cv = await sb.from('convites').select('*').order('criado_em'); S.convites = cv.data || []; }
  return true;
}

// ---------- Interface ----------
// Vê se o perfil do usuário tem a permissão (ex.: 'criar_empresas'). Administrador tem tudo.
function pode(permissao) {
  return !!S.perfil?.is_admin || S.papelPerm.some(x => x.papel === S.perfil?.papel && x.permissao === permissao);
}
function desenhar() {
  const pend = S.perfis.filter(p => p.status === 'pendente').length;
  const abas = [['lista', 'Lista'], ['painel', 'Painel'], ['fin', 'Finalizadas e canceladas'], ['mensais', 'Controle das Mensais']];
  if (S.perfil.is_admin) abas.push(['usuarios', 'Usuários' + (pend ? ` (${pend})` : '')], ['logs', 'Logs'], ['cfg', 'Configurações']);
  $app.innerHTML = `<header><h1>Controle de Anuais</h1>
      ${pode('criar_empresas') && S.aba !== 'mensais' ? '<button class="btn" id="novo">+ Empresa</button>' : ''}<button class="btn" id="sair">Sair</button></header>
    <nav>${abas.map(([k, t]) => `<button data-a="${k}" class="${S.aba === k ? 'on' : ''}">${t}</button>`).join('')}</nav>
    <main id="main"></main>`;
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => { S.aba = b.dataset.a; if (S.aba === 'mensais') M.carregado = false; desenhar(); }); // mensais: recarrega ao abrir a aba
  document.getElementById('sair').onclick = () => sb.auth.signOut();
  const nv = document.getElementById('novo'); if (nv) nv.onclick = () => formEmpresa(null);
  const m = document.getElementById('main');
  ({ lista: () => lista(m, false), fin: () => lista(m, true), painel: () => painel(m), mensais: () => mensais(m), usuarios: () => usuarios(m), logs: () => logs(m), cfg: () => config(m) })[S.aba]();
}

const numSt = s => { const m = /^(\d+)\./.exec(s || ''); return m ? m[1] : '0'; };
function tagSit(r) {
  const s = (r.situacao || '').toUpperCase();
  const cl = s.startsWith('ATRAS') ? 't-atr' : s.startsWith('VENCE HOJE') ? 't-hoje' : '';
  return r.situacao ? `<span class="tag ${cl}">${esc(r.situacao)}</span>` : '';
}
function cobranca(r) {
  if (r.enviar) return '<span class="tag t-env">ENVIAR</span>';
  const d = r.proxima_cobranca; if (!d) return '';
  return d <= hoje() ? `<span class="tag t-atr">${fmtData(d)}</span>` : fmtData(d);
}

// ---------- Lista com filtros por coluna (estilo Excel) ----------
const COLS = [
  ['data_entrada', 'Entrada', 'd'], ['empresa', 'Empresa'], ['form', 'Form'], ['deadline', 'Deadline', 'd'], ['annual_report', 'Annual report'], ['status', 'Status'],
  ['pagamento', 'Pagamento'], ['data_pgto', 'Data pgto', 'd'], ['bookkeeper', 'Bookkeeper'], ['prazo', 'Prazo', 'd'], ['situacao', 'Situação'],
  ['pendencia', 'Pendência'], ['proxima_cobranca', 'Próx. cobrança', 'c'], ['contato', 'Contato']
];
const VAZIO = '(vazio)';
const colDe = k => COLS.find(c => c[0] === k);
const dispVal = (r, [k, , t]) => {
  const v = t === 'd' ? fmtData(r[k]) : t === 'c' ? (r.enviar ? 'ENVIAR' : fmtData(r[k])) : String(r[k] ?? '');
  return v.trim() || VAZIO;
};
const chaveData = v => v.length === 10 ? v.slice(6) + v.slice(0, 2) + v.slice(3, 5) : v;
const cmpVals = c => (a, b) => {
  if (a === b) return 0; if (a === VAZIO) return 1; if (b === VAZIO) return -1;
  if (c[2]) { if (a === 'ENVIAR') return -1; if (b === 'ENVIAR') return 1; return chaveData(a) < chaveData(b) ? -1 : 1; }
  return a.localeCompare(b, 'pt', { numeric: true, sensitivity: 'base' });
};
const tabKey = fin => fin ? 'f' : 'l';
const filtrosDe = fin => (S.filt[tabKey(fin)] ||= {});
const aplicaFiltros = (rows, F, exceto) => rows.filter(r => Object.entries(F).every(([k, set]) => k === exceto || set.has(dispVal(r, colDe(k)))));

// ---------- Cores: mesmas regras de formatação condicional da planilha (a primeira regra que bate vence) ----------
const LINHA = '*';
const st = r => numSt(r.status);
const COR = (bg, cor, b) => ({ bg, cor, b });
const REGRAS = [
  [['pagamento'], r => r.pagamento === 'AGUARDANDO PAGAMENTO', COR('#F4CCCC', '#990000', 1)],
  [['pagamento'], r => r.pagamento === 'NÃO LANÇAR', COR('#F4CCCC', '#990000', 1)],
  [['situacao'], r => r.situacao === 'VENCE HOJE', COR('#FFD966', '', 1)],
  [['situacao'], r => (r.situacao || '').startsWith('ATRASADO'), COR('#E06666', '#FFFFFF', 1)],
  [['pendencia'], r => r.pendencia === 'FINANCEIRO: COBRAR OU NÃO?', COR('#FCE5CD', '#B45F06', 1)],
  [['pendencia'], r => r.pendencia && r.pendencia !== 'RESOLVIDA', COR('#FFF2CC', '', 0)],
  [['proxima_cobranca', 'contato'], r => !r.enviar && r.proxima_cobranca && r.proxima_cobranca <= hoje(), COR('#E06666', '#FFFFFF', 1)],
  [['proxima_cobranca', 'contato'], r => r.enviar, COR('#FF9900', '', 1)],
  [LINHA, r => st(r) === '11', COR('#FF0000', '#FFFFFF', 1)],
  [['pagamento'], r => r.pagamento === 'NÃO PAGO', COR('#F4CCCC', '#990000', 1)],
  [['pagamento'], r => (r.pagamento || '').startsWith('LIBERADO SEM PGT'), COR('#FCE5CD', '#B45F06', 1)],
  [LINHA, r => st(r) === '1', COR('#00FFFF', '', 1)],
  [LINHA, r => st(r) === '2', COR('#E06666', '', 1)],
  [LINHA, r => st(r) === '3', COR('#FFFF00', '', 1)],
  [LINHA, r => st(r) === '4', COR('#CFE2F3', '', 1)],
  [LINHA, r => st(r) === '5', COR('#93C47D', '', 1)],
  [LINHA, r => st(r) === '9', COR('#EFEFEF', '', 1)],
  [['pagamento'], r => r.pagamento === 'PARCIAL', COR('#FFF2CC', '', 0)],
  [['pagamento'], r => r.pagamento === 'PAGO TOTAL' || r.pagamento === 'LIBERADO PELO FINANCEIRO', COR('#D9EAD3', '', 0)],
  [['situacao'], r => (r.situacao || '').startsWith('FALTA'), COR('#D9EAD3', '', 0)],
  [['situacao'], r => r.situacao === 'CONCLUÍDO COM ATRASO', COR('#FCE5CD', '', 0)],
  [['pendencia'], r => r.pendencia === 'RESOLVIDA', COR('', '#999999', 0)],
  [LINHA, r => st(r) === '8', COR('#FF9900', '', 0)],
  [LINHA, r => st(r) === '10', COR('#F4CCCC', '#990000', 1)],
  [LINHA, r => st(r) === '6', COR('#B4A7D6', '', 1)],
  [LINHA, r => st(r) === '7', COR('#A2C4C9', '', 1)],
  [['empresa'], (r, dup) => dup.has((r.empresa || '').trim().toUpperCase()), COR('#B7E1CD', '', 0)]
];
function corCelula(r, k, dup) {
  for (const [cols, teste, c] of REGRAS) if ((cols === LINHA || cols.includes(k)) && teste(r, dup)) return c;
  return null;
}
const css = c => c ? `style="${c.bg ? 'background:' + c.bg + ';' : ''}${c.cor ? 'color:' + c.cor + ';' : ''}${c.b ? 'font-weight:700;' : ''}"` : '';
const corLinha = r => { for (const [cols, teste, c] of REGRAS) if (cols === LINHA && teste(r, new Set())) return c; return null; };
const duplicadas = rows => { const n = {}; rows.forEach(r => { const k = (r.empresa || '').trim().toUpperCase(); if (k) n[k] = (n[k] || 0) + 1; }); return new Set(Object.keys(n).filter(k => n[k] > 1)); };
const textoCelula = (r, k) => k === 'situacao' ? esc(r.situacao) : k === 'proxima_cobranca' ? (r.enviar ? 'ENVIAR' : fmtData(r.proxima_cobranca)) : k === 'empresa' ? esc(r.empresa) : colDe(k)[2] ? fmtData(r[k]) : esc(r[k]);

function lista(m, fin) {
  const base = S.emp.filter(r => !!r.finalizada === fin);
  const F = filtrosDe(fin), ord = S.ord[tabKey(fin)];
  const q = S.busca.toLowerCase();
  let rows = aplicaFiltros(base, F).filter(r => !q || [r.empresa, r.contato, r.email, r.pendencia, r.descricao].some(x => (x || '').toLowerCase().includes(q)));
  if (ord) { const c = colDe(ord.k), cmp = cmpVals(c); rows = rows.slice().sort((a, b) => { const va = dispVal(a, c), vb = dispVal(b, c); if (va === VAZIO || vb === VAZIO) return cmp(va, vb); return ord.dir === 'desc' ? cmp(vb, va) : cmp(va, vb); }); }
  const nF = Object.keys(F).length, dup = duplicadas(base);
  const th = c => { const on = F[c[0]] || ord?.k === c[0]; const ic = (ord?.k === c[0] ? (ord.dir === 'asc' ? '↑' : '↓') : '') + (F[c[0]] ? '⧩' : '▾'); return `<th class="fth ${on ? 'on' : ''}" data-k="${c[0]}" title="Filtrar / ordenar">${c[1]}<span class="fi">${ic}</span></th>`; };
  m.innerHTML = `<div class="bar">
      <input id="q" placeholder="Buscar empresa, contato, e-mail..." value="${esc(S.busca)}">
      <select id="fm" class="mob"><option value="">Filtrar por coluna...</option>${COLS.map(c => `<option value="${c[0]}">${c[1]}${F[c[0]] ? ' (filtrado)' : ''}</option>`).join('')}</select>
      ${nF || ord ? `<button class="btn sec" id="lf">Limpar filtros${nF ? ` (${nF})` : ''}</button>` : ''}
      <button class="btn sec" id="xl" title="Baixa em Excel os lançamentos que estão na tela, com os mesmos filtros e a mesma ordem">Baixar Excel</button>
      <span style="align-self:center;color:var(--mut)">${rows.length} de ${base.length}</span></div>
    <div class="tw" style="max-height:calc(100vh - 190px)"><table class="tl"><thead><tr>${COLS.map(th).join('')}</tr></thead><tbody>
      ${rows.map(r => `<tr class="row" data-id="${r.id}">${COLS.map(c => `<td ${css(corCelula(r, c[0], dup))}>${textoCelula(r, c[0])}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div>
    <div class="cards">${rows.map(r => `<div class="c" data-id="${r.id}" ${css(corLinha(r))}><b>${esc(r.empresa)}</b><small>${esc(r.form)} · deadline ${fmtData(r.deadline)}</small><small>${esc(r.status) || 'sem status'} · ${esc(r.pagamento)}</small><small>${esc(r.bookkeeper)} ${tagSit(r)} ${r.enviar ? '<span class="tag t-env">ENVIAR</span>' : ''}</small></div>`).join('')}</div>`;
  document.getElementById('q').oninput = e => { S.busca = e.target.value; const p = e.target.selectionStart; lista(m, fin); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(p, p); };
  document.getElementById('xl').onclick = () => baixarExcel(rows, fin, dup);
  const lf = document.getElementById('lf'); if (lf) lf.onclick = () => { S.filt[tabKey(fin)] = {}; delete S.ord[tabKey(fin)]; lista(m, fin); };
  document.getElementById('fm').onchange = e => { const k = e.target.value; e.target.value = ''; if (k) abreFiltro(k, null, fin, m); }; // volta ao início para poder escolher a mesma coluna de novo
  m.querySelectorAll('th[data-k]').forEach(t => t.onclick = ev => { ev.stopPropagation(); abreFiltro(t.dataset.k, t, fin, m); });
  m.querySelectorAll('[data-id]').forEach(el => el.onclick = () => formEmpresa(S.emp.find(x => x.id == el.dataset.id)));
}

// ---------- Baixar Excel: as mesmas linhas, colunas, ordem e cores da tela ----------
const LARG_XL = { empresa: 34, pendencia: 30, contato: 26, situacao: 22, status: 22, pagamento: 22, annual_report: 16, bookkeeper: 16 };
function baixarExcel(rows, fin, dup) {
  if (!rows.length) return toast('Nenhum lançamento para baixar.');
  const linhas = rows.map(r => COLS.map(([k, , t]) => {
    const c = corCelula(r, k, dup) || {};
    const v = t === 'c' && r.enviar ? { v: 'ENVIAR' } : t ? { v: r[k], t: 'd' } : { v: r[k] };
    return { ...v, bg: c.bg, cor: c.cor, b: c.b };
  }));
  const blob = gerarXlsx({ aba: fin ? 'Finalizadas e canceladas' : 'Lista', cabecalho: COLS.map(c => c[1]), larguras: COLS.map(c => LARG_XL[c[0]] || 13), linhas });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `controle-anuais-${fin ? 'finalizadas' : 'lista'}-${hoje()}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`Planilha gerada com ${rows.length} lançamento${rows.length > 1 ? 's' : ''}.`);
}

function fechaPop() { document.getElementById('pop')?.remove(); document.removeEventListener('mousedown', foraPop, true); }
function foraPop(e) { const p = document.getElementById('pop'); if (p && !p.contains(e.target)) fechaPop(); }

function abreFiltro(k, anchor, fin, m) {
  fechaPop();
  const c = colDe(k), F = filtrosDe(fin), key = tabKey(fin);
  const base = aplicaFiltros(S.emp.filter(r => !!r.finalizada === fin), F, k);
  const vals = [...new Set(base.map(r => dispVal(r, c)).concat(F[k] ? [...F[k]] : []))].sort(cmpVals(c));
  let sel = F[k] ? new Set(F[k]) : new Set(vals), visiveis = vals;
  const p = document.createElement('div'); p.className = 'pop'; p.id = 'pop';
  p.innerHTML = `<div class="pt">${c[1]}</div>
    <button class="pi" data-s="asc">↑ Ordenar ${c[2] ? 'do mais antigo' : 'de A a Z'}</button>
    <button class="pi" data-s="desc">↓ Ordenar ${c[2] ? 'do mais recente' : 'de Z a A'}</button><hr>
    <input class="ps" placeholder="Pesquisar">
    <label class="pc"><input type="checkbox" id="ptd"> (Selecionar tudo)</label>
    <div class="pl"></div>
    <div class="pa"><button class="btn sec" id="plp">Limpar filtro</button><button class="btn" id="pok">OK</button></div>`;
  document.body.appendChild(p);
  if (anchor && innerWidth > 760) { const r = anchor.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 8)) + 'px'; p.style.top = Math.min(r.bottom + 2, innerHeight - p.offsetHeight - 8) + 'px'; }
  else p.classList.add('mid');
  const pl = p.querySelector('.pl'), ptd = p.querySelector('#ptd');
  const desenhaLista = () => {
    pl.innerHTML = visiveis.length ? visiveis.map((v, i) => `<label class="pc"><input type="checkbox" data-i="${i}" ${sel.has(v) ? 'checked' : ''}> ${esc(v)}</label>`).join('') : '<div class="pc">Nenhum valor</div>';
    ptd.checked = visiveis.length > 0 && visiveis.every(v => sel.has(v));
    pl.querySelectorAll('input').forEach(cb => cb.onchange = () => { const v = visiveis[cb.dataset.i]; cb.checked ? sel.add(v) : sel.delete(v); ptd.checked = visiveis.every(x => sel.has(x)); });
  };
  desenhaLista();
  ptd.onchange = () => { visiveis.forEach(v => ptd.checked ? sel.add(v) : sel.delete(v)); desenhaLista(); };
  p.querySelector('.ps').oninput = e => { const t = e.target.value.toLowerCase(); visiveis = vals.filter(v => v.toLowerCase().includes(t)); sel = new Set(t ? visiveis : (F[k] ? F[k] : vals)); desenhaLista(); };
  p.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { S.ord[key] = { k, dir: b.dataset.s }; fechaPop(); lista(m, fin); });
  p.querySelector('#plp').onclick = () => { delete F[k]; if (S.ord[key]?.k === k) delete S.ord[key]; fechaPop(); lista(m, fin); };
  p.querySelector('#pok').onclick = () => { if (vals.every(v => sel.has(v))) delete F[k]; else F[k] = new Set(sel); fechaPop(); lista(m, fin); };
  setTimeout(() => document.addEventListener('mousedown', foraPop, true), 0);
}

// ---------- Formulário de empresa ----------
const CAMPOS = [
  ['data_entrada', 'Data entrada', 'date'], ['empresa', 'Empresa', 'text'], ['form', 'Form', 'form'], ['imposto_pessoal', 'Imposto pessoal', 'sim_nao'],
  ['dec_1099', '1099', 'sim_nao'], ['annual_report', 'Annual report', 'annual'], ['status', 'Status', 'status'], ['pagamento', 'Pagamento', 'pagamento'],
  ['data_pgto', 'Data do pagamento', 'date'], ['bookkeeper', 'Bookkeeper', 'text'], ['inicio', 'Início', 'date'], ['conclusao', 'Conclusão', 'date'],
  ['revisor', 'Revisor', 'text'], ['pendencia', 'Pendência', 'text'], ['primeiro_envio', '1º envio', 'date'], ['ultima_cobranca', 'Última cobrança', 'date'],
  ['contato', 'Contato', 'text'], ['email', 'E-mail', 'email'], ['telefone', 'Telefone', 'text'], ['descricao', 'Descrição / última ação (comece com a data)', 'area']
];
function formEmpresa(r) {
  const novo = !r; r = r || {};
  const campo = ([k, t, tp]) => {
    const v = r[k] ?? '';
    let c;
    if (S.listas[tp]) {
      // Se o valor salvo não está mais na lista, ele continua como opção (antes era apagado ao salvar).
      const ops = v && !S.listas[tp].includes(v) ? [...S.listas[tp], v] : S.listas[tp];
      c = `<select id="f_${k}"><option value=""></option>${ops.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    }
    else if (tp === 'area') c = `<textarea id="f_${k}">${esc(v)}</textarea>`;
    else c = `<input id="f_${k}" type="${tp}" value="${esc(v)}">`;
    return `<div class="${tp === 'area' ? 'w' : ''}"><label>${t}</label>${c}</div>`;
  };
  const auto = novo ? '' : `<div class="w aut" style="padding:8px;border-radius:8px;margin-top:10px;font-size:13px"><b>Automático:</b> deadline ${fmtData(r.deadline) || '—'} · prazo ${fmtData(r.prazo) || '—'} · situação ${esc(r.situacao) || '—'} · próx. cobrança ${r.enviar ? 'ENVIAR' : fmtData(r.proxima_cobranca) || '—'}</div>`;
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<form class="mc"><h2>${novo ? 'Nova empresa' : esc(r.empresa)}</h2><div class="fg">${CAMPOS.map(campo).join('')}</div>${auto}
    <div id="er"></div><div class="acts">${novo || !S.perfil.is_admin ? '' : '<button type="button" class="btn rd" id="del">Excluir</button>'}<button type="button" class="btn sec" id="cx">Cancelar</button><button class="btn ok" id="sv">Salvar</button></div></form>`;
  document.body.appendChild(d);
  const fechar = () => d.remove();
  d.querySelector('#cx').onclick = fechar;
  if (!pode(novo ? 'criar_empresas' : 'editar_empresas')) { // sem permissão: só visualiza
    d.querySelectorAll('.fg input, .fg select, .fg textarea').forEach(x => x.disabled = true);
    d.querySelector('#sv')?.remove();
    d.querySelector('h2').insertAdjacentHTML('afterend', '<p class="msg" style="margin:0 0 8px">Somente leitura: seu perfil não pode alterar empresas.</p>');
  }
  d.onclick = e => { if (e.target === d) fechar(); };
  const del = d.querySelector('#del'); // só administradores veem o botão (e o banco só aceita deles)
  if (del) del.onclick = async () => {
    if (!(await confirmar(`Excluir "${r.empresa}" definitivamente? Esta ação não pode ser desfeita.`))) return;
    const { error } = await sb.from('empresas').delete().eq('id', r.id);
    if (error) return toast(traduz(error.message));
    fechar(); await carregarTudo(); desenhar(); toast('Empresa excluída.');
  };
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const o = {};
    CAMPOS.forEach(([k]) => { const v = d.querySelector('#f_' + k).value.trim(); o[k] = v === '' ? null : v; });
    if (!o.empresa) return d.querySelector('#er').innerHTML = '<div class="msg">Informe o nome da empresa.</div>';
    // Datas: o mesmo campo "inicio" define o prazo; a "conclusão" marca a empresa como concluída (regras no banco)
    const sv = d.querySelector('#sv'); sv.disabled = true; // evita salvar duas vezes com clique duplo
    const erro = t => { sv.disabled = false; d.querySelector('#er').innerHTML = `<div class="msg">${esc(t)}</div>`; };
    let res;
    if (novo) { o.ordem = (S.emp.reduce((a, x) => Math.max(a, x.ordem || 0), 0)) + 1; res = await sb.from('empresas').insert(o); }
    else {
      // Só grava se ninguém alterou a empresa desde que o formulário foi aberto.
      res = await sb.from('empresas').update(o).eq('id', r.id).eq('atualizado_em', r.atualizado_em).select('id');
      if (!res.error && !res.data.length) return erro('Outra pessoa alterou esta empresa enquanto você editava. Copie o que mudou, feche e abra de novo.');
    }
    if (res.error) return erro(traduz(res.error.message));
    fechar(); await carregarTudo();
    // A ordem da lista é refeita pelo banco a cada cadastro ou mudança de STATUS, DATA PGTO ou FORM.
    desenhar(); toast('Salvo.');
  };
}

// ---------- Painel ----------
function painel(m) {
  const w = S.emp.filter(r => !r.finalizada), h = hoje();
  const up = r => (r.situacao || '').toUpperCase();
  const atr = w.filter(r => up(r).startsWith('ATRAS')), vh = w.filter(r => up(r).startsWith('VENCE HOJE'));
  const cob = w.filter(r => r.enviar || (r.proxima_cobranca && r.proxima_cobranca <= h));
  const arPend = r => String(r.annual_report ?? '').trim().toUpperCase().startsWith('PEND');
  const ar = w.filter(arPend);
  const GR = [];
  const grupo = (titulo, rows, filtro = false) => { GR.push({ titulo, rows, filtro }); return GR.length - 1; };
  const kpi = (titulo, rows, cls = '', filtro = false) => `<div class="kpi ${cls}" data-gi="${grupo(titulo, rows, filtro)}"><b>${rows.length}</b>${titulo}</div>`;
  const porLinhas = (rotulo, f) => {
    const c = {};
    w.forEach(r => { const k = f(r) || VAZIO; c[k] = (c[k] || 0) + 1; });
    return Object.entries(c).sort((a, b) => a[0].localeCompare(b[0], 'pt', { numeric: true })).map(([k, v]) => {
      const rows = w.filter(r => (f(r) || VAZIO) === k);
      return `<div class="li clic" data-gi="${grupo(rotulo + ': ' + k, rows)}"><span>${esc(k)}</span><b>${v}</b></div>`;
    }).join('');
  };
  const li = rs => rs.length ? rs.map(r => `<div class="li" data-id="${r.id}" style="cursor:pointer"><span>${esc(r.empresa)}</span><span>${esc(r.bookkeeper)} ${tagSit(r)}</span></div>`).join('') : '<div class="li">Nada por aqui.</div>';
  m.innerHTML = `<div class="kpis">${kpi('Atrasados', atr, 'rd')}${kpi('Vencem hoje', vh)}${kpi('Cobranças a fazer', cob)}${kpi('Annual report pendente', ar, '', true)}${kpi('Em andamento', w)}</div>
   <div class="grid2"><div class="box"><h3>Atrasados</h3>${li(atr)}</div><div class="box"><h3>Vencem hoje</h3>${li(vh)}</div>
   <div class="box"><h3>Annual report pendente (${ar.length})</h3>${li(ar)}</div>
   <div class="box"><h3>Cobranças</h3>${cob.length ? cob.map(r => `<div class="li" data-id="${r.id}" style="cursor:pointer"><span>${esc(r.empresa)}</span><span>${cobranca(r)}</span></div>`).join('') : '<div class="li">Nada por aqui.</div>'}</div>
   <div class="box"><h3>Por status</h3>${porLinhas('Status', r => r.status)}</div>
   <div class="box"><h3>Por bookkeeper</h3>${porLinhas('Bookkeeper', r => r.bookkeeper)}</div></div>`;
  m.querySelectorAll('[data-gi]').forEach(el => el.onclick = () => { const g = GR[el.dataset.gi]; listaGrupo(g.titulo, g.rows, g.filtro); });
  m.querySelectorAll('[data-id]').forEach(el => el.onclick = () => formEmpresa(S.emp.find(x => x.id == el.dataset.id)));
}

// Lista de empresas de um card/linha do Painel. Clicar numa empresa abre o cadastro.
function listaGrupo(titulo, rows, filtro = false) {
  fechaPop();
  document.querySelectorAll('.modal').forEach(x => x.remove());
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<div class="mc"><h2>${esc(titulo)} <span style="color:var(--mut);font-size:15px">(${rows.length})</span></h2>
    <div class="tw" style="max-height:62vh"><table><thead><tr><th>Empresa</th><th>Form</th><th>Deadline</th><th>Status</th><th>Pagamento</th><th>Bookkeeper</th><th>Situação</th><th>Próx. cobrança</th></tr></thead><tbody>
    ${rows.map(r => `<tr class="row" data-id="${r.id}" ${css(corLinha(r))}><td><b>${esc(r.empresa)}</b></td><td>${esc(r.form)}</td><td>${fmtData(r.deadline)}</td><td>${esc(r.status)}</td><td>${esc(r.pagamento)}</td><td>${esc(r.bookkeeper)}</td><td>${tagSit(r)}</td><td>${cobranca(r)}</td></tr>`).join('') || '<tr><td colspan="8">Nenhuma empresa.</td></tr>'}
    </tbody></table></div>
    <div class="cards" style="max-height:62vh;overflow:auto">${rows.map(r => `<div class="c" data-id="${r.id}" ${css(corLinha(r))}><b>${esc(r.empresa)}</b><small>${esc(r.form)} · ${esc(r.status) || 'sem status'}</small><small>${esc(r.bookkeeper)} ${tagSit(r)}</small></div>`).join('') || '<div class="c">Nenhuma empresa.</div>'}</div>
    <div class="acts">${filtro ? '<button class="btn" id="ff">Filtrar na lista</button>' : ''}<button class="btn sec" id="fx">Fechar</button></div></div>`;
  document.body.appendChild(d);
  const fechar = () => d.remove();
  d.querySelector('#fx').onclick = fechar;
  if (filtro) d.querySelector('#ff').onclick = () => {
    // Abre a aba Lista já filtrada pela coluna Annual report com os mesmos valores pendentes.
    const vals = new Set(rows.map(r => dispVal(r, colDe('annual_report'))));
    S.filt[tabKey(false)] = { annual_report: vals }; delete S.ord[tabKey(false)];
    fechar(); S.aba = 'lista'; desenhar();
  };
  d.onclick = e => { if (e.target === d) fechar(); };
  d.querySelectorAll('[data-id]').forEach(el => el.onclick = () => { fechar(); formEmpresa(S.emp.find(x => x.id == el.dataset.id)); });
}

// ---------- Usuários (admin) ----------
// ---------- Usuários (admin): cadastro e perfis ----------
const PAPEL_NOME = { admin: 'Administrador', editor: 'Editor', consulta: 'Leitor' };
let msgCad = '';
const selPapel = (attr, atual, id = '') => `<select ${id ? `id="${id}"` : ''} ${attr}>${Object.entries(PAPEL_NOME).map(([v, t]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${t}</option>`).join('')}</select>`;

function usuarios(m) {
  const convs = S.convites || [];
  if (S.subUsr === 'permissoes') return permissoes(m);
  m.innerHTML = subAbas() + `<div class="grid2">
    <div class="box"><h3>Cadastrar novo usuário</h3>
      <label>Nome</label><input id="cn" placeholder="Nome da pessoa">
      <label>E-mail</label><input id="ce" type="email" placeholder="o e-mail que ela vai usar">
      <label>Perfil</label>${selPapel('', 'editor', 'cp')}
      <button class="btn full" id="cad">Cadastrar</button>
      ${msgCad ? `<div class="msg ok">${esc(msgCad)}</div>` : ''}
      ${convs.length ? `<h3 style="margin-top:14px">Aguardando primeiro acesso</h3>${convs.map(c => `<div class="li" style="align-items:center"><span><b>${esc(c.nome) || '(sem nome)'}</b><br><small>${esc(c.email)} · ${PAPEL_NOME[c.papel]}</small></span><button class="btn rd" data-rc="${esc(c.email)}">Cancelar</button></div>`).join('')}` : ''}
    </div>
    <div class="box"><h3>Perfis de acesso</h3>
      <div class="li"><span><b>Administrador</b></span><span>tudo, inclusive usuários, permissões, logs e configurações</span></div>
      <div class="li"><span><b>Editor</b></span><span>cadastra e altera empresas</span></div>
      <div class="li"><span><b>Leitor</b></span><span>só visualiza</span></div>
      <p style="margin-top:10px;color:var(--mut);font-size:13px">Para cadastrar: informe o e-mail e o perfil. Envie à pessoa o link do sistema. Ao criar a conta com esse e-mail, ela já entra liberada.</p>
    </div>
  </div>
  <div class="box" style="margin-top:12px"><h3>Usuários</h3>${S.perfis.map(p => `<div class="li" style="align-items:center;flex-wrap:wrap">
    <span><b>${esc(p.nome || '(sem nome)')}</b><br><small>${esc(p.email)} · <span class="tag">${esc(p.status)}</span></small></span>
    <span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${p.id === S.user.id ? `<span class="tag">${PAPEL_NOME[p.papel]} (você)</span>` : `${selPapel(`data-p="${p.id}"`, p.papel)}
      ${p.status !== 'aprovado' ? `<button class="btn ok" data-a="aprovado" data-u="${p.id}">Aprovar</button>` : ''}${p.status !== 'recusado' ? `<button class="btn rd" data-a="recusado" data-u="${p.id}">${p.status === 'aprovado' ? 'Bloquear' : 'Recusar'}</button>` : ''}
      <button class="btn rd" data-x="${p.id}" data-nome="${esc(p.nome || p.email)}">Excluir</button>`}</span></div>`).join('')}</div>`;

  bindSub(m);
  document.getElementById('cad').onclick = async () => {
    const nome = document.getElementById('cn').value.trim(), email = document.getElementById('ce').value.trim().toLowerCase(), papel = document.getElementById('cp').value;
    if (!email) return toast('Informe o e-mail.');
    const ja = S.perfis.find(p => p.email.toLowerCase() === email);
    if (ja) {
      const { error } = await sb.from('perfis').update({ status: 'aprovado', papel }).eq('id', ja.id);
      if (error) return toast(traduz(error.message));
      msgCad = `${email} já tinha conta. Acesso liberado como ${PAPEL_NOME[papel]}.`;
    } else {
      const { error } = await sb.from('convites').upsert({ email, nome, papel }, { onConflict: 'email' });
      if (error) return toast(traduz(error.message));
      msgCad = `Pronto. Peça para ${email} criar a conta em ${URL_APP()} usando este e-mail. Ao criar, ela já entra como ${PAPEL_NOME[papel]}.`;
    }
    await carregarTudo(); desenhar();
  };
  m.querySelectorAll('[data-rc]').forEach(b => b.onclick = async () => {
    const { error } = await sb.from('convites').delete().eq('email', b.dataset.rc);
    if (error) return toast(traduz(error.message));
    msgCad = ''; await carregarTudo(); desenhar(); toast('Convite cancelado.');
  });
  m.querySelectorAll('select[data-p]').forEach(s => s.onchange = async () => {
    const { error } = await sb.from('perfis').update({ papel: s.value }).eq('id', s.dataset.p);
    if (error) return toast(traduz(error.message));
    await carregarTudo(); desenhar(); toast('Perfil alterado.');
  });
  m.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => {
    if (!(await confirmar(`Excluir o usuário ${b.dataset.nome}? Ele perde o acesso e precisará de novo convite para voltar.`))) return;
    const { error } = await sb.rpc('excluir_usuario', { alvo: b.dataset.x });
    if (error) return toast(traduz(error.message));
    await carregarTudo(); desenhar(); toast('Usuário excluído.');
  });
  m.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => {
    const patch = { status: b.dataset.a };
    if (b.dataset.a === 'aprovado') patch.papel = m.querySelector(`select[data-p="${b.dataset.u}"]`).value;
    const { error } = await sb.from('perfis').update(patch).eq('id', b.dataset.u);
    if (error) return toast(traduz(error.message));
    await carregarTudo(); desenhar(); toast('Atualizado.');
  });
}

// ---------- Pop de confirmação (substitui o confirm() do navegador) ----------
// Mostra a mensagem com os botões Excluir e Cancelar. Devolve true só se clicar em Excluir.
function confirmar(texto, titulo = 'Confirmar exclusão', botao = 'Excluir') {
  return new Promise(resolve => {
    const d = document.createElement('div'); d.className = 'modal';
    d.innerHTML = `<div class="mc" style="max-width:420px"><h2>${esc(titulo)}</h2><p style="margin:8px 0 16px">${esc(texto)}</p>
      <div class="acts"><button class="btn rd" id="ok">${esc(botao)}</button><button class="btn sec" id="cc">Cancelar</button></div></div>`;
    document.body.appendChild(d);
    const fim = v => { d.remove(); resolve(v); };
    d.querySelector('#ok').onclick = () => fim(true);
    d.querySelector('#cc').onclick = () => fim(false);
    d.onclick = e => { if (e.target === d) fim(false); };
  });
}

// ---------- Subabas de Usuários: Usuários | Permissões ----------
function subAbas() {
  return `<div class="sub">${[['usuarios', 'Usuários'], ['permissoes', 'Permissões']].map(([k, t]) => `<button data-su="${k}" class="${S.subUsr === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
}
function bindSub(m) { m.querySelectorAll('[data-su]').forEach(b => b.onclick = () => { S.subUsr = b.dataset.su; desenhar(); }); }

// Matriz de permissões: cada perfil com as permissões marcadas. Marcar adiciona, desmarcar retira.
function permissoes(m) {
  const papeis = ['admin', 'editor', 'consulta'];
  const tem = (p, chave) => S.papelPerm.some(x => x.papel === p && x.permissao === chave);
  const celula = (p, k) => {
    if (p === 'admin') return '<input type="checkbox" checked disabled title="O administrador sempre tem esta permissão">';
    if (k.so_admin) return '<span title="Exclusiva do administrador" style="color:var(--mut)">—</span>';
    return `<input type="checkbox" data-pp="${p}" data-perm="${esc(k.chave)}" ${tem(p, k.chave) ? 'checked' : ''}>`;
  };
  m.innerHTML = subAbas() + `<div class="box"><h3>Permissões por perfil</h3>
    <p style="margin:0 0 10px;color:var(--mut);font-size:13px">Marque para dar a permissão ao perfil e desmarque para retirar. A mudança vale para todos os usuários desse perfil, que precisam recarregar a página. Permissões exclusivas do administrador não podem ser dadas a outros perfis.</p>
    <div class="tw"><table class="tl"><thead><tr><th>Permissão</th>${papeis.map(p => `<th style="text-align:center">${PAPEL_NOME[p]}</th>`).join('')}</tr></thead><tbody>
    ${S.permCat.map(k => `<tr><td><b>${esc(k.descricao)}</b>${k.so_admin ? '<br><small style="color:var(--mut)">Somente administrador</small>' : ''}</td>${papeis.map(p => `<td style="text-align:center">${celula(p, k)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div></div>`;
  bindSub(m);
  m.querySelectorAll('input[data-pp]').forEach(cb => cb.onchange = async () => {
    const papel = cb.dataset.pp, permissao = cb.dataset.perm;
    const { error } = cb.checked
      ? await sb.from('papel_permissoes').insert({ papel, permissao })
      : await sb.from('papel_permissoes').delete().eq('papel', papel).eq('permissao', permissao);
    if (error) { cb.checked = !cb.checked; return toast(traduz(error.message)); }
    await carregarTudo(); desenhar(); toast('Permissão atualizada.');
  });
}

// ---------- Logs de alterações (somente administrador) ----------
const LOG_TAB = { empresas: 'Empresa', perfis: 'Usuário', convites: 'Convite', papel_permissoes: 'Permissão', configuracoes: 'Configurações', prazos_formulario: 'Prazos', listas: 'Listas', mensais_empresas: 'Mensal', mensais_contas: 'Conta mensal', mensais_avulsos: 'Avulso' };
const LOG_ACAO = { INSERT: 'Criou', UPDATE: 'Alterou', DELETE: 'Excluiu' };
const LOG_CAMPO = { empresa: 'Empresa', form: 'Form', status: 'Status', pagamento: 'Pagamento', data_pgto: 'Data do pagamento', bookkeeper: 'Bookkeeper', pendencia: 'Pendência', contato: 'Contato', email: 'E-mail', telefone: 'Telefone', nome: 'Nome', papel: 'Perfil', status_aprovacao: 'Aprovação', dias_prazo: 'Dias de prazo', dias_cobranca: 'Dias entre cobranças', annual_report: 'Annual report', deadline: 'Deadline', permissao: 'Permissão',
  conta: 'Conta', operador_id: 'Operador', observacoes: 'Observações', m1: 'Jan', m2: 'Fev', m3: 'Mar', m4: 'Abr', m5: 'Mai', m6: 'Jun', m7: 'Jul', m8: 'Ago', m9: 'Set', m10: 'Out', m11: 'Nov', m12: 'Dez' };
const logData = iso => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' });
const logVal = v => v === null || v === undefined || v === '' ? 'vazio' : typeof v === 'object' ? JSON.stringify(v) : String(v);
function logDetalhes(l) {
  if (l.acao === 'INSERT') return 'Novo registro';
  if (l.acao === 'DELETE') return 'Registro removido';
  const a = l.antes || {}, d = l.depois || {};
  return Object.keys(d).map(k => `${esc(LOG_CAMPO[k] || k)}: <s>${esc(logVal(a[k]))}</s> → ${esc(logVal(d[k]))}`).join('<br>') || '—';
}
async function logs(m) {
  m.innerHTML = '<p style="color:var(--mut)">Carregando logs...</p>';
  const { data, error } = await sb.from('logs').select('*').order('criado_em', { ascending: false }).limit(1000);
  if (error) { m.innerHTML = ''; return toast(traduz(error.message)); }
  const tabelas = [...new Set(data.map(l => l.tabela))];
  m.innerHTML = `<div class="bar">
      <input id="lq" placeholder="Buscar usuário, empresa, campo, valor...">
      <select id="lt"><option value="">Todas as tabelas</option>${tabelas.map(t => `<option value="${esc(t)}">${esc(LOG_TAB[t] || t)}</option>`).join('')}</select>
      <span id="lc" style="align-self:center;color:var(--mut)"></span></div>
    <div class="tw" style="max-height:calc(100vh - 190px)"><table class="tl"><thead><tr><th>Data e hora</th><th>Usuário</th><th>Ação</th><th>Tabela</th><th>Registro</th><th>Alterações</th></tr></thead><tbody id="lb"></tbody></table></div>
    <div class="cards" id="lcards"></div>`;
  const desenha = () => {
    const q = document.getElementById('lq').value.toLowerCase(), t = document.getElementById('lt').value;
    const rows = data.filter(l => (!t || l.tabela === t) && (!q || [l.usuario_nome, l.usuario_email, l.registro, JSON.stringify([l.antes, l.depois])].some(x => String(x || '').toLowerCase().includes(q))));
    document.getElementById('lc').textContent = `${rows.length} de ${data.length} registros`;
    document.getElementById('lb').innerHTML = rows.map(l => `<tr><td>${logData(l.criado_em)}</td><td>${esc(l.usuario_nome || '')}<br><small>${esc(l.usuario_email || '')}</small></td><td>${LOG_ACAO[l.acao] || esc(l.acao)}</td><td>${esc(LOG_TAB[l.tabela] || l.tabela)}</td><td>${esc(l.registro || '')}</td><td style="white-space:normal;min-width:260px">${logDetalhes(l)}</td></tr>`).join('') || '<tr><td colspan="6">Nenhum registro.</td></tr>';
    document.getElementById('lcards').innerHTML = rows.map(l => `<div class="c"><b>${LOG_ACAO[l.acao] || esc(l.acao)} ${esc(LOG_TAB[l.tabela] || l.tabela)}: ${esc(l.registro || '')}</b><small>${logData(l.criado_em)} · ${esc(l.usuario_nome || l.usuario_email || '')}</small><small>${logDetalhes(l)}</small></div>`).join('');
  };
  document.getElementById('lq').oninput = desenha;
  document.getElementById('lt').onchange = desenha;
  desenha();
}

// ---------- Configurações (admin) ----------
function config(m) {
  m.innerHTML = `<div class="box" style="max-width:420px"><h3>Prazos</h3>
    <label>Dias de prazo para lançar</label><input id="c1" type="number" min="0" value="${S.cfg.dias_prazo ?? 7}">
    <label>Dias entre cobranças</label><input id="c2" type="number" min="0" value="${S.cfg.dias_cobranca ?? 7}">
    <button class="btn full" id="sv">Salvar</button></div>`;
  document.getElementById('sv').onclick = async () => {
    const dp = parseInt(document.getElementById('c1').value, 10), dc = parseInt(document.getElementById('c2').value, 10);
    if (!(dp >= 0 && dc >= 0)) return toast('Informe números inteiros, 0 ou mais.');
    const { error } = await sb.from('configuracoes').update({ dias_prazo: dp, dias_cobranca: dc }).eq('id', 1);
    if (error) return toast(traduz(error.message));
    await carregarTudo(); desenhar(); toast('Configurações salvas.');
  };
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
// Não chama iniciar() aqui: o ouvinte de login lá em cima recebe o evento INITIAL_SESSION e começa sozinho.
// Se o Supabase não responder (sem internet na primeira abertura), mostra um aviso em vez de tela branca.
setTimeout(() => { if (!$app.innerHTML.trim()) telaErro('O servidor demorou para responder.'); }, 10000);

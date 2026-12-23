// Controle das Mensais — mesma ideia da planilha "FIXOS" e "AVULSOS" de cada ano.
// Cada empresa tem um operador. O banco (RLS) só entrega ao usuário as empresas dele; o administrador vê todas.
// Situação de cada mês por conta: vazio = não feito, 'aguardando' = OK vermelho (aguardando lançamento), 'lancado' = OK (lançado).
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const ANO_ATUAL = () => +hoje().slice(0, 4);
const MES_ATUAL = () => +hoje().slice(5, 7);
const M = { carregado: false, emp: [], contas: [], av: [], ano: null, sub: 'fixos', busca: '', op: '', encerradas: false, filtro: '' };
const PROX = { '': 'aguardando', aguardando: 'lancado', lancado: '' }; // clique no mês: vazio → aguardando → lançado → vazio

async function carregarMensais() {
  const pag = async t => {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await sb.from(t).select('*').order('id').range(i, i + 999);
      if (error) return { error };
      out.push(...data);
      if (data.length < 1000) return { data: out };
    }
  };
  const [e, c, a] = await Promise.all([pag('mensais_empresas'), pag('mensais_contas'), pag('mensais_avulsos')]);
  const err = e.error || c.error || a.error;
  if (err) { toast('Erro ao carregar as mensais: ' + traduz(err.message)); return false; }
  M.emp = e.data; M.contas = c.data; M.av = a.data; M.carregado = true;
  return true;
}

const nomeOp = id => {
  if (!id) return 'Sem operador';
  if (id === S.user.id) return S.perfil.nome || S.perfil.email || 'Você';
  const p = S.perfis.find(x => x.id === id); return p ? (p.nome || p.email) : 'Outro usuário';
};
const operadores = () => S.perfis.filter(p => p.status === 'aprovado');
const anosMensais = () => [...new Set([ANO_ATUAL(), ...M.emp.map(r => r.ano), ...M.av.map(r => r.ano)])].sort((a, b) => b - a);
const contasDe = id => M.contas.filter(c => c.empresa_id === id).sort((a, b) => (a.ordem - b.ordem) || (a.id - b.id));
const celMes = v => v === 'lancado' ? '<span class="mok">OK</span>' : v === 'aguardando' ? '<span class="mag">OK</span>' : '';
const mesAnterior = () => { const m = MES_ATUAL(); return m === 1 ? null : m - 1; }; // só faz sentido no ano atual

async function mensais(m) {
  if (!M.carregado) { m.innerHTML = '<p style="color:var(--mut)">Carregando mensais...</p>'; if (!(await carregarMensais())) return; }
  if (!M.ano) M.ano = ANO_ATUAL();
  const subs = [['fixos', 'Fixos'], ['avulsos', 'Avulsos']];
  m.innerHTML = `<div class="sub">${subs.map(([k, t]) => `<button data-ms="${k}" class="${M.sub === k ? 'on' : ''}">${t}</button>`).join('')}
    <select id="mano" style="width:auto">${anosMensais().map(a => `<option ${a === M.ano ? 'selected' : ''}>${a}</option>`).join('')}</select></div><div id="mcorpo"></div>`;
  m.querySelectorAll('[data-ms]').forEach(b => b.onclick = () => { M.sub = b.dataset.ms; M.filtro = ''; mensais(m); });
  m.querySelector('#mano').onchange = e => { M.ano = +e.target.value; mensais(m); };
  const corpo = m.querySelector('#mcorpo');
  M.sub === 'fixos' ? fixos(corpo, m) : avulsos(corpo, m);
}

// Barra comum: busca, operador (só administrador), botões.
function barraMensal(extra) {
  const ops = S.perfil.is_admin ? `<select id="mop" style="flex:0 1 220px"><option value="">Todos os operadores</option>${operadores().map(p => `<option value="${p.id}" ${M.op === p.id ? 'selected' : ''}>${esc(p.nome || p.email)}</option>`).join('')}<option value="-" ${M.op === '-' ? 'selected' : ''}>Sem operador</option></select>` : '';
  return `<div class="bar"><input id="mq" placeholder="Buscar empresa, conta, contato..." value="${esc(M.busca)}">${ops}${extra}</div>`;
}
function ligaBarra(corpo, redesenha) {
  const q = corpo.querySelector('#mq');
  q.oninput = e => { M.busca = e.target.value; const p = e.target.selectionStart; redesenha(); const n = document.getElementById('mq'); n.focus(); n.setSelectionRange(p, p); };
  const op = corpo.querySelector('#mop'); if (op) op.onchange = e => { M.op = e.target.value; redesenha(); };
}
const passaOp = r => !M.op || (M.op === '-' ? !r.operador_id : r.operador_id === M.op);

// ---------- Fixos ----------
function fixos(corpo, m) {
  const redesenha = () => fixos(corpo, m);
  const ano = M.ano, ma = ano === ANO_ATUAL() ? mesAnterior() : null;
  const doAno = M.emp.filter(r => r.ano === ano && passaOp(r));
  const ativos = doAno.filter(r => !r.encerrada);
  const q = M.busca.toLowerCase();
  const casa = r => !q || [r.empresa, r.atividade, r.contatos, r.observacoes, ...contasDe(r.id).map(c => c.conta)].some(x => (x || '').toLowerCase().includes(q));
  const contasAtivas = ativos.flatMap(r => contasDe(r.id));
  const aguard = r => contasDe(r.id).some(c => MESES.some((_, i) => c['m' + (i + 1)] === 'aguardando'));
  const faltaMa = r => ma && contasDe(r.id).some(c => !c['m' + ma]);
  const nAg = contasAtivas.reduce((s, c) => s + MESES.filter((_, i) => c['m' + (i + 1)] === 'aguardando').length, 0);
  const nFalta = ma ? contasAtivas.filter(c => !c['m' + ma]).length : 0;
  let rows = (M.encerradas ? doAno : ativos).filter(casa);
  if (M.filtro === 'ag') rows = rows.filter(aguard);
  if (M.filtro === 'falta') rows = rows.filter(faltaMa);
  rows.sort((a, b) => (a.ordem - b.ordem) || a.empresa.localeCompare(b.empresa, 'pt'));
  const ed = pode('editar_empresas'), admin = S.perfil.is_admin;
  const kpi = (k, n, t, cls = '') => `<div class="kpi ${cls} ${M.filtro === k ? 'sel' : ''}" data-mf="${k}"><b>${n}</b>${t}</div>`;
  const prox = ano + 1, temProx = M.emp.some(r => r.ano === prox);
  corpo.innerHTML = `<div class="kpis">${kpi('', ativos.length, 'Empresas ativas')}${kpi('', contasAtivas.length, 'Contas')}${kpi('ag', nAg, 'Meses aguardando lançamento', nAg ? 'rd' : '')}${ma ? kpi('falta', nFalta, `Contas sem ${MESES[ma - 1]} lançado`, nFalta ? 'rd' : '') : ''}</div>
    ${barraMensal(`<label class="pc" style="display:flex;align-items:center;gap:6px;margin:0;text-transform:none;font-weight:400;color:var(--tx)"><input type="checkbox" id="menc" style="width:auto" ${M.encerradas ? 'checked' : ''}> Mostrar encerradas</label>
      ${pode('criar_empresas') ? `<button class="btn" id="mnova">+ Empresa</button>${doAno.length && !temProx ? `<button class="btn sec" id="mcopia">Copiar empresas para ${prox}</button>` : ''}` : ''}
      <button class="btn sec" id="mxl" title="Baixa em Excel as empresas e contas que estão na tela, com as marcações dos meses">Baixar Excel</button>
      <span style="align-self:center;color:var(--mut)">${rows.length} empresa(s)</span>`)}
    <div class="leg"><span class="mok">OK</span> lançado <span class="mag">OK</span> aguardando lançamento <span class="mvz"></span> não feito${ed ? ' · clique no mês para mudar' : ''}</div>
    <div class="tw" style="max-height:calc(100vh - 300px)"><table class="tl tm"><thead><tr><th>#</th><th>Empresa</th>${admin ? '<th>Operador</th>' : ''}<th>Form</th><th>Type</th><th>Due date</th><th>Conta</th>${MESES.map((t, i) => `<th class="mc0 ${ma === i + 1 ? 'mcur' : ''}">${t}</th>`).join('')}<th>Observações</th></tr></thead><tbody>
    ${rows.map((r, n) => {
      const cs = contasDe(r.id), span = Math.max(cs.length, 1), linhas = cs.length ? cs : [null];
      const cls = r.encerrada ? 'menc' : '';
      return linhas.map((c, j) => `<tr class="${cls} ${j === 0 ? 'mtop' : ''}">${j === 0 ? `
        <td rowspan="${span}">${n + 1}</td>
        <td rowspan="${span}" class="memp" data-me="${r.id}"><b ${r.acesso_online ? 'class="monl" title="Acesso online"' : ''}>${esc(r.empresa)}</b>${r.atividade ? `<br><small>${esc(r.atividade)}</small>` : ''}${flags(r)}</td>
        ${admin ? `<td rowspan="${span}">${esc(nomeOp(r.operador_id))}</td>` : ''}
        <td rowspan="${span}">${esc(r.form)}</td><td rowspan="${span}">${esc(r.tipo)}</td><td rowspan="${span}">${fmtData(r.due_date)}</td>` : ''}
        <td>${c ? esc(c.conta) : '<small style="color:var(--mut)">sem contas</small>'}</td>
        ${MESES.map((_, i) => c ? `<td class="mc0 ${ed ? 'mclk' : ''} ${ma === i + 1 ? 'mcur' : ''}" data-mc="${c.id}" data-mm="${i + 1}">${celMes(c['m' + (i + 1)])}</td>` : '<td class="mc0"></td>').join('')}
        ${j === 0 ? `<td rowspan="${span}" class="mobs">${esc(r.observacoes)}</td>` : ''}</tr>`).join('');
    }).join('') || `<tr><td colspan="20">Nenhuma empresa em ${ano}.</td></tr>`}
    </tbody></table></div>
    <div class="cards">${rows.map(r => `<div class="c ${r.encerrada ? 'menc' : ''}"><b data-me="${r.id}">${esc(r.empresa)}</b><small>${esc([r.form, r.tipo].filter(Boolean).join(' · '))}${r.due_date ? ' · due ' + fmtData(r.due_date) : ''}${admin ? ' · ' + esc(nomeOp(r.operador_id)) : ''}</small>${flags(r)}
      ${contasDe(r.id).map(c => `<div class="mcc"><small>${esc(c.conta)}</small><div class="mgr">${MESES.map((t, i) => `<span class="${ed ? 'mclk' : ''} ${c['m' + (i + 1)] === 'lancado' ? 'gl' : c['m' + (i + 1)] === 'aguardando' ? 'ga' : ''}" data-mc="${c.id}" data-mm="${i + 1}">${t[0]}</span>`).join('')}</div></div>`).join('') || '<small>sem contas</small>'}
      ${r.observacoes ? `<small>${esc(r.observacoes)}</small>` : ''}</div>`).join('') || `<div class="c">Nenhuma empresa em ${ano}.</div>`}</div>`;
  ligaBarra(corpo, redesenha);
  corpo.querySelector('#menc').onchange = e => { M.encerradas = e.target.checked; redesenha(); };
  corpo.querySelectorAll('[data-mf]').forEach(k => k.onclick = () => { M.filtro = M.filtro === k.dataset.mf ? '' : k.dataset.mf; redesenha(); });
  corpo.querySelectorAll('[data-me]').forEach(el => el.onclick = () => formMensal(M.emp.find(x => x.id == el.dataset.me), m));
  if (ed) corpo.querySelectorAll('.mclk[data-mc]').forEach(el => el.onclick = () => trocaMes('mensais_contas', M.contas, +el.dataset.mc, +el.dataset.mm, redesenha));
  const nv = corpo.querySelector('#mnova'); if (nv) nv.onclick = () => formMensal(null, m);
  const cp = corpo.querySelector('#mcopia'); if (cp) cp.onclick = () => copiarAno(ano, prox, m);
  corpo.querySelector('#mxl').onclick = () => excelFixos(rows, ano);
}

const FLAGS = [['inventory', 'Inventory'], ['sales_tax', 'Sales tax'], ['dec_1099', '1099'], ['payroll', 'Payroll'], ['personal_tax', 'Personal tax']];
const flags = r => { const t = FLAGS.filter(([k]) => r[k]).map(([, n]) => `<span class="tag">${n}</span>`); return t.length ? `<div style="margin-top:3px;display:flex;gap:3px;flex-wrap:wrap">${t.join('')}</div>` : ''; };

// Clique num mês: grava só aquela coluna (duas pessoas podem marcar meses diferentes ao mesmo tempo).
async function trocaMes(tabela, lista, id, mes, redesenha) {
  const r = lista.find(x => x.id === id); if (!r) return;
  const k = 'm' + mes, novo = PROX[r[k] || ''] || null;
  const { data, error } = await sb.from(tabela).update({ [k]: novo }).eq('id', id).select('*');
  if (error) return toast(traduz(error.message));
  if (!data.length) return toast('Não foi possível alterar. Recarregue a página.');
  Object.assign(r, data[0]); redesenha();
}

// ---------- Cadastro de empresa mensal (com as contas) ----------
const CAMPOS_M = [
  ['empresa', 'Empresa', 'text'], ['atividade', 'Atividade / notas', 'text'], ['form', 'Form', 'text'], ['tipo', 'Type', 'text'], ['due_date', 'Due date', 'date'],
  ['sb_loan', 'SB loan', 'text'], ['annual_report', 'Annual report', 'text'], ['boi', 'BOI', 'text'], ['proseries', 'ProSeries', 'text'], ['hora_marcada', 'Hora marcada', 'text'],
  ['contatos', 'Contatos (nome, telefone, e-mail)', 'area'], ['extratos', 'Extratos: como chegam (não coloque senhas aqui)', 'area'], ['observacoes', 'Observações', 'area']
];
const CHECKS_M = [...FLAGS, ['acesso_online', 'Acesso online'], ['encerrada', 'Encerrada']];

function selOperador(atual) {
  if (!S.perfil.is_admin) return `<input value="${esc(nomeOp(atual || S.user.id))}" disabled>`;
  return `<select id="mf_operador_id"><option value="">(escolha o operador)</option>${operadores().map(p => `<option value="${p.id}" ${p.id === atual ? 'selected' : ''}>${esc(p.nome || p.email)}</option>`).join('')}</select>`;
}

function formMensal(r, m) {
  const novo = !r; r = r || { ano: M.ano };
  const podeSalvar = pode(novo ? 'criar_empresas' : 'editar_empresas');
  let contas = novo ? [] : contasDe(r.id).map(c => ({ id: c.id, conta: c.conta }));
  const campo = ([k, t, tp]) => `<div class="${tp === 'area' ? 'w' : ''}"><label>${t}</label>${tp === 'area' ? `<textarea id="mf_${k}">${esc(r[k])}</textarea>` : `<input id="mf_${k}" type="${tp}" value="${esc(r[k])}">`}</div>`;
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<form class="mc"><h2>${novo ? 'Nova empresa mensal' : esc(r.empresa)} <span style="color:var(--mut);font-size:15px">${r.ano}</span></h2>
    <div class="fg"><div><label>Operador</label>${selOperador(r.operador_id)}</div>${CAMPOS_M.map(campo).join('')}</div>
    <div class="mchk">${CHECKS_M.map(([k, t]) => `<label><input type="checkbox" id="mf_${k}" ${r[k] ? 'checked' : ''}> ${t}</label>`).join('')}</div>
    <h3 style="margin:14px 0 6px;color:var(--az);font-size:15px">Contas (banco, cartão)</h3><div id="mlc"></div>
    ${podeSalvar ? '<button type="button" class="btn sec" id="madc">+ Conta</button>' : ''}
    <div id="er"></div><div class="acts">${novo || !S.perfil.is_admin ? '' : '<button type="button" class="btn rd" id="del">Excluir</button>'}<button type="button" class="btn sec" id="cx">Cancelar</button>${podeSalvar ? '<button class="btn ok" id="sv">Salvar</button>' : ''}</div></form>`;
  document.body.appendChild(d);
  const lc = d.querySelector('#mlc');
  const lerContas = () => lc.querySelectorAll('input[data-ci]').forEach(i => contas[i.dataset.ci].conta = i.value);
  const desenhaContas = () => {
    lc.innerHTML = contas.map((c, i) => c.apagar ? '' : `<div style="display:flex;gap:6px;margin-bottom:6px"><input data-ci="${i}" value="${esc(c.conta)}" placeholder="Ex.: Chase Chk 1234" ${podeSalvar ? '' : 'disabled'}>${podeSalvar ? `<button type="button" class="btn rd" data-cx="${i}" title="Remover conta">×</button>` : ''}</div>`).join('') || '<p style="color:var(--mut);margin:0 0 6px">Nenhuma conta.</p>';
    lc.querySelectorAll('[data-cx]').forEach(b => b.onclick = async () => {
      lerContas(); const c = contas[b.dataset.cx];
      if (c.id && !(await confirmar(`Remover a conta "${c.conta}" e as marcações de meses dela?`, 'Remover conta', 'Remover'))) return;
      c.id ? c.apagar = true : contas.splice(b.dataset.cx, 1); desenhaContas();
    });
  };
  desenhaContas();
  const fechar = () => d.remove();
  d.querySelector('#cx').onclick = fechar;
  d.onclick = e => { if (e.target === d) fechar(); };
  if (!podeSalvar) d.querySelectorAll('.fg input, .fg select, .fg textarea, .mchk input').forEach(x => x.disabled = true);
  const ad = d.querySelector('#madc'); if (ad) ad.onclick = () => { lerContas(); contas.push({ conta: '' }); desenhaContas(); lc.querySelector(`input[data-ci="${contas.length - 1}"]`).focus(); };
  const del = d.querySelector('#del');
  if (del) del.onclick = async () => {
    if (!(await confirmar(`Excluir "${r.empresa}" de ${r.ano} com todas as contas e meses? Esta ação não pode ser desfeita.`))) return;
    const { error } = await sb.from('mensais_empresas').delete().eq('id', r.id);
    if (error) return toast(traduz(error.message));
    fechar(); await carregarMensais(); mensais(m); toast('Empresa excluída.');
  };
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); if (!podeSalvar) return;
    lerContas();
    const o = { ano: r.ano };
    CAMPOS_M.forEach(([k]) => { const v = d.querySelector('#mf_' + k).value.trim(); o[k] = v === '' ? null : v; });
    CHECKS_M.forEach(([k]) => o[k] = d.querySelector('#mf_' + k).checked);
    if (S.perfil.is_admin) o.operador_id = d.querySelector('#mf_operador_id').value || null;
    const erro = t => { sv.disabled = false; d.querySelector('#er').innerHTML = `<div class="msg">${esc(t)}</div>`; };
    const sv = d.querySelector('#sv'); sv.disabled = true;
    if (!o.empresa) return erro('Informe o nome da empresa.');
    if (S.perfil.is_admin && !o.operador_id) return erro('Escolha o operador desta empresa.');
    let id = r.id;
    if (novo) {
      o.ordem = M.emp.filter(x => x.ano === r.ano).reduce((a, x) => Math.max(a, x.ordem || 0), 0) + 1;
      const res = await sb.from('mensais_empresas').insert(o).select('id');
      if (res.error) return erro(traduz(res.error.message));
      id = res.data[0].id;
    } else {
      const res = await sb.from('mensais_empresas').update(o).eq('id', r.id).eq('atualizado_em', r.atualizado_em).select('id');
      if (res.error) return erro(traduz(res.error.message));
      if (!res.data.length) return erro('Outra pessoa alterou esta empresa enquanto você editava. Copie o que mudou, feche e abra de novo.');
    }
    // Contas: remove as marcadas, renomeia as que mudaram e cria as novas (na ordem da tela).
    const vivas = contas.filter(c => !c.apagar && c.conta.trim());
    for (const c of contas.filter(c => c.id && (c.apagar || !c.conta.trim()))) { const x = await sb.from('mensais_contas').delete().eq('id', c.id); if (x.error) return erro(traduz(x.error.message)); }
    for (const [i, c] of vivas.entries()) {
      const x = c.id ? await sb.from('mensais_contas').update({ conta: c.conta.trim(), ordem: i }).eq('id', c.id)
        : await sb.from('mensais_contas').insert({ empresa_id: id, conta: c.conta.trim(), ordem: i });
      if (x.error) return erro(traduz(x.error.message));
    }
    fechar(); await carregarMensais(); mensais(m); toast('Salvo.');
  };
}

// Começa o ano seguinte com as mesmas empresas e contas, meses em branco (como copiar a aba do ano na planilha).
async function copiarAno(de, para, m) {
  const base = M.emp.filter(r => r.ano === de && !r.encerrada && passaOp(r));
  if (!base.length) return toast('Nenhuma empresa ativa para copiar.');
  if (!(await confirmar(`Criar ${para} com ${base.length} empresa(s) ativa(s) de ${de} e as contas delas, com os meses em branco? Empresas encerradas não entram.`, `Começar ${para}`, 'Copiar'))) return;
  const tira = ({ id, ano, criado_em, atualizado_em, ...resto }) => resto;
  for (const r of base) {
    const novo = { ...tira(r), ano: para, observacoes: null, due_date: r.due_date ? (+r.due_date.slice(0, 4) + 1) + r.due_date.slice(4) : null };
    if (!S.perfil.is_admin) delete novo.operador_id;
    const res = await sb.from('mensais_empresas').insert(novo).select('id');
    if (res.error) { toast(traduz(res.error.message)); break; }
    const cs = contasDe(r.id).map((c, i) => ({ empresa_id: res.data[0].id, conta: c.conta, ordem: i }));
    if (cs.length) { const x = await sb.from('mensais_contas').insert(cs); if (x.error) { toast(traduz(x.error.message)); break; } }
  }
  await carregarMensais(); M.ano = para; mensais(m); toast(`${para} criado.`);
}

// ---------- Avulsos ----------
function avulsos(corpo, m) {
  const redesenha = () => avulsos(corpo, m);
  const admin = S.perfil.is_admin, ed = pode('editar_empresas');
  const q = M.busca.toLowerCase();
  const rows = M.av.filter(r => r.ano === M.ano && passaOp(r) && (!q || [r.empresa, r.pedido_por, r.comentarios, r.periodo].some(x => (x || '').toLowerCase().includes(q))))
    .sort((a, b) => String(a.data_pedido || '9').localeCompare(String(b.data_pedido || '9')) || a.id - b.id);
  const abertos = rows.filter(r => !r.data_conclusao).length;
  corpo.innerHTML = `<div class="kpis"><div class="kpi"><b>${rows.length}</b>Pedidos avulsos</div><div class="kpi ${abertos ? 'rd' : ''}"><b>${abertos}</b>Sem data de conclusão</div></div>
    ${barraMensal(`${pode('criar_empresas') ? '<button class="btn" id="mnav">+ Avulso</button>' : ''}<button class="btn sec" id="mxl" title="Baixa em Excel os pedidos avulsos que estão na tela, com as marcações dos meses">Baixar Excel</button><span style="align-self:center;color:var(--mut)">${rows.length} pedido(s)</span>`)}
    <div class="leg"><span class="mok">OK</span> lançado <span class="mag">OK</span> aguardando lançamento${ed ? ' · clique no mês para mudar, na empresa para abrir' : ''}</div>
    <div class="tw" style="max-height:calc(100vh - 300px)"><table class="tl tm"><thead><tr><th>Data</th><th>Empresa</th>${admin ? '<th>Operador</th>' : ''}<th>Meses</th><th>Pedido por</th>${MESES.map(t => `<th class="mc0">${t}</th>`).join('')}<th>Início</th><th>Conclusão</th><th>Comentários</th></tr></thead><tbody>
    ${rows.map(r => `<tr class="mtop"><td>${fmtData(r.data_pedido)}</td><td class="memp" data-ma="${r.id}"><b>${esc(r.empresa)}</b></td>${admin ? `<td>${esc(nomeOp(r.operador_id))}</td>` : ''}<td>${esc(r.periodo)}</td><td>${esc(r.pedido_por)}</td>
      ${MESES.map((_, i) => `<td class="mc0 ${ed ? 'mclk' : ''}" data-mv="${r.id}" data-mm="${i + 1}">${celMes(r['m' + (i + 1)])}</td>`).join('')}
      <td>${fmtData(r.data_inicio)}</td><td>${fmtData(r.data_conclusao)}</td><td class="mobs">${esc(r.comentarios)}</td></tr>`).join('') || `<tr><td colspan="20">Nenhum pedido avulso em ${M.ano}.</td></tr>`}
    </tbody></table></div>
    <div class="cards">${rows.map(r => `<div class="c"><b data-ma="${r.id}">${esc(r.empresa)}</b><small>${fmtData(r.data_pedido)} · ${esc(r.periodo)} · ${esc(r.pedido_por)}${admin ? ' · ' + esc(nomeOp(r.operador_id)) : ''}</small>
      <div class="mgr">${MESES.map((t, i) => `<span class="${ed ? 'mclk' : ''} ${r['m' + (i + 1)] === 'lancado' ? 'gl' : r['m' + (i + 1)] === 'aguardando' ? 'ga' : ''}" data-mv="${r.id}" data-mm="${i + 1}">${t[0]}</span>`).join('')}</div>
      <small>Início ${fmtData(r.data_inicio) || '—'} · conclusão ${fmtData(r.data_conclusao) || '—'}</small>${r.comentarios ? `<small>${esc(r.comentarios)}</small>` : ''}</div>`).join('') || `<div class="c">Nenhum pedido avulso em ${M.ano}.</div>`}</div>`;
  ligaBarra(corpo, redesenha);
  corpo.querySelectorAll('[data-ma]').forEach(el => el.onclick = () => formAvulso(M.av.find(x => x.id == el.dataset.ma), m));
  if (ed) corpo.querySelectorAll('.mclk[data-mv]').forEach(el => el.onclick = () => trocaMes('mensais_avulsos', M.av, +el.dataset.mv, +el.dataset.mm, redesenha));
  const nv = corpo.querySelector('#mnav'); if (nv) nv.onclick = () => formAvulso(null, m);
  corpo.querySelector('#mxl').onclick = () => excelAvulsos(rows, M.ano);
}

const CAMPOS_AV = [['data_pedido', 'Data do pedido', 'date'], ['empresa', 'Empresa', 'text'], ['periodo', 'Meses (ex.: JAN - SEPT)', 'text'], ['pedido_por', 'Pedido por', 'text'],
  ['data_inicio', 'Data início', 'date'], ['data_conclusao', 'Data conclusão', 'date'], ['comentarios', 'Comentários', 'area']];
function formAvulso(r, m) {
  const novo = !r; r = r || { ano: M.ano, data_pedido: hoje() };
  const podeSalvar = pode(novo ? 'criar_empresas' : 'editar_empresas');
  const campo = ([k, t, tp]) => `<div class="${tp === 'area' ? 'w' : ''}"><label>${t}</label>${tp === 'area' ? `<textarea id="af_${k}">${esc(r[k])}</textarea>` : `<input id="af_${k}" type="${tp}" value="${esc(r[k])}">`}</div>`;
  const d = document.createElement('div'); d.className = 'modal';
  d.innerHTML = `<form class="mc"><h2>${novo ? 'Novo pedido avulso' : esc(r.empresa)} <span style="color:var(--mut);font-size:15px">${r.ano}</span></h2>
    <div class="fg"><div><label>Operador</label>${selOperador(r.operador_id).replace('mf_operador_id', 'af_operador_id')}</div>${CAMPOS_AV.map(campo).join('')}</div>
    <div id="er"></div><div class="acts">${novo || !S.perfil.is_admin ? '' : '<button type="button" class="btn rd" id="del">Excluir</button>'}<button type="button" class="btn sec" id="cx">Cancelar</button>${podeSalvar ? '<button class="btn ok" id="sv">Salvar</button>' : ''}</div></form>`;
  document.body.appendChild(d);
  const fechar = () => d.remove();
  d.querySelector('#cx').onclick = fechar;
  d.onclick = e => { if (e.target === d) fechar(); };
  if (!podeSalvar) d.querySelectorAll('.fg input, .fg select, .fg textarea').forEach(x => x.disabled = true);
  const del = d.querySelector('#del');
  if (del) del.onclick = async () => {
    if (!(await confirmar(`Excluir o pedido avulso de "${r.empresa}"? Esta ação não pode ser desfeita.`))) return;
    const { error } = await sb.from('mensais_avulsos').delete().eq('id', r.id);
    if (error) return toast(traduz(error.message));
    fechar(); await carregarMensais(); mensais(m); toast('Pedido excluído.');
  };
  d.querySelector('form').onsubmit = async e => {
    e.preventDefault(); if (!podeSalvar) return;
    const o = { ano: r.ano };
    CAMPOS_AV.forEach(([k]) => { const v = d.querySelector('#af_' + k).value.trim(); o[k] = v === '' ? null : v; });
    if (S.perfil.is_admin) o.operador_id = d.querySelector('#af_operador_id').value || null;
    const sv = d.querySelector('#sv'); sv.disabled = true;
    const erro = t => { sv.disabled = false; d.querySelector('#er').innerHTML = `<div class="msg">${esc(t)}</div>`; };
    if (!o.empresa) return erro('Informe o nome da empresa.');
    if (S.perfil.is_admin && !o.operador_id) return erro('Escolha o operador deste pedido.');
    const res = novo ? await sb.from('mensais_avulsos').insert(o).select('id')
      : await sb.from('mensais_avulsos').update(o).eq('id', r.id).eq('atualizado_em', r.atualizado_em).select('id');
    if (res.error) return erro(traduz(res.error.message));
    if (!res.data.length) return erro('Outra pessoa alterou este pedido enquanto você editava. Feche e abra de novo.');
    fechar(); await carregarMensais(); mensais(m); toast('Salvo.');
  };
}

// ---------- Baixar Excel das mensais: o que está na tela, no formato da planilha ----------
// Mês: "OK" preto = lançado, "OK" vermelho = aguardando lançamento, vazio = não feito (como na planilha).
const xlMes = v => v === 'lancado' ? { v: 'OK', b: 1 } : v === 'aguardando' ? { v: 'OK', cor: '#FF0000', b: 1 } : { v: '' };
const xlSN = v => ({ v: v ? 'YES' : 'NO' });
function baixarBlob(blob, nome, msg) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(msg);
}
function excelFixos(rows, ano) {
  if (!rows.length) return toast('Nenhuma empresa para baixar.');
  const admin = S.perfil.is_admin;
  const cab = ['#', 'Empresa', 'Atividade / notas', ...(admin ? ['Operador'] : []), 'Form', 'Type', 'Due date', 'Inventory', 'Sales tax', '1099', 'Payroll', 'Personal tax',
    'SB loan', 'Annual report', 'BOI', 'Contatos', 'Extratos', 'Conta', ...MESES, 'Observações', 'ProSeries', 'Hora marcada', 'Encerrada'];
  const larg = [5, 34, 30, ...(admin ? [18] : []), 9, 14, 11, 10, 10, 7, 9, 12, 14, 14, 10, 32, 26, 24, ...MESES.map(() => 6), 34, 12, 12, 10];
  const linhas = [];
  rows.forEach((r, n) => {
    const cs = contasDe(r.id), lista = cs.length ? cs : [null];
    lista.forEach((c, j) => {
      const prim = j === 0, so = v => prim ? v : { v: '' }; // dados da empresa só na primeira linha, como na planilha
      const nome = { v: r.empresa, b: 1, bg: r.acesso_online ? '#92D050' : undefined };
      linhas.push([{ v: String(n + 1) }, nome, so({ v: r.atividade }), ...(admin ? [{ v: nomeOp(r.operador_id) }] : []),
        so({ v: r.form }), so({ v: r.tipo }), so({ v: r.due_date, t: 'd' }), so(xlSN(r.inventory)), so(xlSN(r.sales_tax)), so(xlSN(r.dec_1099)), so(xlSN(r.payroll)), so(xlSN(r.personal_tax)),
        so({ v: r.sb_loan }), so({ v: r.annual_report }), so({ v: r.boi }), so({ v: r.contatos }), so({ v: r.extratos }),
        { v: c ? c.conta : '' }, ...MESES.map((_, i) => c ? xlMes(c['m' + (i + 1)]) : { v: '' }),
        so({ v: r.observacoes, cor: '#C00000' }), so({ v: r.proseries }), so({ v: r.hora_marcada }), so({ v: r.encerrada ? 'SIM' : '' })]);
    });
  });
  baixarBlob(gerarXlsx({ aba: `Fixos ${ano}`, cabecalho: cab, larguras: larg, linhas }), `controle-mensais-fixos-${ano}-${hoje()}.xlsx`,
    `Planilha gerada com ${rows.length} empresa${rows.length > 1 ? 's' : ''}.`);
}
function excelAvulsos(rows, ano) {
  if (!rows.length) return toast('Nenhum pedido avulso para baixar.');
  const admin = S.perfil.is_admin;
  const cab = ['Data', 'Empresa', ...(admin ? ['Operador'] : []), 'Meses', 'Pedido por', ...MESES, 'Data início', 'Data conclusão', 'Comentários'];
  const larg = [11, 34, ...(admin ? [18] : []), 14, 16, ...MESES.map(() => 6), 12, 14, 40];
  const linhas = rows.map(r => [{ v: r.data_pedido, t: 'd' }, { v: r.empresa, b: 1 }, ...(admin ? [{ v: nomeOp(r.operador_id) }] : []), { v: r.periodo }, { v: r.pedido_por },
    ...MESES.map((_, i) => xlMes(r['m' + (i + 1)])), { v: r.data_inicio, t: 'd' }, { v: r.data_conclusao, t: 'd' }, { v: r.comentarios }]);
  baixarBlob(gerarXlsx({ aba: `Avulsos ${ano}`, cabecalho: cab, larguras: larg, linhas }), `controle-mensais-avulsos-${ano}-${hoje()}.xlsx`,
    `Planilha gerada com ${rows.length} pedido${rows.length > 1 ? 's' : ''}.`);
}

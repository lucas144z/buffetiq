/*
 * BuffetIQ · controlador do painel: gera o dia simulado, controla o relógio e desenha cada aba.
 *   Para o gerente: "Agora" (o que fazer neste momento) e "Resumo do dia".
 *   Para a demonstração: "Ao vivo · ESP32" (js/aovivo.js) e "Como testamos" (gabarito, detector e dados).
 * Parâmetros na URL (úteis para prints e para o vídeo):
 *   ?t=12:40&aba=agora&semente=507&cenario=problemas&dia=quinta&vel=120&tocar=1&tema=escuro&cuba=arroz
 */
(function () {
  'use strict';
  const BV = globalThis.BV;
  const { CONFIG: C, DIAS, fmtHora, fmtMin, fmtNum, fmtReais, fmtKg, hm } = BV.Cardapio;
  const G = BV.Graficos, esc = G.esc;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const ABAS = ['agora', 'resumo', 'aovivo', 'testes'];
  const ABAS_ANTIGAS = { geral: 'agora', filas: 'agora', cubas: 'agora', mix: 'resumo', validacao: 'testes', dados: 'testes' };
  const est = { semente: 507, cenario: 'problemas', dia: 'quinta', t: hm('13:00'), tocando: false, vel: 120, aba: 'agora', cuba: 'arroz' };
  let sim = null, ind = null, valid = null, ultimoI = -1;
  let validDesenhada = false, dadosDesenhados = false, custosMontados = false;
  const DATAS = { segunda: '2026-11-23', terca: '2026-11-24', quarta: '2026-11-25', quinta: '2026-11-26', sexta: '2026-11-27' };

  const meta = C.metaChurrasqueira_min, metaPed = C.metaPrimeiroPedido_min;
  const ICONE = { bom: '✓', ok: '✓', atencao: '!', critico: '▲', info: 'i' };
  const ROTULO = { critico: '▲ Crítico', atencao: '! Atenção', info: 'i Para saber', ok: '✓ Ok' };
  const num = (v, c = 1) => (v == null || !isFinite(v) ? '–' : fmtNum(v, c));

  /* ---------- URL ---------- */
  function lerURL() {
    const q = new URLSearchParams(location.search);
    if (q.get('semente')) est.semente = Math.max(1, parseInt(q.get('semente'), 10) || 507);
    if (q.get('cenario') && BV.Cardapio.CENARIOS[q.get('cenario')]) est.cenario = q.get('cenario');
    if (q.get('dia') && DIAS[q.get('dia')]) est.dia = q.get('dia');
    if (q.get('t') && /^\d{1,2}:\d{2}$/.test(q.get('t'))) est.t = Math.min(C.fechamento, Math.max(C.abertura, hm(q.get('t'))));
    if (q.get('aba')) est.aba = ABAS_ANTIGAS[q.get('aba')] || q.get('aba');
    if (q.get('vel')) est.vel = parseInt(q.get('vel'), 10) || 120;
    if (q.get('cuba')) est.cuba = q.get('cuba');
    const tema = q.get('tema');
    if (tema === 'escuro') document.documentElement.dataset.theme = 'dark';
    else if (tema === 'claro') document.documentElement.dataset.theme = 'light';
    else {
      try { const salvo = localStorage.getItem('painel-tema'); if (salvo) document.documentElement.dataset.theme = salvo; } catch (e) { /* sem armazenamento */ }
    }
    return q.get('tocar') === '1';
  }
  function gravarURL() {
    const q = new URLSearchParams({ aba: est.aba, semente: est.semente, cenario: est.cenario, dia: est.dia });
    try { history.replaceState(null, '', '?' + q.toString()); } catch (e) { /* file:// em alguns navegadores */ }
  }

  /* ---------- dia ---------- */
  function gerarDia() {
    sim = BV.Simulador.simularDia({ semente: est.semente, dia: est.dia, cenario: est.cenario });
    ind = BV.Indicadores.calcular(sim);
    valid = null;
    ultimoI = -1;
    validDesenhada = dadosDesenhados = custosMontados = false;
    $('#dia-desc').textContent = `${DIAS[est.dia].nome} · ${DIAS[est.dia].tema}`;
    $('#selo-dados').textContent = `Dia simulado nº ${est.semente}`;
    $('#selo-dados').title = est.cenario === 'problemas' ? 'Com 3 problemas escondidos para o painel achar' : 'Dia normal, sem problemas escondidos';
    $('#sel-cenario').value = est.cenario;
    $('#sel-dia').value = est.dia;
    $('#inp-semente').value = est.semente;
    montarMarcas();
    montarSelectCubas();
    gravarURL();
    render(true);
  }
  const idxAgora = () => Math.max(0, Math.min(ind.M - 1, Math.floor((est.t - sim.T0) / 60) - 1));

  /* ---------- linha do tempo ---------- */
  function montarTrilho() {
    const r = $('#tempo');
    r.min = C.abertura;
    r.max = C.fechamento;
    r.step = 60;
    const span = C.fechamento - C.abertura;
    let h = '';
    for (let t = C.abertura; t <= C.fechamento; t += 1800) h += `<span style="left:${((t - C.abertura) / span) * 100}%">${fmtHora(t)}</span>`;
    $('#escala').innerHTML = h;
  }
  // cada ponto é um alerta do dia (vermelho = crítico, amarelo = atenção); clicar leva até aquele horário
  function montarMarcas() {
    const span = C.fechamento - C.abertura;
    $('#marcas').innerHTML = ind.alertas
      .filter((a) => a.nivel === 'critico' || a.nivel === 'atencao')
      .map((a) => `<i class="${a.nivel}" data-t="${a.t}" tabindex="0" role="button" style="left:${(Math.min(span, Math.max(0, a.t - C.abertura)) / span) * 100}%" title="${fmtHora(a.t)} · ${esc(a.texto)}" aria-label="Alerta das ${fmtHora(a.t)}: ${esc(a.texto)}"></i>`)
      .join('');
    $$('#marcas i').forEach((m) => {
      const ir = () => { pausar(); est.t = Math.min(C.fechamento, +m.dataset.t + 60); render(true); };
      m.addEventListener('click', ir);
      m.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(); } });
    });
  }

  /* ---------- reprodução ---------- */
  let ultimoQuadro = 0, ultimoDesenho = 0;
  function quadro(ts) {
    if (!est.tocando) return;
    const dt = ultimoQuadro ? Math.min(0.25, (ts - ultimoQuadro) / 1000) : 0;
    ultimoQuadro = ts;
    est.t = Math.min(C.fechamento, est.t + dt * est.vel);
    if (ts - ultimoDesenho > 90) { render(false); ultimoDesenho = ts; }
    if (est.t >= C.fechamento) { pausar(); render(true); return; }
    requestAnimationFrame(quadro);
  }
  function tocar() {
    if (est.t >= C.fechamento) est.t = C.abertura;
    est.tocando = true;
    ultimoQuadro = 0;
    $('#btn-play').textContent = '❚❚ Pausar';
    requestAnimationFrame(quadro);
  }
  function pausar() {
    est.tocando = false;
    $('#btn-play').textContent = est.t >= C.fechamento ? '↺ Reproduzir de novo' : '▶ Reproduzir o dia';
  }

  /* ---------- desenho ---------- */
  function render(forcar) {
    $('#relogio').textContent = fmtHora(est.t);
    $('#tempo').value = est.t;
    const i = idxAgora();
    if (!forcar && i === ultimoI) {
      if (est.aba === 'testes') desenharSinal(); // a curva da balança anda a cada segundo
      return;
    }
    ultimoI = i;
    if (est.aba === 'aovivo') return;
    const r = ind.resumo(i);
    if (est.aba === 'agora') renderAgora(r, i);
    else if (est.aba === 'resumo') renderResumo(r, i);
    else if (est.aba === 'testes') renderTestes(r);
  }

  function status(nivel, texto) { return { nivel, texto }; }
  function kpi(o) {
    return `<div class="kpi"><div class="rotulo-kpi">${esc(o.rotulo)}</div>` +
      `<div class="valor">${o.valor}${o.unidade ? `<small>${esc(o.unidade)}</small>` : ''}</div>` +
      (o.status ? `<span class="status ${o.status.nivel}">${ICONE[o.status.nivel]} ${esc(o.status.texto)}</span>` : '') +
      (o.detalhe ? `<div class="detalhe">${o.detalhe}</div>` : '') + '</div>';
  }
  function cartao(a, classe) {
    return `<article class="${classe} ${a.nivel}"><div class="acao-topo"><span>${esc(a.area)}</span><span class="status ${a.nivel}">${ROTULO[a.nivel] || ''}</span></div>` +
      `<h3>${esc(a.titulo)}</h3><p>${esc(a.texto)}</p><div class="faca">${esc(a.acao)}</div></article>`;
  }
  function piorPraca(r) {
    const pp = r.porPraca.filter((p) => p.n >= 6);
    if (!pp.length) return null;
    return pp.reduce((a, b) => (b.mediana > a.mediana ? b : a));
  }

  /* ===== Agora ===== */
  function acoesAgora(r) {
    const lista = [];
    const ep = r.episodiosChurras.find((e) => e.aberto);
    if (ep) {
      lista.push({
        nivel: 'critico', area: 'Churrasqueira',
        titulo: `Espera de ${fmtMin(r.esperaChurras)} na churrasqueira`,
        texto: ep.quedaVazao
          ? `O balcão está servindo ${fmtNum(ep.vazaoDurante, 1)} clientes por minuto; o normal é ${fmtNum(ind.capChurras, 0)}. Falta gente servindo.`
          : `O balcão serve no ritmo normal, mas chegou mais gente do que cabe. A meta é ${fmtNum(meta, 1)} min.`,
        acao: ep.quedaVazao ? 'Mande alguém de volta ao balcão da churrasqueira.' : 'Abra um 4º ponto de corte até a fila baixar.',
      });
    }
    const urgentes = r.cubas.filter((c) => c.presente && (c.vazia || (isFinite(c.acabaEm) && c.acabaEm < 5)))
      .sort((a, b) => (b.vazia - a.vazia) || (a.acabaEm - b.acabaEm));
    if (urgentes.length) {
      const c = urgentes[0];
      const outras = urgentes.slice(1, 3).map((x) => x.item.nome);
      lista.push({
        nivel: c.vazia ? 'critico' : 'atencao', area: 'Buffet',
        titulo: c.vazia ? `${c.item.nome} acabou` : `${c.item.nome} acaba em ~${fmtNum(Math.max(1, c.acabaEm), 0)} min`,
        texto: outras.length ? `Também perto do fim: ${outras.join(' e ')}.` : `Restam ${fmtKg(c.comida)} na cuba.`,
        acao: c.vazia ? 'Mande a reposição agora.' : 'Peça a reposição para a cozinha.',
      });
    }
    if (r.filaEntrada >= C.filaNaEscada_pessoas) {
      lista.push({
        nivel: 'atencao', area: 'Entrada',
        titulo: 'A fila da entrada chegou à escada',
        texto: `${fmtNum(Math.round(r.filaEntrada))} pessoas esperando; ${fmtNum(r.desistencias)} desistiram na porta hoje.`,
        acao: 'Abra uma segunda frente de pratos e saladas.',
      });
    }
    const pior = piorPraca(r);
    if (pior && pior.mediana > metaPed) {
      lista.push({
        nivel: 'atencao', area: 'Salão',
        titulo: `Praça ${pior.praca} demora para anotar a bebida`,
        texto: `${fmtMin(pior.mediana)} entre a balança e o 1º pedido; a meta é ${metaPed} min.`,
        acao: `Desloque um garçom para a praça ${pior.praca} no pico.`,
      });
    }
    const parado = r.t >= hm('13:30') ? r.cubas.find((c) => c.encalhado) : null;
    if (parado) {
      lista.push({
        nivel: 'info', area: 'Buffet',
        titulo: `${parado.item.nome} quase não sai`,
        texto: `${fmtNum(parado.porCliente, 1)} g por cliente, ${fmtNum(parado.encalhado.relativo * 100)}% do normal do prato.`,
        acao: 'Sirva numa cuba menor ou troque o prato.',
      });
    }
    return lista.slice(0, 4);
  }

  function situacaoCuba(c) {
    if (!c.presente) return { ordem: 3, nivel: 'ausente', chip: '<span class="tag neutro">trocando a cuba</span>' };
    if (c.vazia) return { ordem: 0, nivel: 'critico', chip: '<span class="tag critico">▲ acabou</span>' };
    if (isFinite(c.acabaEm) && c.acabaEm < 6) return { ordem: 1, nivel: 'atencao', chip: `<span class="tag atencao">! acaba em ~${fmtNum(Math.max(1, c.acabaEm), 0)} min</span>` };
    if (c.pct < 0.25) return { ordem: 1, nivel: 'atencao', chip: '<span class="tag atencao">! repor</span>' };
    if (c.encalhado) return { ordem: 2, nivel: '', chip: '<span class="tag info">quase não sai</span>' };
    return { ordem: 4, nivel: '', chip: '' };
  }

  function renderAgora(r, i) {
    const tDados = ind.fimMin(i);
    const acoes = acoesAgora(r);
    $('#acoes').innerHTML = `<div class="acoes-topo"><h2>O que fazer agora</h2><span class="fonte">atualizado às ${fmtHora(tDados)}</span></div>` +
      (acoes.length
        ? `<div class="acoes-lista">${acoes.map((a) => cartao(a, 'acao')).join('')}</div>`
        : '<div class="calmo"><span class="calmo-ic" aria-hidden="true">✓</span><div><b>Tudo dentro do normal.</b><span>Quando algo pedir ação, aparece aqui com o que fazer.</span></div></div>');

    const pior = piorPraca(r);
    const pessoas = Math.round(r.filaEntrada);
    $('#kpis').innerHTML = [
      kpi({
        rotulo: 'Espera na churrasqueira', valor: num(r.esperaChurras), unidade: 'min',
        status: r.esperaChurras > meta ? status('critico', 'acima da meta') : r.esperaChurras > 0.8 * meta ? status('atencao', 'perto da meta') : status('bom', 'dentro da meta'),
        detalhe: `meta ${fmtNum(meta, 1)} min` + (r.picoChurras > 0.5 ? ` · pico de ${fmtMin(r.picoChurras)} às ${fmtHora(r.tPicoChurras)}` : ''),
      }),
      kpi({
        rotulo: 'Fila da entrada', valor: fmtNum(pessoas), unidade: pessoas === 1 ? 'pessoa' : 'pessoas',
        status: r.filaEntrada >= C.filaNaEscada_pessoas ? status('atencao', 'chegou à escada') : status('bom', 'antes da escada'),
        detalhe: `espera de ~${fmtMin(r.esperaEntrada)} · ${fmtNum(r.desistencias)} desistiram hoje`,
      }),
      kpi({
        rotulo: 'Garçom até o 1º pedido', valor: num(r.atendimentoMediana), unidade: 'min',
        status: pior && pior.mediana > metaPed ? status('atencao', `praça ${pior.praca} lenta`) : status('bom', 'dentro da meta'),
        detalhe: `mediana do dia · meta ${metaPed} min`,
      }),
      kpi({
        rotulo: 'Clientes até agora', valor: fmtNum(r.clientes),
        detalhe: `ticket médio ${isFinite(r.ticketMedio) ? fmtReais(r.ticketMedio) : '–'} · ${fmtReais(r.receita)} na balança`,
      }),
    ].join('');

    const cubas = r.cubas.map((c) => ({ c, s: situacaoCuba(c) })).sort((a, b) => (a.s.ordem - b.s.ordem) || (a.c.pct - b.c.pct));
    $('#cubas-agora').innerHTML = cubas.map(({ c, s }) =>
      `<div class="cuba ${s.nivel}" title="${esc(c.item.nome)}: ${fmtKg(c.gramas)} servidos, ${c.reposicoes} reposição(ões) hoje">` +
      `<div class="cuba-nome">${esc(c.item.nome)}</div>` +
      `<div class="medidor ${s.nivel}"><i style="width:${Math.min(100, Math.max(0, c.pct * 100)).toFixed(0)}%"></i></div>` +
      `<div class="cuba-info"><b>${c.presente ? fmtKg(c.comida) : '—'}</b>${s.chip}</div></div>`).join('');

    G.linha($('#g-churras'), {
      titulo: 'Espera estimada na fila da churrasqueira', t0: C.abertura, t1: C.fechamento, agora: tDados, altura: 230, yMaxMin: 5,
      series: [{ nome: 'Espera estimada', cor: 's1', dados: ind.serie.esperaChurras, inicio: sim.T0, passo: 60 }],
      ref: { valor: meta, rotulo: 'meta 2,5 min' },
      faixas: ind.episodiosChurras.filter((e) => e.inicio <= tDados).map((e) => ({ de: e.inicio - 120, ate: Math.min(e.fim, tDados) })),
      fmtValor: (v) => fmtMin(v), rotuloFinal: true,
    });
    G.barrasH($('#g-pracas'), {
      titulo: 'Minutos entre a balança e o primeiro pedido, por praça',
      itens: r.porPraca.map((p) => ({ rotulo: p.praca, valor: p.mediana, sub: `${p.n} comandas · ${p.acima} passaram de ${metaPed} min`, marca: p.n >= 6 && p.mediana > metaPed ? '▲' : '' })),
      ref: { valor: metaPed, rotulo: `meta ${metaPed} min` }, fmt: (v) => fmtMin(v), larguraRotulo: 36, linha: 25,
    });
  }

  /* ===== Resumo do dia ===== */
  function renderResumo(r, i) {
    const tDados = ind.fimMin(i);
    $('#resumo-titulo').textContent = est.t >= C.fechamento ? 'Resumo do dia inteiro' : `Resumo do dia até ${fmtHora(tDados)}`;
    const ach = ind.achados(i);
    $('#achados').innerHTML = ach.length ? ach.map((a) => cartao(a, 'achado')).join('') : '<div class="vazio">Nada fora do normal até agora.</div>';

    const mx = r.mix;
    const carne = mx.linhas.find((l) => l.id === 'carne');
    $('#kpis-mix').innerHTML = [
      kpi({ rotulo: 'Custo da comida (CMV)', valor: isFinite(mx.cmv) ? fmtNum(mx.cmv * 100, 1) : '–', unidade: '%', detalhe: 'custo da comida ÷ faturamento da balança' }),
      kpi({ rotulo: 'Custo por cliente', valor: isFinite(mx.custoPorCliente) ? fmtReais(mx.custoPorCliente) : '–', detalhe: `ticket médio ${isFinite(r.ticketMedio) ? fmtReais(r.ticketMedio) : '–'}` }),
      kpi({ rotulo: 'Carne por cliente', valor: isFinite(mx.carnePorCliente) ? fmtNum(mx.carnePorCliente) : '–', unidade: 'g', detalhe: carne && mx.n ? `${fmtNum(carne.pctPeso * 100)}% do peso e ${fmtNum(carne.pctCusto * 100)}% do custo` : '' }),
      kpi({ rotulo: 'Peso médio do prato', valor: isFinite(r.pesoMedio) ? fmtNum(r.pesoMedio) : '–', unidade: 'g', detalhe: `${fmtNum(r.clientes)} pratos pesados` }),
    ].join('');
    G.barrasPares($('#g-mix'), {
      titulo: 'Participação de cada grupo no peso e no custo',
      categorias: mx.linhas.map((l) => l.nome),
      series: [{ nome: '% do peso no prato', cor: 's1', valores: mx.linhas.map((l) => l.pctPeso) }, { nome: '% do custo da comida', cor: 's2', valores: mx.linhas.map((l) => l.pctCusto) }],
      max: 1, larguraRotulo: 168,
      dica: (k) => `<div>${fmtKg(mx.linhas[k].g)} · ${fmtReais(mx.linhas[k].custo)}</div>`,
    });

    const pior = piorPraca(r);
    $('#tabela-pracas').innerHTML = `<table class="t"><thead><tr><th>Praça</th><th>Salão</th><th class="n">Comandas</th><th class="n">Mediana</th><th class="n">Acima de ${metaPed} min</th></tr></thead><tbody>` +
      r.porPraca.map((p) => {
        const pr = sim.pracas.find((x) => x.id === p.praca);
        const dest = pior && p.praca === pior.praca && p.mediana > metaPed;
        return `<tr class="${dest ? 'destaque' : ''}"><td><b>${p.praca}</b>${dest ? ' <span class="tag atencao">! lenta</span>' : ''}</td><td>${pr.salao}</td><td class="n">${p.n}</td><td class="n">${fmtMin(p.mediana)}</td><td class="n">${p.n ? fmtNum((p.acima / p.n) * 100) + '%' : '–'}</td></tr>`;
      }).join('') + '</tbody></table>';

    const linhas = r.cubas.slice().sort((a, b) => a.item.cuba - b.item.cuba);
    $('#tabela-cubas').innerHTML = `<table class="t"><thead><tr><th>Cuba</th><th class="n">Servido</th><th class="n">Por cliente</th><th class="n">Do normal</th><th class="n">Reposições</th><th class="n">Ficou vazia</th><th>Situação</th></tr></thead><tbody>` +
      linhas.map((c) => {
        const rel = c.normalPorCliente ? c.porCliente / c.normalPorCliente : NaN;
        const sit = c.encalhado ? '<span class="tag info">quase não sai</span>' : c.minutosVazia >= 2 ? '<span class="tag atencao">! ficou vazia</span>' : '';
        return `<tr class="${c.encalhado ? 'destaque' : ''}"><td><b>${esc(c.item.nome)}</b></td><td class="n">${fmtKg(c.gramas)}</td><td class="n">${fmtNum(c.porCliente, 1)} g</td>` +
          `<td class="n">${isFinite(rel) && r.clientes > 50 ? fmtNum(rel * 100) + '%' : '–'}</td><td class="n">${c.reposicoes}</td><td class="n">${c.minutosVazia ? c.minutosVazia + ' min' : '—'}</td><td>${sit}</td></tr>`;
      }).join('') + '</tbody></table>';
    montarCustos();

    const al = r.alertas.slice().reverse();
    $('#n-alertas').textContent = `${al.length} até ${fmtHora(tDados)}`;
    $('#alertas').innerHTML = al.length
      ? al.map((a) => `<div class="alerta ${a.nivel}" data-t="${a.t}" title="Ir até ${fmtHora(a.t)}"><span class="hora">${fmtHora(a.t)}</span><span class="ic">${ICONE[a.nivel]}</span><span>${esc(a.texto)}</span></div>`).join('')
      : '<div class="vazio">Nenhum alerta até agora.</div>';
    $$('#alertas .alerta').forEach((el) => el.addEventListener('click', () => { pausar(); est.t = Math.min(C.fechamento, +el.dataset.t + 60); render(true); }));
  }
  function montarCustos() {
    if (custosMontados) return;
    custosMontados = true;
    $('#custos').innerHTML = '<p class="nota">Os valores são exemplos. Com a planilha do restaurante, o custo da comida daqui vira o CMV real.</p>' +
      '<table class="t"><thead><tr><th>Item</th><th class="n">R$ por kg</th></tr></thead><tbody>' +
      `<tr><td><b>Carne da churrasqueira</b> (média dos cortes)</td><td class="n"><input type="number" min="0" step="1" id="custo-carne" value="${C.custoCarneKg}" aria-label="Custo por kg da carne"></td></tr>` +
      sim.itens.map((it) => `<tr><td>${esc(it.nome)}</td><td class="n"><input type="number" min="0" step="0.5" id="custo-${it.id}" data-item="${it.id}" value="${it.custo}" aria-label="Custo por kg de ${esc(it.nome)}"></td></tr>`).join('') +
      '</tbody></table>';
    $('#custo-carne').addEventListener('change', (ev) => { C.custoCarneKg = Math.max(0, +ev.target.value || 0); render(true); });
    $$('#custos input[data-item]').forEach((inp) => inp.addEventListener('change', () => {
      const it = sim.itens.find((x) => x.id === inp.dataset.item);
      if (it) { it.custo = Math.max(0, +inp.value || 0); render(true); }
    }));
  }

  /* ===== Como testamos ===== */
  function renderTestes(r) {
    if (!validDesenhada) { renderValidacao(); validDesenhada = true; }
    desenharSinal(r);
    if (!dadosDesenhados && $('#det-dados').open) { renderDados(); dadosDesenhados = true; }
  }
  function renderValidacao() {
    if (!valid) valid = BV.Validacao.comparar(sim, ind);
    const crit = BV.Validacao.avaliar(valid);
    const ok = crit.filter((c) => c.passou).length;
    $('#val-resumo').textContent = `${ok} de ${crit.length} aprovados · dia inteiro`;
    $('#val-criterios').innerHTML = crit.map((c) => `<div class="criterio"><span class="${c.passou ? 'ok-sim' : 'ok-nao'}">${c.passou ? '✓' : '✕'}</span><span>${esc(c.nome)}</span><span class="det">${esc(c.detalhe)}</span></div>`).join('');
    const p = valid.problemas;
    const linha = (titulo, escondido, achado, certo) => `<div class="problema"><b>${titulo}</b><span class="${certo ? 'ok-sim' : 'ok-nao'}">${certo ? '✓ certo' : '✕ errado'}</span><span class="q">Escondido no simulador: ${esc(escondido)} · Apontado pelo painel: ${esc(achado)}</span></div>`;
    $('#val-problemas').innerHTML =
      linha('1. Churrasqueiro fora do balcão no pico', p.churrasqueira.escondido ? `sim, das ${fmtHora(sim.cenario.churrasqueiroFora.inicio)} às ${fmtHora(sim.cenario.churrasqueiroFora.fim)}` : 'não', p.churrasqueira.achado ? 'queda no ritmo com fila formada' : 'nenhuma queda', p.churrasqueira.escondido ? p.churrasqueira.achado || !valid.churras.realPassouDaMeta : !p.churrasqueira.achado) +
      linha('2. Praça com garçom lento', p.praca.escondido || 'nenhuma', p.praca.achado || 'nenhuma', (p.praca.escondido || null) === (p.praca.achado || null)) +
      linha('3. Prato que quase ninguém pega', p.encalhado.escondido ? sim.itens.find((x) => x.id === p.encalhado.escondido).nome : 'nenhum', p.encalhado.achado ? p.encalhado.achado.split(',').map((id) => sim.itens.find((x) => x.id === id).nome).join(', ') : 'nenhum', (p.encalhado.escondido || null) === (p.encalhado.achado || null));
    G.linha($('#g-val-churras'), {
      titulo: 'Espera na churrasqueira: estimada pelo painel e real do gabarito', t0: C.abertura, t1: C.fechamento, agora: C.fechamento, altura: 200, yMaxMin: 4,
      series: [
        { nome: 'Estimada pelo painel (só sensores)', cor: 's1', dados: ind.serie.esperaChurras, inicio: sim.T0, passo: 60 },
        { nome: 'Real (gabarito)', cor: 's2', dados: valid.churras.serieReal, inicio: sim.T0, passo: 60 },
      ],
      ref: { valor: meta, rotulo: 'meta 2,5 min' }, fmtValor: (v) => fmtMin(v), pontoFinal: false,
    });
    $('#val-cubas').innerHTML = `<table class="t"><thead><tr><th>Cuba</th><th class="n">Porções reais</th><th class="n">Detectadas</th><th class="n">Gramas reais</th><th class="n">Detectados</th><th class="n">Erro</th><th class="n">Reposições reais</th><th class="n">Detectadas</th><th class="n">Sobra real</th><th class="n">Detectada</th></tr></thead><tbody>` +
      valid.cubas.map((c) => `<tr><td>${esc(c.item.nome)}</td><td class="n">${c.porcoesReais}</td><td class="n">${c.porcoesDetectadas}</td><td class="n">${fmtKg(c.gramasReais)}</td><td class="n">${fmtKg(c.gramasDetectadas)}</td>` +
        `<td class="n">${(c.erroGramas >= 0 ? '+' : '') + fmtNum(c.erroGramas * 100, 1)}%</td><td class="n">${c.reposicoesReais}</td><td class="n">${c.reposicoesDetectadas}</td><td class="n">${fmtKg(c.sobraReal)}</td><td class="n">${fmtKg(c.sobraDetectada)}</td></tr>`).join('') +
      `<tr><td><b>Total</b></td><td class="n"><b>${valid.detector.porcoesReais}</b></td><td class="n"><b>${valid.detector.porcoesDetectadas}</b></td><td class="n"><b>${fmtKg(valid.detector.gramasReais)}</b></td><td class="n"><b>${fmtKg(valid.detector.gramasDetectadas)}</b></td><td class="n"><b>${(valid.detector.erroGramas >= 0 ? '+' : '') + fmtNum(valid.detector.erroGramas * 100, 1)}%</b></td><td class="n"><b>${valid.detector.reposicoesReais}</b></td><td class="n"><b>${valid.detector.reposicoesDetectadas}</b></td><td></td><td></td></tr></tbody></table>`;
  }
  function montarSelectCubas() {
    $('#sel-cuba').innerHTML = sim.itens.map((it) => `<option value="${it.id}">${it.cuba}. ${esc(it.nome)}</option>`).join('');
    if (!sim.itens.some((it) => it.id === est.cuba)) est.cuba = 'arroz';
    $('#sel-cuba').value = est.cuba;
  }
  function desenharSinal(r) {
    const k = sim.itens.findIndex((it) => it.id === est.cuba);
    if (k < 0) return;
    const cs = sim.cubas[k], ic = ind.cubas[k];
    $('#cuba-titulo').textContent = `${cs.item.nome}: o que a balança da cuba leu`;
    G.sinal($('#g-sinal'), {
      titulo: 'Leitura da balança da cuba ' + cs.item.nome, amostras: cs.sinal, fs: sim.FS, t0: sim.T0,
      t0v: hm('11:10'), t1: hm('15:45'), agora: est.t, eventos: ic.eventos, altura: 240,
    });
    if (r) {
      const c = r.cubas[k];
      const sobra = est.t >= C.fechamento ? ic.sobraFinal : null;
      $('#cuba-stats').innerHTML = [
        ['Porções detectadas', fmtNum(c.porcoes)], ['Servido', fmtKg(c.gramas)], ['Reposições', fmtNum(c.reposicoes)],
        ['Giro da comida posta', isFinite(c.giro) ? fmtNum(c.giro * 100) + '%' : '–'], ['Tempo vazia', c.minutosVazia + ' min'],
        ['Sobra no fechamento', sobra != null ? fmtKg(sobra) : 'depois das 15h30'],
      ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    }
  }

  /* ===== Tabelas para o banco ===== */
  function tabelasDoDia() {
    const S = sim.sensores, data = DATAS[est.dia];
    const dt = (t) => `${data} ${fmtHora(t, true)}`;
    const entrada = new Map(S.comandas.map((x) => [x.comanda, x.t]));
    const primeiro = new Map();
    for (const p of S.pedidos) if (!primeiro.has(p.comanda)) primeiro.set(p.comanda, p);
    const pag = new Map(S.pagamentos.map((x) => [x.comanda, x.t]));
    const eventos = [];
    ind.cubas.forEach((c) => { for (const e of c.eventos) eventos.push([c.item.cuba, c.item.nome, dt(e.t), e.tipo, e.g, e.comida]); });
    eventos.sort((a, b) => (a[2] < b[2] ? -1 : 1));
    const fila = [];
    for (let i = 0; i < ind.M; i++) {
      const t = ind.fimMin(i);
      if (t < C.abertura || t > C.fechamento) continue;
      fila.push(['entrada', dt(t), fmtNum(ind.serie.ocupEntrada[i], 1).replace(',', '.'), ind.serie.vazaoEntrada[i].toFixed(2), ind.serie.esperaEntrada[i].toFixed(2)]);
      fila.push(['churrasqueira', dt(t), fmtNum(ind.serie.ocupChurras[i], 1).replace(',', '.'), ind.serie.vazaoChurras[i].toFixed(2), ind.serie.esperaChurras[i].toFixed(2)]);
    }
    return [
      { nome: 'cardapio_dia', desc: 'Cadastro do gerente: o que está em cada cuba hoje e quanto custa', colunas: ['data', 'cuba', 'item', 'categoria', 'custo_kg'],
        linhas: sim.itens.map((it) => [data, it.cuba, it.nome, it.cat, it.custo]) },
      { nome: 'eventos_cuba', desc: 'Um registro por porção, reposição ou troca, gerado pelo ESP32 de cada cuba', colunas: ['cuba', 'item', 'hora', 'tipo', 'gramas', 'comida_g'], linhas: eventos },
      { nome: 'fila', desc: 'Um registro por minuto e por fila, gerado pelas câmeras', colunas: ['zona', 'hora', 'pessoas', 'atendidos_por_min', 'espera_est_min'], linhas: fila },
      { nome: 'jornada_comanda', desc: 'Uma linha por comanda: leitor da recepção + dados do Softcom', colunas: ['comanda', 'entrada', 'balanca', 'peso_g', 'valor', 'praca', 'primeiro_pedido', 'pagamento'],
        linhas: S.balanca.map((b) => {
          const p = primeiro.get(b.comanda);
          return [b.comanda, entrada.has(b.comanda) ? dt(entrada.get(b.comanda)) : '', dt(b.t), b.peso_g, b.valor.toFixed(2), p ? p.praca : '', p ? dt(p.t) : '', pag.has(b.comanda) ? dt(pag.get(b.comanda)) : ''];
        }) },
    ];
  }
  function csv(tab) {
    const q = (v) => { const s = String(v); return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [tab.colunas.join(','), ...tab.linhas.map((l) => l.map(q).join(','))].join('\n');
  }
  function renderDados() {
    const tabs = tabelasDoDia();
    $('#dados-tabelas').innerHTML = tabs.map((tab, k) => `<div class="cartao"><div class="cartao-topo"><h2><code>${tab.nome}</code> · ${fmtNum(tab.linhas.length)} linhas</h2>` +
      `<button class="botao" data-k="${k}">Baixar CSV</button></div><p class="nota" style="margin:0 0 8px">${esc(tab.desc)}</p><div class="tabela-rolagem"><table class="t"><thead><tr>${tab.colunas.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>` +
      tab.linhas.slice(0, 5).map((l) => `<tr>${l.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div></div>').join('');
    $$('#dados-tabelas button[data-k]').forEach((b) => b.addEventListener('click', () => {
      const tab = tabs[+b.dataset.k];
      const blob = new Blob(['﻿' + csv(tab)], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${tab.nome}_${DATAS[est.dia]}_semente${est.semente}.csv`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }));
  }

  /* ---------- abas ---------- */
  function trocarAba(aba) {
    if (!ABAS.includes(aba)) aba = 'agora';
    est.aba = aba;
    $$('.abas button').forEach((b) => { b.classList.toggle('ativa', b.dataset.aba === aba); b.setAttribute('aria-selected', b.dataset.aba === aba); });
    $$('.aba').forEach((s) => s.classList.toggle('ativa', s.id === 'aba-' + aba));
    if (aba === 'testes') $('#sel-cuba').value = est.cuba;
    if (aba === 'aovivo' && BV.AoVivo) BV.AoVivo.mostrar();
    gravarURL();
    render(true);
  }

  /* ---------- eventos ---------- */
  function ligar() {
    $('#btn-play').addEventListener('click', () => (est.tocando ? pausar() : tocar()));
    $('#btn-inicio').addEventListener('click', () => { est.t = C.abertura; render(true); });
    $('#btn-fim').addEventListener('click', () => { pausar(); est.t = C.fechamento; pausar(); render(true); });
    $('#sel-vel').addEventListener('change', (e) => { est.vel = +e.target.value; });
    $('#tempo').addEventListener('input', (e) => { est.t = +e.target.value; render(false); });
    $('#sel-cenario').addEventListener('change', (e) => { est.cenario = e.target.value; gerarDia(); });
    $('#sel-dia').addEventListener('change', (e) => { est.dia = e.target.value; gerarDia(); });
    $('#inp-semente').addEventListener('change', (e) => { est.semente = Math.max(1, parseInt(e.target.value, 10) || 1); gerarDia(); });
    $('#btn-sortear').addEventListener('click', () => { est.semente = 1 + Math.floor(Math.random() * 99998); gerarDia(); });
    $('#sel-cuba').addEventListener('change', (e) => { est.cuba = e.target.value; render(true); });
    $('#det-dados').addEventListener('toggle', () => { if ($('#det-dados').open && !dadosDesenhados) { renderDados(); dadosDesenhados = true; } });
    $$('.abas button').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.aba)));
    $('#btn-tema').addEventListener('click', () => {
      const atual = document.documentElement.dataset.theme;
      const escuroAgora = atual ? atual === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
      const novo = escuroAgora ? 'light' : 'dark';
      document.documentElement.dataset.theme = novo;
      try { localStorage.setItem('painel-tema', novo); } catch (e) { /* sem armazenamento */ }
      render(true);
    });
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY/.test(document.activeElement.tagName) && !document.activeElement.closest('#marcas')) { e.preventDefault(); est.tocando ? pausar() : tocar(); }
    });
    let espera = null;
    window.addEventListener('resize', () => { clearTimeout(espera); espera = setTimeout(() => render(true), 150); });
  }

  /* ---------- início ---------- */
  const tocarAoAbrir = lerURL();
  montarTrilho();
  ligar();
  $('#sel-vel').value = String(est.vel);
  if (!$('#sel-vel').value) $('#sel-vel').value = '120';
  if (BV.AoVivo) BV.AoVivo.montar($('#aba-aovivo'));
  gerarDia();
  trocarAba(est.aba);
  if (tocarAoAbrir) { est.t = C.abertura; tocar(); }
})();

/*
 * Simulador de um almoço do Bovinu's Augusta, segundo a segundo, das 11h00 às 15h45.
 *
 * Gera duas coisas separadas:
 *   1. o GABARITO: o que aconteceu de verdade (quem esperou quanto, quanto cada um pegou de cada cuba...);
 *   2. os SENSORES: só o que os equipamentos enxergariam (peso bruto das cubas com ruído, contagem das
 *      câmeras com erros, registros do Softcom).
 * O painel calcula tudo SÓ a partir dos sensores. O gabarito serve para conferir se o painel acertou.
 *
 * Caminho do cliente (live, 9:01): chega → pega a comanda com a recepcionista → fila da entrada →
 * saladas → pratos quentes → churrasqueira → balança → escolhe a mesa → garçom anota a bebida.
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});
  const FS = 2; // leituras por segundo da célula de carga no simulador (no ESP32 seriam 10)

  function intensidade(t) {
    const K = BV.Cardapio.CURVA_CHEGADAS;
    if (t <= K[0][0] || t >= K[K.length - 1][0]) return 0;
    for (let i = 1; i < K.length; i++) {
      if (t <= K[i][0]) {
        const [a, va] = K[i - 1], [b, vb] = K[i];
        return va + ((vb - va) * (t - a)) / (b - a);
      }
    }
    return 0;
  }

  function simularDia(opcoes) {
    const op = Object.assign({ semente: 507, dia: 'quinta', cenario: 'problemas' }, opcoes || {});
    const { CONFIG: C, CENARIOS, PRACAS, hm } = BV.Cardapio;
    const cen = CENARIOS[op.cenario] || CENARIOS.problemas;
    const R = BV.Aleatorio.criar(op.semente);
    const itens = BV.Cardapio.cardapioDoDia(op.dia, cen);
    const T0 = C.inicioSim, T1 = C.fimSim, NT = T1 - T0;

    /* ---------- agenda de acontecimentos (um balde por segundo) ---------- */
    const agenda = new Array(NT + 2);
    function agendar(t, acao) {
      let i = Math.ceil(t - T0);
      if (i < 0) i = 0;
      if (i > NT) return;
      acao.t = t;
      (agenda[i] || (agenda[i] = [])).push(acao);
    }

    /* ---------- estado ---------- */
    const pessoas = [], grupos = [];
    const filaEntrada = [], filaChurras = [], filaBalanca = [];
    let proxEntrada = 0;
    const churrasqueiros = [0, 0, 0]; // livre a partir de (s)
    const balancas = [0, 0];
    const pracas = PRACAS.map((p) => Object.assign({ ocupados: 0 }, p));
    const cubas = itens.map((it) => ({
      it, presente: false, comida: 0, ocupadaAte: 0, pedido: false, fechada: false,
      tara: it.tara, pegador: it.pegador, acoes: [], servidoJanela: [],
    }));
    const numeros = R.embaralhar(Array.from({ length: 8999 }, (_, i) => i + 1000));
    let proxNumero = 0;

    const S = { // o que os sensores e o Softcom registram
      porta: [], comandas: [], ocupEntrada: [], saidaEntrada: [], ocupChurras: [], saidaChurras: [],
      balanca: [], pedidos: [], pagamentos: [],
    };
    const G = { // gabarito
      desistencias: [], porcoes: [], reposicoes: [], devolvido: [], sobras: [], vazias: [], faltou: [],
      colocado: [], filaEntrada: [], filaChurras: [],
    };

    /* ---------- chegadas: Poisson não homogêneo, em grupos ---------- */
    const TAM = [1, 2, 3, 4, 5, 6, 8, 10, 12];
    const PTAM = [0.34, 0.3, 0.14, 0.1, 0.05, 0.03, 0.02, 0.015, 0.005];
    const mediaTam = TAM.reduce((s, t, i) => s + t * PTAM[i], 0) / PTAM.reduce((a, b) => a + b, 0);
    const lamMax = Math.max(...BV.Cardapio.CURVA_CHEGADAS.map((k) => k[1])) / mediaTam / 60;
    for (let t = C.abertura; ; ) {
      t += R.exponencial(1 / lamMax);
      if (t >= C.ultimaChegada) break;
      if (R.u() < intensidade(t) / mediaTam / 60 / lamMax) agendar(t, { tipo: 'grupo', tam: R.escolherComPeso(TAM, PTAM) });
    }

    /* montagem do buffet, esbarrões nas cubas e fechamento */
    for (const c of cubas) {
      agendar(hm('11:12') + R.entre(0, 600), { tipo: 'colocar', c, comida: c.it.cap * R.entre(0.9, 1.0), inicial: true });
      for (let t = C.abertura + R.exponencial(720); t < C.fechamento; t += R.exponencial(720)) {
        c.acoes.push({ tipo: 'esbarrao', t, g: R.entre(80, 400), d: R.entre(0.5, 1.2) });
      }
      agendar(C.fechamento + R.entre(30, 600), { tipo: 'fechar', c });
    }

    /* ---------- o que acontece em cada tipo de acontecimento ---------- */
    function iniciarBuffet(p, t) {
      const ds = R.entre(45, 120), dh = R.entre(45, 130);
      for (const c of cubas) {
        const it = c.it;
        if (!R.chance(it.probReal)) continue;
        const ini = it.cat === 'salada' ? t + 3 : t + ds;
        const fim = it.cat === 'salada' ? t + ds - 3 : t + ds + dh - 5;
        const g = Math.min(it.g * 4, R.lognormal(it.g, 0.35) * p.apetite);
        agendar(R.entre(ini, fim), { tipo: 'servir', p, c, g });
      }
      if (R.chance(0.3)) p.molho_g = R.lognormal(15, 0.4); // molhos e temperos: não têm sensor
      agendar(t + ds + dh + R.entre(5, 15), { tipo: 'chegaChurras', p });
    }

    function executar(a, T) {
      switch (a.tipo) {
        case 'grupo': {
          const g = { id: grupos.length, tam: a.tam, praca: null, visita: null, membros: [] };
          grupos.push(g);
          const L = filaEntrada.length;
          const desiste = R.chance(Math.min(0.5, Math.max(0, (L - 7) * 0.06))); // fila perto da escada: parte desiste
          for (let k = 0; k < a.tam; k++) {
            const tp = a.t + R.entre(0, 12);
            // câmera da porta: vê 99,5% das passagens e conta 0,3% em dobro
            if (R.chance(0.995)) S.porta.push(tp);
            if (R.chance(0.003)) S.porta.push(tp + 0.7);
            if (desiste) { G.desistencias.push(tp); continue; }
            const p = {
              id: pessoas.length, grupo: g, comanda: numeros[proxNumero++], tChegada: tp,
              tComanda: tp + R.entre(2, 8), apetite: R.lognormal(1, 0.18),
              buffet_g: 0, carne_g: 0, molho_g: 0, porcoes: 0, fechado: false,
            };
            pessoas.push(p);
            g.membros.push(p);
            S.comandas.push({ comanda: p.comanda, t: p.tComanda });
            agendar(tp, { tipo: 'entraFila', p });
          }
          break;
        }
        case 'entraFila':
          a.p.tEntraFila = a.t;
          filaEntrada.push(a.p);
          break;
        case 'servir': {
          const c = a.c, p = a.p;
          if (p.fechado) break; // já pesou o prato
          if (c.ocupadaAte > a.t + 0.01) { agendar(c.ocupadaAte + R.entre(0.5, 2), a); break; } // espera a vez
          if (!c.presente) { G.faltou.push({ t: a.t, cuba: c.it.cuba }); break; }
          if (c.comida < 25) { G.vazias.push({ t: a.t, cuba: c.it.cuba }); break; }
          const g = Math.min(a.g, c.comida);
          const sc = R.entre(0.8, 2.2); // tempo pegando a comida
          const d = 1.2 + sc + R.lognormal(1.6, 0.6); // + tempo com o pegador fora da cuba
          c.comida -= g;
          c.ocupadaAte = a.t + d;
          p.buffet_g += g;
          p.porcoes++;
          c.acoes.push({ tipo: 'servir', t: a.t, g, sc, d });
          c.servidoJanela.push({ t: a.t, g });
          G.porcoes.push({ t: a.t, cuba: c.it.cuba, g, comanda: p.comanda });
          break;
        }
        case 'chegaChurras': {
          const p = a.p, L = filaChurras.length;
          const vai = R.chance(0.93 - Math.min(0.4, Math.max(0, (L - 10) * 0.03)));
          p.foiChurras = vai;
          if (vai) { p.tEntraChurras = a.t; filaChurras.push(p); }
          else agendar(a.t + R.entre(10, 20), { tipo: 'chegaBalanca', p });
          break;
        }
        case 'chegaBalanca':
          a.p.tEntraBalanca = a.t;
          filaBalanca.push(a.p);
          break;
        case 'sentar': {
          const p = a.p, g = p.grupo;
          if (!g.praca) {
            let cand = pracas.filter((x) => x.lugares - x.ocupados >= g.tam);
            if (g.tam >= 8) {
              const principal = cand.filter((x) => x.salao === 'Principal');
              if (principal.length) cand = principal;
            }
            if (!cand.length) cand = pracas;
            g.praca = R.escolherComPeso(cand, cand.map((x) => Math.max(1, x.lugares - x.ocupados)));
            const lenta = cen.pracaLenta === g.praca.id;
            const ocupacao = g.praca.ocupados / g.praca.lugares;
            g.visita = a.t + R.lognormal((lenta ? 330 : 95) * (1 + 0.8 * ocupacao), 0.5);
          }
          p.praca = g.praca.id;
          p.tSentou = a.t;
          g.praca.ocupados++;
          if (R.chance(0.85)) agendar(Math.max(g.visita, a.t + R.entre(10, 40)) + R.entre(0, 15), { tipo: 'pedido', p });
          let come = R.lognormal(24 * 60, 0.3);
          if (R.chance(0.3)) come += R.entre(180, 420); // café ou sobremesa
          agendar(a.t + come, { tipo: 'pagar', p });
          break;
        }
        case 'pedido':
          a.p.tPedido = a.t;
          S.pedidos.push({ comanda: a.p.comanda, t: a.t, praca: a.p.praca });
          break;
        case 'pagar': {
          const p = a.p;
          p.tPagamento = a.t;
          S.pagamentos.push({ comanda: p.comanda, t: a.t });
          const pr = pracas.find((x) => x.id === p.praca);
          if (pr) pr.ocupados--;
          break;
        }
        case 'repor': {
          const c = a.c;
          c.pedido = false;
          if (!c.presente || c.fechada) break;
          const tarde = a.t >= hm('14:00'); // depois das 14h a cozinha põe menos comida (live, 38:20)
          if (R.chance(0.7)) {
            // troca a cuba inteira
            const tr = Math.max(a.t, c.ocupadaAte + 0.5);
            c.acoes.push({ tipo: 'retirar', t: tr });
            G.devolvido.push({ t: tr, cuba: c.it.cuba, g: c.comida });
            c.presente = false;
            c.comida = 0;
            const volta = tr + R.entre(15, 50);
            c.ocupadaAte = volta + R.entre(5, 9); // quem repõe ajeita a cuba e o pegador antes de o cliente voltar
            const nova = c.it.cap * (tarde ? R.entre(0.5, 0.65) : R.entre(0.88, 1.0));
            agendar(volta, { tipo: 'colocar', c, comida: nova });
            G.reposicoes.push({ t: tr, cuba: c.it.cuba, tipo: 'troca', g: nova });
          } else {
            // completa a mesma cuba
            const add = (c.it.cap - c.comida) * R.entre(0.7, 0.9) * (tarde ? 0.6 : 1);
            const d = R.entre(6, 12);
            const tr = Math.max(a.t, c.ocupadaAte + 0.5);
            c.acoes.push({ tipo: 'completar', t: tr, g: add, d });
            c.comida += add;
            c.ocupadaAte = tr + d + R.entre(3.5, 6);
            G.reposicoes.push({ t: tr, cuba: c.it.cuba, tipo: 'completar', g: add });
            G.colocado.push({ t: tr, cuba: c.it.cuba, g: add });
          }
          break;
        }
        case 'colocar': {
          const c = a.c;
          if (c.fechada) break;
          c.presente = true;
          c.comida = a.comida;
          c.acoes.push({ tipo: 'colocar', t: a.t, comida: a.comida });
          G.colocado.push({ t: a.t, cuba: c.it.cuba, g: a.comida, inicial: !!a.inicial });
          break;
        }
        case 'fechar': {
          const c = a.c;
          c.fechada = true;
          if (!c.presente) break;
          const tr = Math.max(a.t, c.ocupadaAte + 0.5);
          c.acoes.push({ tipo: 'retirar', t: tr });
          G.sobras.push({ t: tr, cuba: c.it.cuba, g: c.comida });
          c.presente = false;
          c.comida = 0;
          break;
        }
      }
    }

    /* ---------- laço principal: um passo por segundo ---------- */
    for (let i = 0; i <= NT; i++) {
      const T = T0 + i;
      const lista = agenda[i];
      if (lista) for (let k = 0; k < lista.length; k++) executar(lista[k], T);

      // entrada: a fila anda no ritmo de quem pega o prato e começa a se servir (~7 por minuto)
      if (filaEntrada.length && T >= proxEntrada) {
        const p = filaEntrada.shift();
        p.tIniciaBuffet = T;
        p.esperaEntrada = T - p.tEntraFila;
        if (R.chance(0.98)) S.saidaEntrada.push(T);
        if (R.chance(0.005)) S.saidaEntrada.push(T + 0.6);
        iniciarBuffet(p, T);
        proxEntrada = T + R.lognormal(7.6, 0.45);
      }

      // churrasqueira: 3 churrasqueiros no balcão (2 durante a ausência do cenário com problemas)
      const fora = cen.churrasqueiroFora && T >= cen.churrasqueiroFora.inicio && T < cen.churrasqueiroFora.fim;
      const ativos = fora ? C.churrasqueirosNoBalcao - 1 : C.churrasqueirosNoBalcao;
      for (let s = 0; s < ativos; s++) {
        if (churrasqueiros[s] <= T && filaChurras.length) {
          const p = filaChurras.shift();
          p.esperaChurras = T - p.tEntraChurras;
          const dur = R.lognormal(C.servicoChurrasqueira_s, 0.35);
          churrasqueiros[s] = T + dur;
          p.carne_g = Math.min(650, R.lognormal(190, 0.4) * p.apetite);
          p.tSaiChurras = T + dur;
          if (R.chance(0.98)) S.saidaChurras.push(T + dur);
          agendar(T + dur + R.entre(10, 20), { tipo: 'chegaBalanca', p });
        }
      }

      // balança: 1 operador, 2 no pico
      const operadores = T >= hm('11:50') && T < hm('13:40') ? 2 : 1;
      for (let s = 0; s < operadores; s++) {
        if (balancas[s] <= T && filaBalanca.length) {
          const p = filaBalanca.shift();
          const dur = R.lognormal(12, 0.3);
          balancas[s] = T + dur;
          p.fechado = true;
          p.tBalanca = T + dur;
          p.peso_g = p.buffet_g + p.carne_g + p.molho_g;
          const lido = Math.max(0, Math.round(p.peso_g + R.normal(0, 1)));
          S.balanca.push({ comanda: p.comanda, t: p.tBalanca, peso_g: lido, valor: Math.round((lido / 1000) * C.precoKg * 100) / 100 });
          agendar(p.tBalanca + R.lognormal(65, 0.35), { tipo: 'sentar', p });
        }
      }

      // equipe da reposição: olha as cubas a cada 10 s
      if (i % 10 === 0) {
        for (const c of cubas) {
          // pede reposição abaixo de 25% da cuba ou quando faltam ~4,5 min de consumo no ritmo atual
          const ritmo = c.servidoJanela.reduce((s, x) => (x.t > T - 300 ? s + x.g : s), 0) / 5; // g/min
          c.servidoJanela = c.servidoJanela.filter((x) => x.t > T - 300);
          if (c.presente && !c.pedido && !c.fechada && c.comida < Math.max(0.25 * c.it.cap, ritmo * 4.5) && T < hm('15:05')) {
            c.pedido = true;
            const pico = T >= C.picoInicio && T <= C.picoFim;
            agendar(T + R.lognormal(150, 0.5) * (pico ? 1.3 : 1), { tipo: 'repor', c });
          }
        }
      }

      // câmeras: contam as pessoas dentro das áreas de fila a cada 30 s (com erro)
      if (i % 30 === 0) {
        S.ocupEntrada.push({ t: T, n: R.binomial(filaEntrada.length, 0.96) + R.poisson(0.15) });
        S.ocupChurras.push({ t: T, n: R.binomial(filaChurras.length, 0.95) + R.poisson(0.2) });
        G.filaEntrada.push({ t: T, n: filaEntrada.length });
        G.filaChurras.push({ t: T, n: filaChurras.length });
      }
    }

    const porTempo = (a, b) => a - b, porT = (a, b) => a.t - b.t;
    S.porta.sort(porTempo); S.saidaEntrada.sort(porTempo); S.saidaChurras.sort(porTempo);
    S.comandas.sort(porT); S.balanca.sort(porT); S.pedidos.sort(porT); S.pagamentos.sort(porT);

    /* ---------- sinal bruto de cada célula de carga + detecção (o mesmo algoritmo do ESP32) ---------- */
    const cubasSaida = cubas.map((c) => {
      const sinal = sintetizarSinal(R, c, T0, T1);
      const taraCalibrada = c.tara + c.pegador + R.normal(0, 8); // calibração com a cuba vazia + pegador
      const pegadorCalibrado = c.pegador + R.normal(0, 4); // pesar o pegador uma vez
      const deteccao = BV.Detector.processarSinal(sinal, FS, T0, taraCalibrada, null, pegadorCalibrado);
      return { item: c.it, tara: c.tara, pegador: c.pegador, taraCalibrada, sinal, deteccao, acoes: c.acoes };
    });

    return { op, cenario: cen, itens, pracas: PRACAS, T0, T1, FS, sensores: S, gabarito: G, pessoas, grupos, cubas: cubasSaida };
  }

  /* Gera o que a célula de carga leria: degraus de peso + o movimento do pegador + esbarrões + deriva + ruído */
  function sintetizarSinal(R, c, T0, T1) {
    const n = Math.floor((T1 - T0) * FS);
    const y = new Float32Array(n);
    const acoes = c.acoes.slice().sort((a, b) => a.t - b.t);
    const principais = acoes.filter((a) => a.tipo !== 'esbarrao');
    const esbarroes = acoes.filter((a) => a.tipo === 'esbarrao');
    let presente = false, comida = 0, k = 0, e = 0, atual = null, base0 = 0;
    const fase = R.entre(0, 2 * Math.PI);
    const repouso = () => (presente ? c.tara + c.pegador + comida : 0);
    const duracao = (a) => (a.tipo === 'servir' || a.tipo === 'completar' ? a.d : a.tipo === 'retirar' ? 1.0 : 1.5);
    function aplicar(a) {
      if (a.tipo === 'servir') comida -= a.g;
      else if (a.tipo === 'completar') comida += a.g;
      else if (a.tipo === 'retirar') { presente = false; comida = 0; }
      else if (a.tipo === 'colocar') { presente = true; comida = a.comida; }
    }
    function transiente(a, tau, b) {
      const P = c.pegador;
      switch (a.tipo) {
        case 'servir':
          if (tau < 0.6) return b - P * (tau / 0.6) + R.normal(0, 12); // levanta o pegador
          if (tau < 0.6 + a.sc) return b - P - a.g * ((tau - 0.6) / a.sc) + Math.abs(R.normal(0, 70)); // pega a comida
          if (tau < a.d - 0.6) return b - P - a.g + R.normal(0, 1); // pegador fora, servindo o prato
          return b - a.g - P * (1 - (tau - (a.d - 0.6)) / 0.6) + R.normal(0, 15); // devolve o pegador
        case 'retirar':
          return b * Math.max(0, 1 - tau / 1.0) + R.normal(0, 60);
        case 'colocar':
          return (c.tara + c.pegador + a.comida) * Math.min(1, tau / 1.5) + Math.abs(R.normal(0, 120));
        case 'completar':
          return b + a.g * (tau / a.d) + R.normal(0, 35);
      }
      return b;
    }
    for (let i = 0; i < n; i++) {
      const t = T0 + i / FS;
      if (atual && t >= atual.t + duracao(atual)) { aplicar(atual); atual = null; }
      while (!atual && k < principais.length && principais[k].t <= t) {
        atual = principais[k++];
        base0 = repouso();
      }
      let v = atual ? transiente(atual, t - atual.t, base0) : repouso();
      while (e < esbarroes.length && esbarroes[e].t + esbarroes[e].d < t) e++;
      if (e < esbarroes.length && esbarroes[e].t <= t) v += esbarroes[e].g * Math.sin((Math.PI * (t - esbarroes[e].t)) / esbarroes[e].d);
      v += 6 * Math.sin((2 * Math.PI * (t - T0)) / 10800 + fase) + R.normal(0, 2); // deriva térmica residual + ruído
      y[i] = v;
    }
    return y;
  }

  BV.Simulador = { simularDia, FS };
})();

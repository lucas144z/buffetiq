/*
 * Indicadores do painel. Usa SOMENTE o que os sensores e o Softcom registram
 * (nunca o gabarito do simulador). No restaurante, as mesmas contas rodariam como
 * consultas SQL no banco (ver banco/consultas.sql).
 *
 *   Filas ............ lei de Little: espera ≈ pessoas na fila ÷ pessoas atendidas por minuto
 *   Desistências ..... pessoas que entraram − comandas entregues, nos minutos com fila
 *   Jornada .......... hora da balança − hora em que a recepcionista leu a comanda
 *   Atendimento ...... hora do 1º pedido no Softcom − hora da balança, por praça
 *   Cubas ............ eventos do detector (porções, reposições, sobras)
 *   Mix e CMV ........ carne ≈ peso dos pratos − o que saiu das cubas (balanço de massa)
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});

  function mediana(v) {
    if (!v.length) return NaN;
    const b = Float64Array.from(v).sort();
    const k = b.length >> 1;
    return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2;
  }
  function percentil(v, p) {
    if (!v.length) return NaN;
    const b = Float64Array.from(v).sort();
    return b[Math.min(b.length - 1, Math.floor(p * b.length))];
  }

  function calcular(sim) {
    const { CONFIG: C, fmtHora, fmtMin, fmtNum, fmtReais } = BV.Cardapio;
    const S = sim.sensores, T0 = sim.T0;
    const M = Math.ceil((sim.T1 - sim.T0) / 60);
    const idx = (t) => Math.min(M - 1, Math.max(0, Math.floor((t - T0) / 60)));
    const fimMin = (i) => T0 + 60 * (i + 1); // hora em que o minuto i termina
    const zeros = () => new Float64Array(M);
    const contar = (tempos) => { const a = zeros(); for (const t of tempos) if (t >= T0 && t < sim.T1) a[idx(t)]++; return a; };
    const soma = (a, i0, i1) => { let s = 0; for (let i = Math.max(0, i0); i <= i1; i++) s += a[i]; return s; };
    const acumular = (a) => { const b = zeros(); let s = 0; for (let i = 0; i < M; i++) { s += a[i]; b[i] = s; } return b; };
    const meta = C.metaChurrasqueira_min;

    /* ---------- contagens por minuto ---------- */
    const porta = contar(S.porta);
    const comandas = contar(S.comandas.map((x) => x.t));
    const saidaEntrada = contar(S.saidaEntrada);
    const saidaChurras = contar(S.saidaChurras);
    const balancas = contar(S.balanca.map((x) => x.t));
    /* pessoas na área da fila: média das contagens da câmera (a cada 30 s) nos últimos 2 minutos */
    function ocupacao(lista) {
      const s = zeros(), n = zeros();
      for (const o of lista) {
        const i = idx(o.t);
        for (const k of [i, i + 1]) if (k < M) { s[k] += o.n; n[k]++; }
      }
      for (let i = 0; i < M; i++) s[i] = n[i] ? s[i] / n[i] : i ? s[i - 1] : 0;
      return s;
    }
    const ocupEntrada = ocupacao(S.ocupEntrada);
    const ocupChurras = ocupacao(S.ocupChurras);

    /* ---------- filas (lei de Little): espera ≈ pessoas na fila ÷ pessoas atendidas por minuto (últimos 4 min) ---------- */
    const JANELA_VAZAO = 4;
    const vazaoEntrada = zeros(), esperaEntrada = zeros(), vazaoChurras = zeros(), esperaChurras = zeros();
    for (let i = 0; i < M; i++) {
      const n = Math.min(JANELA_VAZAO, i + 1);
      vazaoEntrada[i] = soma(saidaEntrada, i - JANELA_VAZAO + 1, i) / n;
      vazaoChurras[i] = soma(saidaChurras, i - JANELA_VAZAO + 1, i) / n;
      // menos de 1 pessoa na média = área vazia (a câmera às vezes vê "alguém" que não está lá)
      esperaEntrada[i] = ocupEntrada[i] < 1 ? 0 : ocupEntrada[i] / Math.max(vazaoEntrada[i], 1);
      esperaChurras[i] = ocupChurras[i] < 1 ? 0 : ocupChurras[i] / Math.max(vazaoChurras[i], 1);
    }
    /* média dos últimos 3 min: usada para o pico do dia (uma leitura isolada da câmera não vira "pico") */
    const suavizar = (a) => { const b = zeros(); for (let i = 0; i < M; i++) b[i] = soma(a, i - 2, i) / Math.min(3, i + 1); return b; };
    const esperaChurrasSuave = suavizar(esperaChurras), esperaEntradaSuave = suavizar(esperaEntrada);
    /* capacidade normal da churrasqueira com 3 no balcão (no piloto: medida nos primeiros dias) */
    const capChurras = (C.churrasqueirosNoBalcao * 60) / C.servicoChurrasqueira_s;

    /* ---------- desistências ----------
       Cada comanda entregue pela recepcionista "usa" uma passagem pela porta dos 20 s anteriores.
       Passagem que sobra sem comanda = pessoa que entrou, viu a fila e foi embora.
       Só contamos quando havia fila na entrada; fora disso a sobra é erro da câmera (e mede esse erro). */
    const usada = new Uint8Array(S.porta.length);
    let jTopo = -1;
    for (const c of S.comandas) {
      while (jTopo + 1 < S.porta.length && S.porta[jTopo + 1] <= c.t) jTopo++;
      for (let j = jTopo; j >= 0 && S.porta[j] >= c.t - 20; j--) if (!usada[j]) { usada[j] = 1; break; }
    }
    const semComanda = zeros();
    for (let j = 0; j < S.porta.length; j++) if (!usada[j]) semComanda[idx(S.porta[j])]++;
    const desistAcum = zeros();
    let des = 0, errosCamera = 0;
    for (let i = 0; i < M; i++) {
      const comFila = ocupEntrada[i] >= 4 || (i > 0 && ocupEntrada[i - 1] >= 4);
      if (comFila) des += semComanda[i];
      else errosCamera += semComanda[i];
      desistAcum[i] = des;
    }

    /* ---------- vendas (balança do Softcom) ---------- */
    const clientesAcum = acumular(balancas);
    const receitaMin = zeros(), pesoMin = zeros();
    for (const b of S.balanca) { const i = idx(b.t); receitaMin[i] += b.valor; pesoMin[i] += b.peso_g; }
    const receitaAcum = acumular(receitaMin), pesoAcum = acumular(pesoMin);

    /* ---------- jornada por comanda ---------- */
    const entradaPorComanda = new Map(S.comandas.map((x) => [x.comanda, x.t]));
    const balancaPorComanda = new Map(S.balanca.map((x) => [x.comanda, x]));
    const jornadas = [];
    for (const b of S.balanca) {
      const te = entradaPorComanda.get(b.comanda);
      if (te != null) jornadas.push({ t: b.t, v: (b.t - te) / 60, i: idx(b.t) });
    }
    const jornadaMediana15 = zeros();
    for (let i = 0; i < M; i++) {
      const v = jornadas.filter((j) => j.i > i - 15 && j.i <= i).map((j) => j.v);
      jornadaMediana15[i] = v.length >= 3 ? mediana(v) : NaN;
    }

    /* ---------- atendimento: balança → 1º pedido, por praça ---------- */
    const primeiros = new Map();
    for (const p of S.pedidos) if (!primeiros.has(p.comanda)) primeiros.set(p.comanda, p);
    const atendimentos = [];
    for (const [comanda, p] of primeiros) {
      const b = balancaPorComanda.get(comanda);
      if (b) atendimentos.push({ t: p.t, i: idx(p.t), praca: p.praca, v: (p.t - b.t) / 60, comanda });
    }
    atendimentos.sort((a, b) => a.t - b.t);
    const pracas = sim.pracas.map((p) => p.id);

    /* ---------- permanência (entrada → pagamento) ---------- */
    const permanencias = [];
    for (const p of S.pagamentos) {
      const te = entradaPorComanda.get(p.comanda);
      if (te != null) permanencias.push({ t: p.t, i: idx(p.t), v: (p.t - te) / 60 });
    }

    /* ---------- cubas ---------- */
    const cubas = sim.cubas.map((c) => {
      const it = c.item, ev = c.deteccao.eventos, pm = c.deteccao.porMinuto;
      const porcoes = zeros(), gramas = zeros(), repos = zeros(), colocado = zeros();
      let sobraFinal = 0, devolvido = 0;
      for (const e of ev) {
        const i = idx(e.t);
        if (e.tipo === 'porcao') { porcoes[i]++; gramas[i] += e.g; }
        else if (e.tipo === 'troca' || e.tipo === 'completar') { repos[i]++; colocado[i] += e.g; }
        else if (e.tipo === 'montagem') colocado[i] += e.g;
        else if (e.tipo === 'retirada') { if (e.t >= C.fechamento - 60) sobraFinal += e.g; else devolvido += e.g; }
      }
      const comida = zeros(), presente = new Uint8Array(M), vazia = new Uint8Array(M);
      for (let i = 0; i < M; i++) {
        const st = pm[Math.min(i, pm.length - 1)];
        comida[i] = st ? st.comida : 0;
        presente[i] = st && st.presente ? 1 : 0;
        vazia[i] = presente[i] && comida[i] < 60 && fimMin(i) > C.abertura ? 1 : 0;
      }
      return {
        item: it, eventos: ev, gramasMin: gramas,
        porcoesAcum: acumular(porcoes), gramasAcum: acumular(gramas), reposAcum: acumular(repos),
        colocadoAcum: acumular(colocado), comida, presente, vazia, vaziaAcum: acumular(vazia), sobraFinal, devolvido,
      };
    });

    /* ---------- mix do prato e CMV ---------- */
    const cubasTotalMin = zeros(), custoCubasMin = zeros();
    for (const c of cubas) for (let i = 0; i < M; i++) { cubasTotalMin[i] += c.gramasMin[i]; custoCubasMin[i] += (c.gramasMin[i] / 1000) * c.item.custo; }
    const cubasTotalAcum = acumular(cubasTotalMin), custoCubasAcum = acumular(custoCubasMin);
    // o que sai da cuba agora só chega à balança alguns minutos depois (resto do buffet + churrasqueira)
    const atraso = (i) => Math.max(0, i - Math.round(2.3 + esperaChurras[i]));

    function mix(i) {
      const j = atraso(i);
      const porCat = { salada: { g: 0, custo: 0 }, quente: { g: 0, custo: 0 } };
      for (const c of cubas) {
        const g = c.gramasAcum[j];
        porCat[c.item.cat].g += g;
        porCat[c.item.cat].custo += (g / 1000) * c.item.custo;
      }
      const pratos = pesoAcum[i];
      const carne = Math.max(0, pratos - cubasTotalAcum[j]);
      const custoCarne = (carne / 1000) * C.custoCarneKg;
      const custoTotal = porCat.salada.custo + porCat.quente.custo + custoCarne;
      const receita = receitaAcum[i];
      const linhas = [
        { id: 'salada', nome: 'Saladas e frios', g: porCat.salada.g, custo: porCat.salada.custo },
        { id: 'quente', nome: 'Pratos quentes', g: porCat.quente.g, custo: porCat.quente.custo },
        { id: 'carne', nome: 'Churrasqueira (estimado)', g: carne, custo: custoCarne },
      ];
      const gTotal = linhas.reduce((s, l) => s + l.g, 0) || 1;
      for (const l of linhas) { l.pctPeso = l.g / gTotal; l.pctCusto = custoTotal ? l.custo / custoTotal : 0; }
      const n = clientesAcum[i] || 0;
      return {
        linhas, pratos, carne, custoTotal, receita, n,
        cmv: receita ? custoTotal / receita : NaN,
        custoPorCliente: n ? custoTotal / n : NaN,
        custoPorKg: pratos ? custoTotal / (pratos / 1000) : NaN,
        carnePorCliente: n ? carne / n : NaN,
      };
    }

    /* ---------- alertas ---------- */
    const alertas = [];
    const add = (t, nivel, tipo, texto) => alertas.push({ t, nivel, tipo, texto });
    const episodiosChurras = [];
    let ep = null, abaixo = 0;
    for (let i = 1; i < M; i++) {
      const w = esperaChurras[i], t = fimMin(i);
      // com fila formada, o balcão deveria atender na capacidade normal (~6 clientes/min com 3 churrasqueiros);
      // se o ritmo dos últimos 3 min cair abaixo de 70% disso, falta gente servindo
      const v3 = soma(saidaChurras, i - 2, i) / 3;
      const caiu = v3 < 0.7 * capChurras;
      const textoQueda = `O balcão está atendendo só ${fmtNum(v3, 1)} clientes/min (o normal é ${fmtNum(capChurras, 1)}): provavelmente falta alguém servindo.`;
      if (!ep && w > meta && esperaChurras[i - 1] > meta) {
        ep = { inicio: t, pico: esperaChurrasSuave[i], tPico: t, vazaoNormal: capChurras, vazaoDurante: v3, quedaVazao: caiu, minVazao: v3 };
        add(t, 'critico', 'filas', `Fila da churrasqueira: espera estimada de ${fmtMin(w)} (meta ${fmtNum(meta, 1)} min). ` +
          (caiu ? textoQueda : `O balcão atende no ritmo normal (${fmtNum(v3, 1)} clientes/min): chegou muita gente de uma vez.`));
      } else if (ep) {
        if (esperaChurrasSuave[i] > ep.pico) { ep.pico = esperaChurrasSuave[i]; ep.tPico = t; }
        if (v3 < ep.minVazao) ep.minVazao = v3;
        if (caiu && !ep.quedaVazao) { ep.quedaVazao = true; add(t, 'critico', 'filas', 'Causa provável da fila na churrasqueira: ' + textoQueda.charAt(0).toLowerCase() + textoQueda.slice(1)); }
        if (ep.quedaVazao) ep.vazaoDurante = ep.minVazao;
        abaixo = w < meta - 0.3 ? abaixo + 1 : 0;
        if (abaixo >= 3) {
          ep.fim = t - 120;
          ep.minutos = Math.round((ep.fim - ep.inicio) / 60) + 2;
          episodiosChurras.push(ep);
          add(t, 'ok', 'filas', `Churrasqueira normalizou. Ficou acima da meta por ~${ep.minutos} min; pico de ${fmtMin(ep.pico)} às ${fmtHora(ep.tPico)}.`);
          ep = null;
          abaixo = 0;
        }
      }
    }
    if (ep) { ep.fim = fimMin(M - 1); ep.minutos = Math.round((ep.fim - ep.inicio) / 60) + 2; ep.aberto = true; episodiosChurras.push(ep); }

    let naEscada = false, abaixoE = 0, vezesEscada = 0, marcoDesist = 0;
    const MARCOS = [10, 25, 50, 100, 200];
    for (let i = 0; i < M; i++) {
      const L = ocupEntrada[i], t = fimMin(i);
      if (!naEscada && L >= C.filaNaEscada_pessoas) {
        naEscada = true;
        vezesEscada++;
        add(t, 'atencao', 'filas', `A fila da entrada chegou à escada (${Math.round(L)} pessoas, ~${fmtMin(esperaEntrada[i])} de espera). É aqui que o cliente desiste.`);
      } else if (naEscada) {
        abaixoE = L < C.filaNaEscada_pessoas - 4 ? abaixoE + 1 : 0;
        if (abaixoE >= 3) { naEscada = false; abaixoE = 0; }
      }
      const marco = MARCOS.filter((x) => desistAcum[i] >= x).pop() || 0;
      if (marco > marcoDesist) {
        marcoDesist = marco;
        const ticket = clientesAcum[i] ? receitaAcum[i] / clientesAcum[i] : 70;
        add(t, 'atencao', 'filas', `Já são ${Math.round(desistAcum[i])} clientes que viram a fila e foram embora (≈ ${fmtReais(desistAcum[i] * ticket)} em vendas).`);
      }
    }

    for (const c of cubas) {
      let estavaVazia = false;
      for (let i = 0; i < M; i++) {
        if (c.vazia[i] && !estavaVazia) add(fimMin(i), 'critico', 'cubas', `Cuba vazia: ${c.item.nome}. Tem cliente passando sem conseguir se servir.`);
        estavaVazia = !!c.vazia[i];
      }
    }

    const metaPed = C.metaPrimeiroPedido_min;
    const ultimoAlertaPraca = {};
    for (let t = C.picoInicio; t <= C.fechamento; t += 600) {
      for (const pr of pracas) {
        const v = atendimentos.filter((a) => a.praca === pr && a.t <= t && a.t > t - 1800).map((a) => a.v);
        if (v.length < 4) continue;
        const md = mediana(v);
        if (md > metaPed + 1.5 && !(ultimoAlertaPraca[pr] > t - 2400)) {
          ultimoAlertaPraca[pr] = t;
          const outras = mediana(atendimentos.filter((a) => a.praca !== pr && a.t <= t && a.t > t - 1800).map((a) => a.v));
          add(t, 'atencao', 'atendimento', `Praça ${pr}: o 1º pedido está levando ${fmtMin(md)} depois da balança (meta ${metaPed} min; outras praças ${fmtMin(outras)}).`);
        }
      }
    }

    /* prato encalhado: saiu menos de 40% do normal dele (referência = média histórica; no protótipo, o cardápio) */
    const encalhado = (c, i) => {
      const n = clientesAcum[i];
      if (n < 150) return null;
      const porCliente = c.gramasAcum[i] / n, normal = c.item.prob * c.item.g;
      return porCliente < 0.4 * normal ? { porCliente, normal, relativo: porCliente / normal } : null;
    };
    const avisados = new Set();
    for (const hora of ['13:30', '14:30']) {
      const i = idx(BV.Cardapio.hm(hora)) - 1;
      for (const c of cubas) {
        const e = encalhado(c, i);
        if (e && !avisados.has(c.item.id)) {
          avisados.add(c.item.id);
          add(fimMin(i), 'info', 'cubas', `${c.item.nome} quase não sai: ${fmtNum(e.porCliente, 1)} g por cliente, ${fmtNum(e.relativo * 100)}% do normal do prato (${fmtNum(e.normal, 1)} g). Vale diminuir a cuba ou trocar o prato.`);
        }
      }
    }
    alertas.sort((a, b) => a.t - b.t);

    /* episódios da churrasqueira vistos de um instante: sem olhar o futuro (fim, pico e causa só até "agora") */
    function episodiosAte(tAgora) {
      return episodiosChurras.filter((e) => e.inicio <= tAgora).map((e) => {
        const fim = Math.min(e.fim, tAgora);
        const i0 = idx(e.inicio - 60), i1 = Math.max(i0, idx(fim - 1));
        let pico = 0, tPico = e.inicio, minV = Infinity;
        for (let k = i0; k <= i1; k++) {
          if (esperaChurrasSuave[k] > pico) { pico = esperaChurrasSuave[k]; tPico = fimMin(k); }
          const v3 = soma(saidaChurras, k - 2, k) / 3;
          if (v3 < minV) minV = v3;
        }
        const queda = minV < 0.7 * capChurras;
        return Object.assign({}, e, {
          fim, aberto: e.fim > tAgora || !!e.aberto, minutos: Math.round((fim - e.inicio) / 60) + 2,
          pico, tPico, quedaVazao: queda, vazaoDurante: queda ? minV : e.vazaoDurante,
        });
      });
    }

    /* ---------- resumo num instante (usado pelo painel a cada quadro) ---------- */
    function resumo(i) {
      i = Math.max(0, Math.min(M - 1, i));
      const tAgora = fimMin(i);
      const ate = atendimentos.filter((a) => a.i <= i);
      const porPraca = pracas.map((pr) => {
        const v = ate.filter((a) => a.praca === pr).map((a) => a.v);
        return { praca: pr, mediana: mediana(v), n: v.length, acima: v.filter((x) => x > metaPed).length };
      });
      const jor = jornadas.filter((j) => j.i <= i).map((j) => j.v);
      const perm = permanencias.filter((p) => p.i <= i).map((p) => p.v);
      const cubasAgora = cubas.map((c) => {
        const consumo10 = soma(c.gramasMin, i - 9, i) / 10; // g/min
        const giro = c.colocadoAcum[i] ? c.gramasAcum[i] / c.colocadoAcum[i] : NaN;
        return {
          item: c.item, comida: c.comida[i], presente: !!c.presente[i], vazia: !!c.vazia[i],
          pct: c.presente[i] ? c.comida[i] / c.item.cap : 0,
          porcoes: c.porcoesAcum[i], gramas: c.gramasAcum[i], reposicoes: c.reposAcum[i],
          minutosVazia: c.vaziaAcum[i], giro, consumoMin: consumo10,
          acabaEm: c.presente[i] && consumo10 > 1 ? c.comida[i] / consumo10 : Infinity,
          porCliente: clientesAcum[i] ? c.gramasAcum[i] / clientesAcum[i] : 0,
          normalPorCliente: c.item.prob * c.item.g,
          colocado: c.colocadoAcum[i],
          encalhado: encalhado(c, i),
        };
      });
      const eps = episodiosAte(tAgora);
      let picoChurras = 0, tPicoChurras = null;
      for (let k = 0; k <= i; k++) if (esperaChurrasSuave[k] > picoChurras) { picoChurras = esperaChurrasSuave[k]; tPicoChurras = fimMin(k); }
      let minutosAcimaMeta = 0;
      for (let k = 0; k <= i; k++) if (esperaChurras[k] > meta) minutosAcimaMeta++;
      return {
        i, t: tAgora,
        clientes: clientesAcum[i], comandas: soma(comandas, 0, i), receita: receitaAcum[i],
        ticketMedio: clientesAcum[i] ? receitaAcum[i] / clientesAcum[i] : NaN,
        pesoMedio: clientesAcum[i] ? pesoAcum[i] / clientesAcum[i] : NaN,
        filaEntrada: ocupEntrada[i], esperaEntrada: esperaEntrada[i], desistencias: Math.round(desistAcum[i]),
        filaChurras: ocupChurras[i], esperaChurras: esperaChurras[i], vazaoChurras: vazaoChurras[i],
        picoChurras, tPicoChurras, minutosAcimaMeta, episodiosChurras: eps,
        jornadaMediana: mediana(jor), jornadaP90: percentil(jor, 0.9), jornada15: jornadaMediana15[i],
        atendimentoMediana: mediana(ate.map((a) => a.v)), porPraca,
        permanenciaMediana: mediana(perm),
        cubas: cubasAgora, mix: mix(i),
        alertas: alertas.filter((a) => a.t <= tAgora),
      };
    }

    /* ---------- achados: o que o gerente precisa saber (texto pronto) ---------- */
    function achados(i) {
      const r = resumo(i);
      const lista = [];
      for (const e of r.episodiosChurras) {
        if (e.aberto) {
          lista.push({
            peso: 120 + e.pico, nivel: 'critico', area: 'Churrasqueira · agora',
            titulo: `Fila da churrasqueira acima da meta há ~${e.minutos} min`,
            texto: `Espera estimada agora: ${fmtMin(r.esperaChurras)}; pico até aqui ${fmtMin(e.pico)} às ${fmtHora(e.tPico)} (meta ${fmtNum(meta, 1)} min). ` + (e.quedaVazao
              ? `O balcão está atendendo ${fmtNum(e.vazaoDurante, 1)} clientes/min, abaixo do normal de ${fmtNum(e.vazaoNormal, 1)}.`
              : `O balcão atende no ritmo normal (${fmtNum(e.vazaoDurante, 1)} clientes/min): chegou mais gente do que cabe.`),
            acao: e.quedaVazao ? 'Mandar alguém de volta ao balcão da churrasqueira agora.' : 'Abrir um 4º ponto de corte até a fila baixar.',
          });
          continue;
        }
        lista.push({
          peso: 100 + e.pico, nivel: 'critico', area: 'Churrasqueira',
          titulo: `Fila da churrasqueira acima da meta por ~${e.minutos} min`,
          texto: `Pico de ${fmtMin(e.pico)} às ${fmtHora(e.tPico)} (meta ${fmtNum(meta, 1)} min). ` + (e.quedaVazao
            ? `Com a fila formada, o balcão atendeu ${fmtNum(e.vazaoDurante, 1)} clientes/min, abaixo do normal de ${fmtNum(e.vazaoNormal, 1)}: faltou gente servindo.`
            : `O balcão atendeu no ritmo normal (${fmtNum(e.vazaoDurante, 1)} clientes/min): chegou mais gente do que cabe.`),
          acao: e.quedaVazao
            ? `Manter os 3 churrasqueiros no balcão entre ${fmtHora(e.inicio - 900)} e ${fmtHora(e.fim + 600)} e repor a carne antes desse horário.`
            : `Abrir um 4º ponto de corte entre ${fmtHora(e.inicio - 600)} e ${fmtHora(e.fim + 600)}.`,
        });
      }
      const pp = r.porPraca.filter((p) => p.n >= 6);
      if (pp.length >= 2) {
        const pior = pp.reduce((a, b) => (b.mediana > a.mediana ? b : a));
        const outras = mediana(pp.filter((p) => p !== pior).map((p) => p.mediana));
        if (pior.mediana > metaPed) {
          lista.push({
            peso: 60 + pior.mediana, nivel: 'atencao', area: 'Atendimento',
            titulo: `Praça ${pior.praca} demora para anotar a bebida`,
            texto: `Mediana de ${fmtMin(pior.mediana)} entre a balança e o 1º pedido; nas outras praças, ${fmtMin(outras)}. ${pior.acima} de ${pior.n} comandas passaram de ${metaPed} min.`,
            acao: `Rever a escala e o tamanho da praça ${pior.praca}, ou deslocar um garçom no pico.`,
          });
        }
      }
      for (const c of r.cubas) {
        if (r.t >= BV.Cardapio.hm('13:30') && c.encalhado) {
          lista.push({
            peso: 40 + (1 - c.encalhado.relativo) * 10, nivel: 'info', area: 'Buffet',
            titulo: `${c.item.nome} quase não sai`,
            texto: `${fmtNum(c.porCliente, 1)} g por cliente, ${fmtNum(c.encalhado.relativo * 100)}% do normal do prato. Giro da cuba: ${fmtNum(c.giro * 100)}%; ${c.reposicoes ? c.reposicoes + ' reposição(ões)' : 'nenhuma reposição'}.`,
            acao: 'Servir em cuba menor (GN 1/2) ou trocar o prato nesse dia.',
          });
        }
      }
      const vaz = r.cubas.filter((c) => c.minutosVazia >= 2).sort((a, b) => b.minutosVazia - a.minutosVazia);
      if (vaz.length) {
        lista.push({
          peso: 35 + vaz[0].minutosVazia, nivel: 'atencao', area: 'Buffet',
          titulo: `${vaz[0].item.nome} ficou vazia por ${fmtNum(vaz[0].minutosVazia)} min`,
          texto: vaz.length > 1 ? `Também ficaram vazias: ${vaz.slice(1, 4).map((c) => c.item.nome + ' (' + fmtNum(c.minutosVazia) + ' min)').join(', ')}.` : 'A reposição chegou depois de a cuba acabar.',
          acao: 'Usar a previsão de término do painel para mandar a reposição uns 3 minutos antes.',
        });
      }
      if (r.desistencias >= 5) {
        lista.push({
          peso: 30 + r.desistencias / 2, nivel: 'atencao', area: 'Entrada',
          titulo: `~${r.desistencias} clientes desistiram na porta`,
          texto: `Viram a fila na entrada e foram embora (≈ ${fmtReais(r.desistencias * (r.ticketMedio || 70))} em vendas).`,
          acao: 'Abrir uma segunda frente de pratos e saladas quando a fila passar de 8 pessoas.',
        });
      }
      const carne = r.mix.linhas.find((l) => l.id === 'carne');
      if (r.mix.n > 50) {
        lista.push({
          peso: 20, nivel: 'info', area: 'Mix do prato',
          titulo: `Carne: ${fmtNum(carne.pctPeso * 100)}% do peso, ${fmtNum(carne.pctCusto * 100)}% do custo`,
          texto: `Cada cliente leva em média ${fmtNum(r.mix.carnePorCliente)} g de carne. Custo da comida estimado em ${fmtNum(r.mix.cmv * 100, 1)}% do faturamento (custos de exemplo).`,
          acao: 'Trocar os custos de exemplo pela planilha do restaurante para ter o CMV real.',
        });
      }
      return lista.sort((a, b) => b.peso - a.peso);
    }

    return {
      M, T0, idx, fimMin, mediana, percentil,
      serie: {
        porta, comandas, saidaEntrada, saidaChurras, balancas, ocupEntrada, ocupChurras,
        vazaoEntrada, esperaEntrada, vazaoChurras, esperaChurras, desistAcum, esperaChurrasSuave, esperaEntradaSuave,
        clientesAcum, receitaAcum, pesoAcum, jornadaMediana15, cubasTotalAcum, custoCubasAcum,
      },
      jornadas, atendimentos, permanencias, cubas, alertas, episodiosChurras, vezesEscada, capChurras, errosCamera, semComanda,
      mix, resumo, achados,
    };
  }

  BV.Indicadores = { calcular, mediana, percentil };
})();

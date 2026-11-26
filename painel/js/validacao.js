/*
 * Validação: compara o que o painel calculou (só com sensores) com o gabarito do simulador.
 * É o teste de "resposta conhecida": escondemos 3 problemas no dia e conferimos se o painel
 * acha os 3, e se os números (espera, gramas, carne, CMV) batem com a realidade simulada.
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});

  function comparar(sim, ind) {
    const { CONFIG: C, hm } = BV.Cardapio;
    const G = sim.gabarito, P = sim.pessoas, M = ind.M;
    const { idx, mediana } = ind;
    const final = ind.resumo(M - 1);

    /* ---------- filas: espera real (média de quem entrou na fila em cada minuto) x estimada ---------- */
    function esperaReal(campoT, campoEspera) {
      const s = new Float64Array(M), n = new Float64Array(M);
      for (const p of P) if (p[campoEspera] != null && p[campoT] != null) { const i = idx(p[campoT]); s[i] += p[campoEspera] / 60; n[i]++; }
      const r = new Float64Array(M).fill(NaN);
      for (let i = 0; i < M; i++) { // média móvel de 3 min (poucos clientes por minuto)
        let ss = 0, nn = 0;
        for (let k = i - 1; k <= i + 1; k++) if (k >= 0 && k < M) { ss += s[k]; nn += n[k]; }
        if (nn) r[i] = ss / nn;
      }
      return r;
    }
    function compararFila(real, est, estSuave, i0, i1) {
      let somaErro = 0, somaVies = 0, n = 0, picoR = 0, tR = 0, picoE = 0, tE = 0, acimaR = 0, acimaE = 0, concordam = 0, total = 0;
      for (let i = i0; i <= i1; i++) {
        if (estSuave[i] > picoE) { picoE = estSuave[i]; tE = ind.fimMin(i); }
        if (!isNaN(real[i])) {
          if (real[i] > picoR) { picoR = real[i]; tR = ind.fimMin(i); }
          somaErro += Math.abs(est[i] - real[i]); somaVies += est[i] - real[i]; n++;
          const a = real[i] > C.metaChurrasqueira_min, b = est[i] > C.metaChurrasqueira_min;
          if (a) acimaR++;
          if (b) acimaE++;
          if (a === b) concordam++;
          total++;
        }
      }
      return { mae: n ? somaErro / n : NaN, vies: n ? somaVies / n : NaN, picoReal: picoR, tPicoReal: tR, picoEst: picoE, tPicoEst: tE, minutosAcimaReal: acimaR, minutosAcimaEst: acimaE, concordancia: total ? concordam / total : NaN };
    }
    const i0 = idx(hm('11:45')), i1 = idx(hm('14:30'));
    const realChurras = esperaReal('tEntraChurras', 'esperaChurras');
    const realEntrada = esperaReal('tEntraFila', 'esperaEntrada');
    const churras = compararFila(realChurras, ind.serie.esperaChurras, ind.serie.esperaChurrasSuave, i0, i1);
    const entrada = compararFila(realEntrada, ind.serie.esperaEntrada, ind.serie.esperaEntradaSuave, i0, i1);
    churras.serieReal = realChurras;
    entrada.serieReal = realEntrada;
    churras.alertaDisparou = ind.episodiosChurras.length > 0;
    churras.realPassouDaMeta = churras.minutosAcimaReal >= 3;

    /* ---------- detector das cubas ---------- */
    const cubas = sim.cubas.map((c) => {
      const n = c.item.cuba;
      const pr = G.porcoes.filter((x) => x.cuba === n);
      const rr = G.reposicoes.filter((x) => x.cuba === n);
      const ev = c.deteccao.eventos;
      const pd = ev.filter((e) => e.tipo === 'porcao');
      const rd = ev.filter((e) => e.tipo === 'troca' || e.tipo === 'completar');
      const gReal = pr.reduce((s, x) => s + x.g, 0), gDet = pd.reduce((s, x) => s + x.g, 0);
      let falsos = 0;
      for (const e of pd) if (!pr.some((x) => x.t >= e.t - 25 && x.t <= e.t + 2)) falsos++;
      const sobraReal = G.sobras.filter((x) => x.cuba === n).reduce((s, x) => s + x.g, 0);
      const ic = ind.cubas[n - 1];
      return {
        item: c.item, porcoesReais: pr.length, porcoesDetectadas: pd.length, gramasReais: gReal, gramasDetectadas: gDet,
        erroGramas: gReal ? gDet / gReal - 1 : 0, falsosPositivos: falsos,
        reposicoesReais: rr.length, reposicoesDetectadas: rd.length, sobraReal, sobraDetectada: ic.sobraFinal,
      };
    });
    const tot = (k) => cubas.reduce((s, c) => s + c[k], 0);
    const detector = {
      gramasReais: tot('gramasReais'), gramasDetectadas: tot('gramasDetectadas'),
      porcoesReais: tot('porcoesReais'), porcoesDetectadas: tot('porcoesDetectadas'),
      reposicoesReais: tot('reposicoesReais'), reposicoesDetectadas: tot('reposicoesDetectadas'),
      falsosPositivos: tot('falsosPositivos'),
      cubasComReposicaoCerta: cubas.filter((c) => c.reposicoesReais === c.reposicoesDetectadas).length,
      piorErroCuba: Math.max(...cubas.map((c) => Math.abs(c.erroGramas))),
    };
    detector.erroGramas = detector.gramasDetectadas / detector.gramasReais - 1;

    /* ---------- mix e CMV ---------- */
    const pesados = P.filter((p) => p.tBalanca);
    const carneReal = pesados.reduce((s, p) => s + p.carne_g, 0);
    const molhoReal = pesados.reduce((s, p) => s + p.molho_g, 0);
    const custoCubasReal = G.porcoes.reduce((s, x) => s + (x.g / 1000) * sim.itens[x.cuba - 1].custo, 0);
    const custoReal = custoCubasReal + (carneReal / 1000) * C.custoCarneKg + (molhoReal / 1000) * C.custoMolhoKg;
    const receita = sim.sensores.balanca.reduce((s, b) => s + b.valor, 0);
    const mix = {
      carneReal, molhoReal, carneEst: final.mix.carne,
      erroCarne: final.mix.carne / (carneReal + molhoReal) - 1,
      cmvReal: custoReal / receita, cmvEst: final.mix.cmv,
    };

    /* ---------- os três problemas escondidos ---------- */
    const cen = sim.cenario;
    const ppOk = final.porPraca.filter((p) => p.n >= 6);
    const pior = ppOk.reduce((a, b) => (b.mediana > a.mediana ? b : a), ppOk[0]);
    const pracaDetectada = pior && pior.mediana > C.metaPrimeiroPedido_min ? pior.praca : null;
    const encalhados = final.cubas.filter((c) => c.encalhado).map((c) => c.item.id);
    const problemas = {
      churrasqueira: { escondido: !!cen.churrasqueiroFora, achado: ind.episodiosChurras.some((e) => e.quedaVazao), alerta: ind.episodiosChurras.length > 0 },
      praca: { escondido: cen.pracaLenta, achado: pracaDetectada },
      encalhado: { escondido: cen.pratoEncalhado, achado: encalhados.length ? encalhados.join(',') : null },
    };

    const desistencias = { real: G.desistencias.length, est: Math.round(ind.serie.desistAcum[M - 1]) };

    return { churras, entrada, detector, cubas, mix, problemas, desistencias, final };
  }

  /* Critérios de aprovação (os mesmos em testes.html e ferramentas/rodar-testes.js) */
  function avaliar(v) {
    const C = BV.Cardapio.CONFIG;
    const r = [];
    const ok = (nome, passou, detalhe) => r.push({ nome, passou: !!passou, detalhe });
    const pct = (x) => (x * 100).toFixed(1).replace('.', ',') + '%';
    const min = (x) => x.toFixed(2).replace('.', ',') + ' min';
    ok('Gramas servidos: erro total < 3%', Math.abs(v.detector.erroGramas) < 0.03, pct(v.detector.erroGramas));
    ok('Gramas por cuba: erro < 8% em todas', v.detector.piorErroCuba < 0.08, 'pior ' + pct(v.detector.piorErroCuba));
    ok('Reposições: contagem exata em ≥ 90% das cubas', v.detector.cubasComReposicaoCerta >= 0.9 * v.cubas.length, `${v.detector.cubasComReposicaoCerta}/${v.cubas.length} cubas; ${v.detector.reposicoesDetectadas}/${v.detector.reposicoesReais}`);
    ok('Porções fantasmas < 1%', v.detector.falsosPositivos < 0.01 * v.detector.porcoesDetectadas, `${v.detector.falsosPositivos} de ${v.detector.porcoesDetectadas}`);
    ok('Espera na churrasqueira: erro médio < 0,6 min', v.churras.mae < 0.6, min(v.churras.mae));
    // a conta supõe que o ritmo atual continua: quando o churrasqueiro volta, a espera real cai antes da estimada
    ok('Pico da churrasqueira: erro < 1 min ou < 50%', Math.abs(v.churras.picoEst - v.churras.picoReal) < Math.max(1, 0.5 * v.churras.picoReal), `estimado ${min(v.churras.picoEst)} x real ${min(v.churras.picoReal)}`);
    ok('Alerta da churrasqueira só quando a espera real passou da meta', v.churras.alertaDisparou === v.churras.realPassouDaMeta || (v.churras.minutosAcimaReal >= 1 && v.churras.minutosAcimaReal <= 4), `alerta ${v.churras.alertaDisparou ? 'sim' : 'não'}; real acima da meta ${v.churras.minutosAcimaReal} min`);
    ok('Espera na entrada: erro médio < 0,6 min', v.entrada.mae < 0.6, min(v.entrada.mae));
    ok('Desistências: erro ≤ 5 ou ≤ 25%', Math.abs(v.desistencias.est - v.desistencias.real) <= Math.max(5, 0.25 * v.desistencias.real), `estimado ${v.desistencias.est} x real ${v.desistencias.real}`);
    ok('Carne (balanço de massa): erro < 5%', Math.abs(v.mix.erroCarne) < 0.05, pct(v.mix.erroCarne));
    ok('CMV: erro < 1,5 ponto percentual', Math.abs(v.mix.cmvEst - v.mix.cmvReal) < 0.015, `estimado ${pct(v.mix.cmvEst)} x real ${pct(v.mix.cmvReal)}`);
    const p = v.problemas;
    if (p.churrasqueira.escondido) ok('Problema 1: falta de churrasqueiro apontada como causa da fila', p.churrasqueira.achado || !v.churras.realPassouDaMeta, p.churrasqueira.achado ? 'apontada' : (v.churras.realPassouDaMeta ? 'a fila foi vista, mas a causa não foi apontada' : 'a fila não passou da meta'));
    else ok('Dia normal: nenhuma falta de churrasqueiro inventada', !p.churrasqueira.achado, p.churrasqueira.achado ? 'apontou falta sem haver' : 'ok');
    ok(p.praca.escondido ? 'Problema 2: praça lenta encontrada' : 'Dia normal: nenhuma praça apontada', p.praca.achado === (p.praca.escondido || null), `escondida ${p.praca.escondido || '—'}; apontada ${p.praca.achado || '—'}`);
    ok(p.encalhado.escondido ? 'Problema 3: prato encalhado encontrado' : 'Dia normal: nenhum prato apontado', p.encalhado.achado === (p.encalhado.escondido || null), `escondido ${p.encalhado.escondido || '—'}; apontado ${p.encalhado.achado || '—'}`);
    void C;
    return r;
  }

  BV.Validacao = { comparar, avaliar };
})();

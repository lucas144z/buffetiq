/*
 * Detector de eventos da cuba: transforma a leitura bruta da célula de carga em
 * "porção", "reposição", "troca de cuba" etc. É O MESMO algoritmo do firmware do ESP32
 * (wokwi/sketch.ino), escrito em JavaScript para rodar no simulador e nos testes.
 *
 * Ideia central: só comparar o peso quando ele está PARADO.
 *   - Enquanto alguém mexe na cuba (pegador, colher, esbarrão), a leitura balança: ignoramos.
 *   - Quando o peso fica estável por 2,5 s, comparamos com o último peso estável.
 *       queda de 12 a 800 g  → porção servida
 *       subida de 300 g ou + → reposição (completaram a cuba)
 *       peso cai a ~0        → cuba retirada (o que sobrou volta para a cozinha)
 *       peso volta do ~0     → cuba colocada (troca = reposição)
 *       subida de 60 a 300 g logo depois de uma porção → era o pegador voltando: corrige a porção
 *   - Mudanças menores que 12 g são ruído ou deriva de temperatura: o "peso de referência" acompanha devagar.
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});

  const PADRAO = {
    janelaQuieta_s: 2.5, // tempo com o peso parado para aceitar a leitura
    faixaEstavel_g: 8, // variação máxima dentro dessa janela
    deltaMin_g: 12, // abaixo disso é ruído
    limiarPresenca_g: 400, // abaixo disso não há cuba no lugar
    porcaoMax_g: 800,
    reposicaoMin_g: 300,
    pegadorMin_g: 60,
    pegadorMax_g: 300,
    janelaPegador_s: 60, // até quanto tempo depois a volta do pegador corrige a porção
  };

  /* tara_g: cuba vazia + pegador (calibrado uma vez); pegador_g: peso do pegador dessa cuba (opcional) */
  function criar(tara_g, fs, parametros, pegador_g) {
    const p = Object.assign({}, PADRAO, parametros || {});
    if (pegador_g) { // com o peso do pegador conhecido, a faixa de "volta do pegador" fica bem mais justa
      p.pegadorMin_g = 0.6 * pegador_g;
      p.pegadorMax_g = 1.4 * pegador_g;
    }
    const N = Math.max(2, Math.round(p.janelaQuieta_s * fs));
    const janela = new Float64Array(N);
    let cheias = 0, pos = 0;
    // ultimaPorcao: a porção que provavelmente "levou junto" o pegador (o cliente ficou com ele fora da cuba)
    let ref = null, quieto = false, presente = false, montou = false, ultimaPorcao = null;
    const eventos = [];

    function emitir(tipo, t, g, nivel) {
      const ev = { tipo, t, g: Math.round(g), nivel: Math.round(nivel), comida: Math.max(0, Math.round(nivel - tara_g)) };
      eventos.push(ev);
      return ev;
    }

    function classificar(delta, nivel, t) {
      const temCuba = nivel > p.limiarPresenca_g;
      if (presente && !temCuba) {
        presente = false;
        ultimaPorcao = null;
        return emitir('retirada', t, Math.max(0, ref - tara_g), nivel);
      }
      if (!presente && temCuba) {
        presente = true;
        ultimaPorcao = null;
        const ev = emitir(montou ? 'troca' : 'montagem', t, Math.max(0, nivel - tara_g), nivel);
        montou = true;
        return ev;
      }
      if (!presente) return null;
      if (delta < 0) {
        if (-delta > p.porcaoMax_g) { ultimaPorcao = null; return emitir('retirada_parcial', t, -delta, nivel); }
        const ev = emitir('porcao', t, -delta, nivel);
        // só uma queda do tamanho do pegador (ou maior) pode ter levado o pegador junto;
        // porções pequenas de quem veio logo depois não mudam quem está com o pegador
        if (!pegador_g || -delta >= 0.7 * pegador_g) ultimaPorcao = ev;
        return ev;
      }
      if (delta >= p.reposicaoMin_g) {
        ultimaPorcao = null;
        return emitir('completar', t, delta, nivel);
      }
      if (ultimaPorcao && t - ultimaPorcao.t <= p.janelaPegador_s && delta >= p.pegadorMin_g && delta <= p.pegadorMax_g) {
        // o cliente ficou com o pegador fora da cuba tempo bastante para o peso "parar":
        // a queda incluía o pegador, então descontamos a volta dele
        ultimaPorcao.g -= Math.round(delta);
        ultimaPorcao.corrigida = true;
        ultimaPorcao.nivel = Math.round(nivel);
        ultimaPorcao.comida = Math.max(0, Math.round(nivel - tara_g));
        if (ultimaPorcao.g < p.deltaMin_g) ultimaPorcao.cancelada = true;
        const corrigida = ultimaPorcao;
        ultimaPorcao = null;
        return { tipo: 'correcao', t, g: -Math.round(delta), ref: corrigida };
      }
      return emitir('ajuste', t, delta, nivel);
    }

    /* recebe uma leitura (g) no instante t (s); devolve o evento gerado ou null */
    function amostra(v, t) {
      janela[pos] = v;
      pos = (pos + 1) % N;
      if (cheias < N) { cheias++; if (cheias < N) return null; }
      let mn = Infinity, mx = -Infinity, soma = 0;
      for (let j = 0; j < N; j++) {
        const x = janela[j];
        if (x < mn) mn = x;
        if (x > mx) mx = x;
        soma += x;
      }
      if (mx - mn > p.faixaEstavel_g) { quieto = false; return null; }
      const nivel = soma / N;
      if (ref === null) {
        ref = nivel;
        quieto = true;
        presente = nivel > p.limiarPresenca_g;
        if (presente) { montou = true; return emitir('montagem', t, nivel - tara_g, nivel); }
        return null;
      }
      const delta = nivel - ref;
      if (Math.abs(delta) < p.deltaMin_g) {
        if (quieto) ref += (nivel - ref) * 0.05; // acompanha a deriva lenta
        else ref = nivel;
        quieto = true;
        return null;
      }
      quieto = true;
      const ev = classificar(delta, nivel, t);
      ref = nivel;
      return ev;
    }

    function estado() {
      return { nivel: ref == null ? 0 : ref, presente, comida: presente && ref != null ? Math.max(0, ref - tara_g) : 0 };
    }

    return { amostra, estado, eventos, parametros: p };
  }

  /* processa um sinal inteiro (usado pelo simulador); guarda também o estado no fim de cada minuto */
  function processarSinal(sinal, fs, t0, tara_g, parametros, pegador_g) {
    const d = criar(tara_g, fs, parametros, pegador_g);
    const porMinuto = [];
    let proxMin = t0 + 60;
    for (let i = 0; i < sinal.length; i++) {
      const t = t0 + i / fs;
      d.amostra(sinal[i], t);
      if (t + 1e-9 >= proxMin) { porMinuto.push(d.estado()); proxMin += 60; }
    }
    return { eventos: d.eventos.filter((e) => !e.cancelada), porMinuto };
  }

  BV.Detector = { criar, processarSinal, PADRAO };
})();

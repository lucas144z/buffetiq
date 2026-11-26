/*
 * Gerador de números aleatórios com semente (algoritmo mulberry32).
 * A mesma semente gera sempre o mesmo dia simulado. É isso que permite testar
 * o painel contra um gabarito: sabemos exatamente o que aconteceu em cada dia.
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});

  function criar(semente) {
    let s = semente >>> 0;
    function u() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    let normalGuardada = null;

    const R = {
      u,
      entre: (a, b) => a + (b - a) * u(),
      inteiro: (a, b) => a + Math.floor((b - a + 1) * u()),
      chance: (p) => u() < p,
      normal(media = 0, dp = 1) {
        if (normalGuardada !== null) {
          const z = normalGuardada;
          normalGuardada = null;
          return media + dp * z;
        }
        let a = 0, b = 0;
        while (a === 0) a = u();
        b = u();
        const r = Math.sqrt(-2 * Math.log(a));
        normalGuardada = r * Math.sin(2 * Math.PI * b);
        return media + dp * r * Math.cos(2 * Math.PI * b);
      },
      /* log-normal definida pela média e pelo coeficiente de variação (desvio/média) */
      lognormal(media, cv) {
        const s2 = Math.log(1 + cv * cv);
        return Math.exp(Math.log(media) - s2 / 2 + Math.sqrt(s2) * R.normal());
      },
      exponencial: (media) => -Math.log(1 - u()) * media,
      poisson(lambda) {
        const L = Math.exp(-lambda);
        let k = 0, p = 1;
        do { k++; p *= u(); } while (p > L);
        return k - 1;
      },
      binomial(n, p) {
        let k = 0;
        for (let i = 0; i < n; i++) if (u() < p) k++;
        return k;
      },
      escolher: (lista) => lista[Math.floor(u() * lista.length)],
      escolherComPeso(lista, pesos) {
        let total = 0;
        for (const p of pesos) total += p;
        let x = u() * total;
        for (let i = 0; i < lista.length; i++) {
          x -= pesos[i];
          if (x <= 0) return lista[i];
        }
        return lista[lista.length - 1];
      },
      embaralhar(lista) {
        for (let i = lista.length - 1; i > 0; i--) {
          const j = Math.floor(u() * (i + 1));
          [lista[i], lista[j]] = [lista[j], lista[i]];
        }
        return lista;
      },
    };
    return R;
  }

  BV.Aleatorio = { criar };
})();

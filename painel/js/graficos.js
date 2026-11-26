/*
 * Gráficos em SVG puro (sem biblioteca, funciona offline).
 * Regras visuais: linhas de 2 px, grade fina e discreta, rótulos com a cor do texto
 * (nunca a cor da série), legenda quando há 2+ séries, dica (tooltip) ao passar o mouse.
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});
  const { fmtHora, fmtNum } = BV.Cardapio;

  let dica = null;
  function mostrarDica(html, x, y) {
    if (!dica) {
      dica = document.createElement('div');
      dica.className = 'dica';
      document.body.appendChild(dica);
    }
    dica.innerHTML = html;
    dica.style.display = 'block';
    const w = dica.offsetWidth, h = dica.offsetHeight;
    const px = Math.min(window.innerWidth - w - 8, x + 14);
    const py = y - h - 12 < 4 ? y + 16 : y - h - 12;
    dica.style.left = px + 'px';
    dica.style.top = py + 'px';
  }
  function esconderDica() { if (dica) dica.style.display = 'none'; }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function passoBonito(max, alvoTicks) {
    const bruto = max / alvoTicks;
    const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
    const n = bruto / pot;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pot;
  }

  /* ---------------- linha no tempo ----------------
     cfg: { t0, t1, agora, altura, yMax, yMin, fmtY, unidade,
            series: [{ nome, cor: 's1'|'s2'|'s3', dados (por minuto), inicio (s do índice 0), passo (s), ateAgora }],
            ref: { valor, rotulo }, faixas: [{ de, ate }], rotuloFinal: true } */
  function linha(el, cfg) {
    const W = Math.max(280, el.clientWidth || 600), H = cfg.altura || 200;
    const m = { e: 40, d: 18, c: 14, b: 24 };
    const iw = W - m.e - m.d, ih = H - m.c - m.b;
    const agora = cfg.agora == null ? cfg.t1 : cfg.agora;
    const x = (t) => m.e + ((t - cfg.t0) / (cfg.t1 - cfg.t0)) * iw;
    let yMax = cfg.yMax || 0;
    const visiveis = cfg.series.map((s) => {
      const pts = [];
      for (let i = 0; i < s.dados.length; i++) {
        const t = s.inicio + (i + 1) * s.passo;
        if (t < cfg.t0 || t > cfg.t1) continue;
        if (s.ateAgora !== false && t > agora) break;
        const v = s.dados[i];
        if (v == null || !isFinite(v)) { pts.push(null); continue; }
        pts.push([t, v]);
        if (!cfg.yMax && v > yMax) yMax = v;
      }
      return Object.assign({ pts }, s);
    });
    if (cfg.ref && cfg.ref.valor * 1.25 > yMax && !cfg.yMax) yMax = cfg.ref.valor * 1.25;
    if (cfg.yMaxMin && yMax < cfg.yMaxMin) yMax = cfg.yMaxMin;
    const passo = passoBonito(yMax || 1, 4);
    yMax = Math.max(passo, Math.ceil((yMax || 1) / passo) * passo);
    const y = (v) => m.c + ih - (v / yMax) * ih;
    const fmtY = cfg.fmtY || ((v) => fmtNum(v, passo < 1 ? 1 : 0));

    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.titulo || '')}">`;
    // faixas (episódios acima da meta)
    for (const f of cfg.faixas || []) {
      const a = Math.max(cfg.t0, f.de), b = Math.min(agora, f.ate || agora);
      if (b > a) s += `<rect x="${x(a)}" y="${m.c}" width="${x(b) - x(a)}" height="${ih}" class="faixa-alerta"/>`;
    }
    // grade e eixo Y
    for (let v = 0; v <= yMax + 1e-9; v += passo) {
      s += `<line x1="${m.e}" x2="${W - m.d}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'eixo' : 'grade'}"/>`;
      s += `<text x="${m.e - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${fmtY(v)}</text>`;
    }
    // eixo X: a cada 30 min (ou 1 h se estreito)
    const passoX = iw < 420 ? 3600 : 1800;
    for (let t = Math.ceil(cfg.t0 / passoX) * passoX; t <= cfg.t1; t += passoX) {
      s += `<text x="${x(t)}" y="${H - 6}" class="tick" text-anchor="middle">${fmtHora(t)}</text>`;
    }
    // referência (meta)
    if (cfg.ref) {
      const yr = y(cfg.ref.valor);
      s += `<line x1="${m.e}" x2="${W - m.d}" y1="${yr}" y2="${yr}" class="ref"/>`;
      s += `<text x="${W - m.d}" y="${yr - 5}" class="tick forte" text-anchor="end">${esc(cfg.ref.rotulo)}</text>`;
    }
    // linha do "agora"
    if (agora < cfg.t1 && agora > cfg.t0) s += `<line x1="${x(agora)}" x2="${x(agora)}" y1="${m.c}" y2="${m.c + ih}" class="agora"/>`;
    // séries
    for (const sr of visiveis) {
      let d = '', novo = true;
      for (const p of sr.pts) {
        if (!p) { novo = true; continue; }
        d += (novo ? 'M' : 'L') + x(p[0]).toFixed(1) + ',' + y(Math.min(p[1], yMax)).toFixed(1);
        novo = false;
      }
      if (sr.area) s += `<path d="${d}L${x(sr.pts.filter(Boolean).slice(-1)[0]?.[0] || cfg.t0)},${y(0)}L${x(sr.pts.find(Boolean)?.[0] || cfg.t0)},${y(0)}Z" class="area ${sr.cor}"/>`;
      s += `<path d="${d}" class="serie ${sr.cor}${sr.tracejada ? ' tracejada' : ''}"/>`;
      const ult = sr.pts.filter(Boolean).slice(-1)[0];
      if (ult && cfg.pontoFinal !== false) {
        s += `<circle cx="${x(ult[0])}" cy="${y(Math.min(ult[1], yMax))}" r="4" class="ponto ${sr.cor}"/>`;
        if (cfg.rotuloFinal && visiveis.length === 1) {
          const tx = x(ult[0]) + 8, ancora = tx > W - 60 ? 'end' : 'start';
          s += `<text x="${ancora === 'end' ? x(ult[0]) - 8 : tx}" y="${y(Math.min(ult[1], yMax)) - 8}" class="rotulo" text-anchor="${ancora}">${esc((cfg.fmtValor || fmtY)(ult[1]))}</text>`;
        }
      }
    }
    // camada de interação
    s += `<line class="mira" x1="0" x2="0" y1="${m.c}" y2="${m.c + ih}" style="display:none"/>`;
    s += `<rect class="alvo" x="${m.e}" y="${m.c}" width="${iw}" height="${ih}" fill="transparent"/>`;
    s += '</svg>';
    let leg = '';
    if (visiveis.length > 1) leg = '<div class="legenda">' + visiveis.map((sr) => `<span><i class="chave ${sr.cor}${sr.tracejada ? ' tracejada' : ''}"></i>${esc(sr.nome)}</span>`).join('') + '</div>';
    el.innerHTML = leg + s;

    const svg = el.querySelector('svg'), mira = svg.querySelector('.mira'), alvo = svg.querySelector('.alvo');
    alvo.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      const t = cfg.t0 + ((ev.clientX - r.left - m.e) / iw) * (cfg.t1 - cfg.t0);
      const linhas = [];
      let xMira = null;
      for (const sr of visiveis) {
        const i = Math.round((t - sr.inicio) / sr.passo) - 1;
        const tp = sr.inicio + (i + 1) * sr.passo;
        if (i < 0 || i >= sr.dados.length || (sr.ateAgora !== false && tp > agora)) continue;
        const v = sr.dados[i];
        if (v == null || !isFinite(v)) continue;
        xMira = x(tp);
        linhas.push(`<div><i class="chave ${sr.cor}"></i>${esc(sr.nome)}: <b>${esc((cfg.fmtValor || fmtY)(v))}</b></div>`);
      }
      if (xMira == null) { mira.style.display = 'none'; esconderDica(); return; }
      mira.setAttribute('x1', xMira);
      mira.setAttribute('x2', xMira);
      mira.style.display = '';
      const tRot = Math.round((t - cfg.t0) / 60) * 60 + cfg.t0;
      mostrarDica(`<div class="dica-t">${fmtHora(tRot)}</div>${linhas.join('')}`, ev.clientX, ev.clientY);
    });
    alvo.addEventListener('mouseleave', () => { mira.style.display = 'none'; esconderDica(); });
  }

  /* ---------------- barras horizontais ----------------
     cfg: { itens: [{ rotulo, valor, sub, marca }], ref: { valor, rotulo }, fmt, max, altura da barra } */
  function barrasH(el, cfg) {
    const W = Math.max(260, el.clientWidth || 400);
    const esq = cfg.larguraRotulo || 46, dir = 64, linhaH = cfg.linha || 26, esp = 16;
    const H = cfg.itens.length * linhaH + 22;
    let max = cfg.max || 0;
    for (const it of cfg.itens) if (isFinite(it.valor) && it.valor > max) max = it.valor;
    if (cfg.ref && cfg.ref.valor * 1.15 > max) max = cfg.ref.valor * 1.15;
    max = max || 1;
    const iw = W - esq - dir;
    const x = (v) => esq + (Math.max(0, v) / max) * iw;
    const fmt = cfg.fmt || ((v) => fmtNum(v, 1));
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.titulo || '')}">`;
    cfg.itens.forEach((it, k) => {
      const yc = 18 + k * linhaH + linhaH / 2;
      s += `<text x="${esq - 8}" y="${yc + 4}" class="tick forte" text-anchor="end">${esc(it.rotulo)}</text>`;
      if (isFinite(it.valor) && it.valor > 0) {
        const w = x(it.valor) - esq, r = Math.min(4, w / 2);
        // ponta arredondada (4 px), base reta
        s += `<path d="M${esq},${yc - esp / 2}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${esp - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z" class="barra ${it.cor || 's1'}" data-k="${k}"/>`;
        s += `<text x="${x(it.valor) + 6}" y="${yc + 4}" class="rotulo">${esc(fmt(it.valor))}${it.marca ? ' ' + esc(it.marca) : ''}</text>`;
      } else {
        s += `<text x="${esq + 4}" y="${yc + 4}" class="tick">sem dados</text>`;
      }
      s += `<rect x="0" y="${yc - linhaH / 2}" width="${W}" height="${linhaH}" fill="transparent" class="alvo-barra" data-k="${k}"/>`;
    });
    if (cfg.ref) {
      const xr = x(cfg.ref.valor);
      s += `<line x1="${xr}" x2="${xr}" y1="14" y2="${H - 2}" class="ref"/>`;
      s += `<text x="${xr}" y="10" class="tick forte" text-anchor="middle">${esc(cfg.ref.rotulo)}</text>`;
    }
    s += '</svg>';
    el.innerHTML = s;
    el.querySelectorAll('.alvo-barra').forEach((r) => {
      r.addEventListener('mousemove', (ev) => {
        const it = cfg.itens[+r.dataset.k];
        mostrarDica(`<div class="dica-t">${esc(it.rotulo)}</div><div><b>${esc(isFinite(it.valor) ? fmt(it.valor) : 'sem dados')}</b></div>${it.sub ? `<div>${esc(it.sub)}</div>` : ''}`, ev.clientX, ev.clientY);
      });
      r.addEventListener('mouseleave', esconderDica);
    });
  }

  /* ---------------- pares de barras (duas séries por categoria) ---------------- */
  function barrasPares(el, cfg) {
    const W = Math.max(280, el.clientWidth || 400);
    const esq = cfg.larguraRotulo || 150, dir = 54, esp = 14, gap = 2, grupoH = esp * 2 + gap + 18;
    const H = cfg.categorias.length * grupoH + 8;
    const max = cfg.max || Math.max(...cfg.series.flatMap((s) => s.valores), 0.01);
    const iw = W - esq - dir;
    const x = (v) => esq + (Math.max(0, v) / max) * iw;
    const fmt = cfg.fmt || ((v) => fmtNum(v * 100) + '%');
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.titulo || '')}">`;
    cfg.categorias.forEach((cat, k) => {
      const y0 = 6 + k * grupoH;
      s += `<text x="${esq - 10}" y="${y0 + esp + 4}" class="tick forte" text-anchor="end">${esc(cat)}</text>`;
      cfg.series.forEach((sr, j) => {
        const v = sr.valores[k], yb = y0 + j * (esp + gap);
        const w = Math.max(0, x(v) - esq), r = Math.min(4, w / 2);
        if (w > 0.5) s += `<path d="M${esq},${yb}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${esp - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z" class="barra ${sr.cor}"/>`;
        s += `<text x="${x(v) + 6}" y="${yb + esp - 3}" class="rotulo">${esc(fmt(v))}</text>`;
        s += `<rect x="0" y="${yb - 1}" width="${W}" height="${esp + 2}" fill="transparent" class="alvo-barra" data-k="${k}" data-j="${j}"/>`;
      });
    });
    s += '</svg>';
    const leg = '<div class="legenda">' + cfg.series.map((sr) => `<span><i class="chave ${sr.cor}"></i>${esc(sr.nome)}</span>`).join('') + '</div>';
    el.innerHTML = leg + s;
    el.querySelectorAll('.alvo-barra').forEach((r) => {
      r.addEventListener('mousemove', (ev) => {
        const k = +r.dataset.k, j = +r.dataset.j;
        const extra = cfg.dica ? cfg.dica(k, j) : '';
        mostrarDica(`<div class="dica-t">${esc(cfg.categorias[k])}</div><div><i class="chave ${cfg.series[j].cor}"></i>${esc(cfg.series[j].nome)}: <b>${esc(fmt(cfg.series[j].valores[k]))}</b></div>${extra}`, ev.clientX, ev.clientY);
      });
      r.addEventListener('mouseleave', esconderDica);
    });
  }

  /* ---------------- sinal bruto da célula de carga + eventos detectados ---------------- */
  function sinal(el, cfg) {
    const W = Math.max(280, el.clientWidth || 700), H = cfg.altura || 220;
    const m = { e: 44, d: 14, c: 12, b: 24 };
    const iw = W - m.e - m.d, ih = H - m.c - m.b;
    const { amostras, fs, t0 } = cfg;
    const agora = Math.min(cfg.agora, cfg.t1);
    const x = (t) => m.e + ((t - cfg.t0v) / (cfg.t1 - cfg.t0v)) * iw;
    const iIni = Math.max(0, Math.floor((cfg.t0v - t0) * fs)), iFim = Math.min(amostras.length, Math.floor((agora - t0) * fs));
    let yMax = 1000;
    for (let i = iIni; i < iFim; i++) if (amostras[i] > yMax) yMax = amostras[i];
    const passo = passoBonito(yMax / 1000, 4) * 1000;
    yMax = Math.ceil(yMax / passo) * passo;
    const y = (v) => m.c + ih - (Math.max(0, v) / yMax) * ih;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.titulo || '')}">`;
    for (let v = 0; v <= yMax + 1; v += passo) {
      s += `<line x1="${m.e}" x2="${W - m.d}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'eixo' : 'grade'}"/>`;
      s += `<text x="${m.e - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${fmtNum(v / 1000, passo < 1000 ? 1 : 0)} kg</text>`;
    }
    const passoX = iw < 420 ? 3600 : 1800;
    for (let t = Math.ceil(cfg.t0v / passoX) * passoX; t <= cfg.t1; t += passoX) s += `<text x="${x(t)}" y="${H - 6}" class="tick" text-anchor="middle">${fmtHora(t)}</text>`;
    // uma coluna por pixel: mínimo e máximo das leituras naquele intervalo
    let d = '';
    const porPx = Math.max(1, ((cfg.t1 - cfg.t0v) * fs) / iw);
    for (let px = 0; px < iw; px++) {
      const a = iIni + Math.floor(px * porPx), b = Math.min(iFim, iIni + Math.floor((px + 1) * porPx));
      if (a >= iFim) break;
      let mn = Infinity, mx = -Infinity;
      for (let i = a; i < Math.max(b, a + 1); i++) { const v = amostras[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      d += `M${(m.e + px + 0.5).toFixed(1)},${y(mn).toFixed(1)}V${Math.min(y(mx), y(mn) - 0.8).toFixed(1)}`;
    }
    s += `<path d="${d}" class="sinal"/>`;
    for (const e of cfg.eventos) {
      if (e.t > agora || e.t < cfg.t0v) continue;
      const ex = x(e.t), ey = y(e.nivel);
      if (e.tipo === 'porcao') s += `<circle cx="${ex}" cy="${ey}" r="2.6" class="ev-porcao"/>`;
      else if (e.tipo === 'troca' || e.tipo === 'completar' || e.tipo === 'montagem') s += `<path d="M${ex},${ey - 7}l5,8h-10z" class="ev-repos"/>`;
      else if (e.tipo === 'retirada') s += `<path d="M${ex},${y(0) - 1}l4,-7h-8z" class="ev-retirada"/>`;
    }
    if (agora < cfg.t1) s += `<line x1="${x(agora)}" x2="${x(agora)}" y1="${m.c}" y2="${m.c + ih}" class="agora"/>`;
    s += `<line class="mira" x1="0" x2="0" y1="${m.c}" y2="${m.c + ih}" style="display:none"/><rect class="alvo" x="${m.e}" y="${m.c}" width="${iw}" height="${ih}" fill="transparent"/></svg>`;
    const leg = '<div class="legenda"><span><i class="chave s1"></i>Leitura bruta da célula de carga</span><span><i class="chave bolinha s2"></i>Porção detectada</span><span><i class="chave triangulo s3"></i>Cuba colocada ou completada</span><span><i class="chave triangulo cinza"></i>Cuba retirada</span></div>';
    el.innerHTML = leg + s;
    const svg = el.querySelector('svg'), mira = svg.querySelector('.mira'), alvo = svg.querySelector('.alvo');
    alvo.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      const t = cfg.t0v + ((ev.clientX - r.left - m.e) / iw) * (cfg.t1 - cfg.t0v);
      if (t > agora) { mira.style.display = 'none'; esconderDica(); return; }
      const i = Math.floor((t - t0) * fs);
      mira.setAttribute('x1', x(t)); mira.setAttribute('x2', x(t)); mira.style.display = '';
      let perto = null;
      for (const e of cfg.eventos) if (Math.abs(e.t - t) < (cfg.t1 - cfg.t0v) / iw * 4 && (!perto || Math.abs(e.t - t) < Math.abs(perto.t - t))) perto = e;
      const nomes = { porcao: 'Porção', troca: 'Troca de cuba', completar: 'Cuba completada', retirada: 'Cuba retirada', montagem: 'Montagem', ajuste: 'Ajuste', retirada_parcial: 'Retirada parcial' };
      mostrarDica(`<div class="dica-t">${fmtHora(t, true)}</div><div>Leitura: <b>${fmtNum((amostras[i] || 0) / 1000, 2)} kg</b></div>` +
        (perto ? `<div>${nomes[perto.tipo] || perto.tipo}: <b>${fmtNum(perto.g)} g</b> às ${fmtHora(perto.t, true)}</div>` : ''), ev.clientX, ev.clientY);
    });
    alvo.addEventListener('mouseleave', () => { mira.style.display = 'none'; esconderDica(); });
  }

  BV.Graficos = { linha, barrasH, barrasPares, sinal, mostrarDica, esconderDica, esc };
})();

/*
 * Modo ao vivo: recebe por MQTT (WebSocket) o que o ESP32 simulado no Wokwi publica.
 *   <tópico>/status                    "online" / "offline" (último desejo do ESP32)
 *   <tópico>/cuba/<n>/status           {"id","nome","peso","comida","cap","pct","temp","porcoes","servido","repos","presente"}
 *   <tópico>/cuba/<n>/evento           {"tipo":"montagem|porcao|completar|troca|retirada|retirada_parcial|correcao|ajuste","g","nivel","comida","seq"}
 *   <tópico>/fila/churrasqueira        {"entradas","saidas","na_fila"}
 *   <tópico>/fila/churrasqueira/evento {"tipo":"entrada|saida","seq"}
 * Cada cuba que aparece ganha o seu cartão. O botão "Simular um ESP32 aqui" publica mensagens
 * iguais às do Wokwi (3 cubas + fila), para testar o caminho sem o Wokwi.
 */
(function () {
  'use strict';
  const BV = globalThis.BV;
  const { fmtHora, fmtNum, fmtKg, CONFIG: C } = BV.Cardapio;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const SERVIDORES = [
    { id: 'hivemq', nome: 'HiveMQ público', ws: 'wss://broker.hivemq.com:8884/mqtt' },
    { id: 'emqx', nome: 'EMQX público', ws: 'wss://broker.emqx.io:8084/mqtt' },
    { id: 'mosquitto', nome: 'Mosquitto de teste', ws: 'wss://test.mosquitto.org:8081/mqtt' },
  ];
  const TOPICO_PADRAO = 'bovinus-fmu26/demo-x9k4'; // o mesmo de wokwi/sketch.ino
  const VAZAO_REFERENCIA = (C.churrasqueirosNoBalcao * 60) / C.servicoChurrasqueira_s;
  const JANELA_GRAFICO = 3 * 60 * 1000;

  let raiz = null, cliente = null, base = TOPICO_PADRAO, simulador = null;
  // cubas: id → { id, el, s (último status), t, historico, ultimo, flash }
  const ev = { cubas: new Map(), fila: null, saidas: [], log: [], online: null, ultimaMsg: 0, temp: null };
  const $ = (s) => raiz.querySelector(s);

  function montar(el) {
    raiz = el;
    let topico = TOPICO_PADRAO, servidor = 'hivemq';
    try {
      topico = localStorage.getItem('aovivo-topico') || topico;
      servidor = localStorage.getItem('aovivo-servidor') || servidor;
    } catch (e) { /* sem armazenamento */ }
    const q = new URLSearchParams(location.search);
    if (q.get('topico')) topico = q.get('topico');
    el.innerHTML = `
      <div class="cartao explica" style="margin-bottom:14px">
        <h2>Ao vivo: o ESP32 simulado no Wokwi manda os dados para cá</h2>
        <ol class="passos">
          <li>Abra o projeto da pasta <code>wokwi/</code> no wokwi.com e clique em ▶ (Start).</li>
          <li>Aqui, use o mesmo tópico do <code>sketch.ino</code> e clique em <b>Conectar</b>.</li>
          <li>No Wokwi, clique numa das 3 células de carga e arraste o peso: cada queda vira uma porção daquela cuba aqui. Ou digite no Monitor Serial o número da cuba e o peso: <code>1+2300</code> (a cuba 1 recebe uma cuba com 1,3 kg de comida), <code>2-150</code> (porção de 150 g na cuba 2), <code>3+2000</code> (reposição na cuba 3), <code>e</code> e <code>s</code> (alguém entra ou sai da fila).</li>
        </ol>
        <div class="conexao" style="margin-top:10px">
          <label class="campo">Servidor MQTT
            <select id="av-servidor">${SERVIDORES.map((s) => `<option value="${s.id}" ${s.id === servidor ? 'selected' : ''}>${s.nome}</option>`).join('')}</select>
          </label>
          <label class="campo">Tópico <input type="text" id="av-topico" value="${esc(topico)}" spellcheck="false"></label>
          <button class="botao primario" id="av-conectar">Conectar</button>
          <button class="botao" id="av-teste" title="Publica dados de mentira no mesmo tópico, para testar sem o Wokwi">Simular um ESP32 aqui</button>
          <span class="estado-con" id="av-estado"><i></i>Desconectado</span>
        </div>
      </div>
      <div class="cartao-topo secao-vivo"><h2>Cubas no buffet</h2><span class="fonte" id="av-temp">Banho-maria: sem leitura ainda</span></div>
      <div class="grade grade-3" id="av-cubas"><div class="cartao vazio-vivo">Aguardando as cubas do ESP32…</div></div>
      <div class="grade grade-2">
        <div class="cartao">
          <div class="cartao-topo"><h2>Fila da churrasqueira</h2><span class="fonte">2 sensores de distância: entrada e saída da fila</span></div>
          <div class="vivo-grande" id="av-fila">–<small> na fila</small></div>
          <div class="mini-kpis" id="av-fila-stats"></div>
          <p class="nota" id="av-fila-nota">Espera ≈ pessoas na fila ÷ pessoas atendidas por minuto (lei de Little).</p>
        </div>
        <div class="cartao">
          <div class="cartao-topo"><h2>Mensagens recebidas</h2><span class="fonte" id="av-ultima"></span></div>
          <div class="log" id="av-log"><div class="vazio">Nada recebido ainda.</div></div>
        </div>
      </div>`;
    $('#av-conectar').addEventListener('click', () => (cliente ? desconectar() : conectar()));
    $('#av-teste').addEventListener('click', alternarSimulador);
    setInterval(() => { if (raiz && raiz.classList.contains('ativa')) desenhar(); }, 1000);
    if (q.get('conectar') === '1') setTimeout(conectar, 300);
  }

  function estadoCon(classe, texto) {
    const e = $('#av-estado');
    e.className = 'estado-con ' + classe;
    e.innerHTML = '<i></i>' + esc(texto);
  }

  function conectar() {
    if (typeof mqtt === 'undefined') { estadoCon('erro', 'biblioteca MQTT não carregou'); return; }
    base = $('#av-topico').value.trim().replace(/\/+$/, '') || TOPICO_PADRAO;
    const serv = SERVIDORES.find((s) => s.id === $('#av-servidor').value) || SERVIDORES[0];
    try { localStorage.setItem('aovivo-topico', base); localStorage.setItem('aovivo-servidor', serv.id); } catch (e) { /* ok */ }
    estadoCon('tentando', 'Conectando a ' + serv.nome + '…');
    cliente = mqtt.connect(serv.ws, { clientId: 'painel-' + Math.random().toString(16).slice(2, 10), clean: true, connectTimeout: 8000, reconnectPeriod: 4000 });
    cliente.on('connect', () => {
      estadoCon('on', 'Conectado · ' + base + '/#');
      $('#av-conectar').textContent = 'Desconectar';
      cliente.subscribe(base + '/#', { qos: 0 });
    });
    cliente.on('reconnect', () => estadoCon('tentando', 'Reconectando…'));
    cliente.on('error', (err) => estadoCon('erro', 'Erro: ' + (err && err.message ? err.message : err)));
    cliente.on('close', () => { if (cliente) estadoCon('tentando', 'Sem conexão, tentando de novo…'); });
    cliente.on('message', (topico, carga) => receber(topico, carga.toString()));
  }
  function desconectar() {
    if (simulador) alternarSimulador();
    if (cliente) { const c = cliente; cliente = null; c.end(true); }
    estadoCon('', 'Desconectado');
    $('#av-conectar').textContent = 'Conectar';
  }

  // cartão de uma cuba (criado na primeira mensagem dela, em ordem de número)
  function cuba(id) {
    let c = ev.cubas.get(id);
    if (!c) { c = { id, el: null, s: null, t: 0, historico: [], ultimo: null, flash: false }; ev.cubas.set(id, c); }
    if (c.el || !raiz) return c;
    const grade = $('#av-cubas');
    const vazio = grade.querySelector('.vazio-vivo');
    if (vazio) vazio.remove();
    const el = document.createElement('div');
    el.className = 'cartao cuba-vivo';
    el.dataset.id = id;
    el.innerHTML = `
      <div class="cartao-topo"><h2><i class="chave ${id <= 3 ? 's' + id : ''}"></i><span class="nome">Cuba ${id}</span></h2><span class="fonte hora">sem dados ainda</span></div>
      <div class="vivo-grande comida">–<small> de comida</small></div>
      <div class="medidor" style="height:12px;margin:10px 0 4px"><i style="width:0%"></i></div>
      <div class="mini-kpis stats"></div>
      <div class="ultimo-evento ultimo">Aguardando o primeiro evento…</div>
      <div class="cartao-topo menor"><h3>Comida nos últimos 3 minutos</h3><span class="fonte">kg</span></div>
      <div class="grafico g-peso"></div>`;
    const depois = [...grade.querySelectorAll('.cuba-vivo')].find((x) => Number(x.dataset.id) > id);
    grade.insertBefore(el, depois || null);
    c.el = el;
    return c;
  }

  function receber(topico, texto) {
    const rel = topico.slice(base.length + 1);
    let dado = null;
    try { dado = JSON.parse(texto); } catch (e) { dado = texto; }
    const agora = Date.now();
    ev.ultimaMsg = agora;
    let m;
    if (rel === 'status') { ev.online = dado === 'online' || dado === 1; }
    else if ((m = /^cuba\/(\d+)\/status$/.exec(rel)) && dado && typeof dado === 'object') {
      const c = cuba(Number(m[1]));
      c.s = dado;
      c.t = agora;
      c.historico.push({ t: agora, comida: dado.comida, presente: dado.presente });
      if (dado.temp != null && dado.temp > -100) ev.temp = { v: dado.temp, t: agora };
    } else if ((m = /^cuba\/(\d+)\/evento$/.exec(rel)) && dado && typeof dado === 'object') {
      const c = cuba(Number(m[1]));
      const descricao = descreverEventoCuba(dado);
      registrar(agora, dado.tipo, `${(c.s && c.s.nome) || 'Cuba ' + c.id} · ${descricao}`);
      if (dado.comida != null) {
        const presente = dado.tipo === 'retirada' ? 0 : 1;
        if (c.s) { c.s.comida = dado.comida; c.s.presente = presente; }
        c.historico.push({ t: agora, comida: dado.comida, presente });
      }
      c.ultimo = { t: agora, texto: descricao };
      c.flash = true;
    } else if (rel === 'fila/churrasqueira' && dado && typeof dado === 'object') {
      ev.fila = Object.assign({ t: agora }, dado);
    } else if (rel === 'fila/churrasqueira/evento' && dado && typeof dado === 'object') {
      if (dado.tipo === 'saida') ev.saidas.push(agora);
      registrar(agora, dado.tipo, dado.tipo === 'entrada' ? 'Fila: uma pessoa entrou' : 'Fila: uma pessoa foi atendida');
    }
    for (const c of ev.cubas.values()) c.historico = c.historico.filter((h) => h.t >= agora - JANELA_GRAFICO);
    ev.saidas = ev.saidas.filter((t) => t >= agora - 5 * 60 * 1000);
    desenhar();
  }

  const NOMES = { porcao: 'Porção servida', completar: 'Cuba completada', troca: 'Cuba nova colocada', retirada: 'Cuba retirada', correcao: 'Correção (pegador voltou)', ajuste: 'Ajuste pequeno', montagem: 'Cuba colocada', retirada_parcial: 'Retirada grande' };
  function descreverEventoCuba(d) {
    const nome = NOMES[d.tipo] || d.tipo;
    if (d.tipo === 'porcao') return `${nome}: ${fmtNum(d.g)} g (restam ${fmtKg(d.comida)})`;
    if (d.tipo === 'retirada') return `${nome}: sobraram ${fmtKg(d.g)}`;
    if (d.tipo === 'correcao') return `${nome}: ${fmtNum(d.g)} g na última porção`;
    return `${nome}: ${d.g >= 0 ? '+' : ''}${fmtNum(d.g)} g`;
  }
  function registrar(t, tipo, texto) {
    ev.log.unshift({ t, tipo, texto });
    ev.log = ev.log.slice(0, 40);
  }
  function segDoDia(ms) { const d = new Date(ms); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); }

  function desenhar() {
    if (!raiz) return;
    for (const c of ev.cubas.values()) desenharCuba(c);
    if (ev.temp) {
      const v = ev.temp.v;
      $('#av-temp').innerHTML = `Banho-maria: <b>${fmtNum(v, 1)} °C</b> ${v < 60 ? '<span class="tag critico">▲ abaixo de 60 °C</span>' : '<span class="tag info">✓ ok</span>'}`;
    }
    const f = ev.fila;
    if (f) {
      const medida = ev.saidas.length >= 3;
      const janela = medida ? Math.max(1, (Date.now() - ev.saidas[0]) / 60000) : 0;
      const vazao = medida ? ev.saidas.length / Math.max(janela, 1) : VAZAO_REFERENCIA;
      const espera = (f.na_fila || 0) / Math.max(vazao, 0.5);
      $('#av-fila').innerHTML = `${fmtNum(f.na_fila || 0)}<small> na fila</small>`;
      $('#av-fila-stats').innerHTML = [
        ['Entraram', fmtNum(f.entradas || 0)], ['Atendidos', fmtNum(f.saidas || 0)],
        ['Atendidos por min', fmtNum(vazao, 1)], ['Espera estimada', `${fmtNum(espera, 1)} min ${espera > C.metaChurrasqueira_min ? '<span class="tag critico">▲ meta 2,5</span>' : ''}`],
      ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
      $('#av-fila-nota').textContent = medida
        ? 'Espera ≈ pessoas na fila ÷ pessoas atendidas por minuto nos últimos 5 minutos (lei de Little).'
        : `Ainda há poucas saídas para medir o ritmo; usando o ritmo normal de ${fmtNum(VAZAO_REFERENCIA, 0)} atendidos por minuto.`;
    }
    if (ev.ultimaMsg) $('#av-ultima').textContent = 'última às ' + fmtHora(segDoDia(ev.ultimaMsg), true) + (ev.online === false ? ' · ESP32 offline' : '');
    $('#av-log').innerHTML = ev.log.length
      ? '<table class="t"><tbody>' + ev.log.map((l) => `<tr><td style="width:76px">${fmtHora(segDoDia(l.t), true)}</td><td>${esc(l.texto)}</td></tr>`).join('') + '</tbody></table>'
      : '<div class="vazio">Nada recebido ainda.</div>';
  }

  function desenharCuba(c) {
    const el = c.el, s = c.s;
    if (!el) return;
    if (s) {
      const ausente = s.presente === 0;
      const pct = ausente ? 0 : Math.max(0, Math.min(100, s.pct != null ? s.pct : Math.round((100 * (s.comida || 0)) / (s.cap || 4000))));
      el.querySelector('.nome').textContent = `Cuba ${c.id}: ${s.nome || 'sem nome'}`;
      const hora = el.querySelector('.hora');
      hora.textContent = fmtHora(segDoDia(c.t), true);
      hora.title = 'Última atualização da cuba';
      const aviso = ausente ? '' : pct < 5 ? '<span class="tag critico">▲ vazia</span>' : pct < 25 ? '<span class="tag atencao">! repor</span>' : '';
      el.querySelector('.comida').innerHTML = (ausente ? 'sem cuba' : fmtKg(s.comida || 0)) + '<small> de comida</small>' + aviso;
      const med = el.querySelector('.medidor');
      med.className = 'medidor ' + (ausente ? 'ausente' : pct < 5 ? 'critico' : pct < 25 ? 'atencao' : '');
      med.style.height = '12px';
      med.firstElementChild.style.width = pct + '%';
      el.querySelector('.stats').innerHTML = [
        ['Porções', fmtNum(s.porcoes || 0)],
        ['Servido', fmtKg(s.servido || 0)],
        ['Reposições', fmtNum(s.repos || 0)],
        ['Na balança', fmtKg(s.peso || 0)],
      ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
    }
    if (c.ultimo) {
      const u = el.querySelector('.ultimo');
      u.innerHTML = `<b>${fmtHora(segDoDia(c.ultimo.t), true)}</b> · ${esc(c.ultimo.texto)}`;
      if (c.flash) { u.classList.remove('flash'); void u.offsetWidth; u.classList.add('flash'); c.flash = false; }
    }
    desenharHistorico(c);
  }

  function desenharHistorico(c) {
    const el = c.el.querySelector('.g-peso');
    const W = Math.max(220, el.clientWidth || 400), H = 104, m = { e: 34, d: 10, c: 8, b: 20 };
    const iw = W - m.e - m.d, ih = H - m.c - m.b, agora = Date.now(), ini = agora - JANELA_GRAFICO;
    const pts = c.historico.filter((h) => h.t >= ini && h.comida != null);
    const cap = (c.s && c.s.cap) || 4000;
    const yMax = Math.max(1000, Math.ceil(Math.max(cap, ...pts.map((p) => p.comida)) / 1000) * 1000); // kg inteiros
    const passo = yMax > 6000 ? 2000 : 1000;
    const x = (t) => m.e + ((t - ini) / JANELA_GRAFICO) * iw, y = (v) => m.c + ih - (Math.max(0, v) / yMax) * ih;
    const nome = (c.s && c.s.nome) || 'Cuba ' + c.id;
    let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nome)}: comida na cuba nos últimos 3 minutos">`;
    for (let v = 0; v <= yMax; v += passo) {
      s += `<line x1="${m.e}" x2="${W - m.d}" y1="${y(v)}" y2="${y(v)}" class="${v ? 'grade' : 'eixo'}"/><text x="${m.e - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${fmtNum(v / 1000, 0)}</text>`;
    }
    for (const [rot, dt] of [['−3 min', 180000], ['−2 min', 120000], ['−1 min', 60000], ['agora', 0]]) s += `<text x="${x(agora - dt)}" y="${H - 5}" class="tick" text-anchor="middle">${rot}</text>`;
    if (pts.length) {
      const serie = c.id <= 3 ? 's' + c.id : '';
      const cor = serie ? '' : ' style="stroke:var(--cinza);fill:var(--cinza)"';
      let d = '';
      pts.forEach((p, k) => { const px = x(p.t), py = y(p.presente === 0 ? 0 : p.comida); d += k ? `H${px.toFixed(1)}V${py.toFixed(1)}` : `M${px.toFixed(1)},${py.toFixed(1)}`; });
      const ult = pts[pts.length - 1];
      d += `H${x(agora).toFixed(1)}`;
      s += `<path d="${d}" class="serie ${serie}"${cor}/><circle cx="${x(agora)}" cy="${y(ult.presente === 0 ? 0 : ult.comida)}" r="4" class="ponto ${serie}"${cor}/>`;
    }
    el.innerHTML = s + '</svg>';
  }

  /* ---------- "ESP32" de mentira no navegador, para testar sem o Wokwi ---------- */
  function alternarSimulador() {
    if (simulador) {
      clearInterval(simulador);
      simulador = null;
      $('#av-teste').textContent = 'Simular um ESP32 aqui';
      return;
    }
    if (!cliente) conectar();
    const R = BV.Aleatorio.criar(Date.now() % 100000);
    // ritmo = chance de alguém se servir a cada segundo; a abobrinha quase não sai
    const cubas = [
      { id: 1, nome: 'Arroz branco (teste)', comida: 3200, ritmo: 0.3, g: 110 },
      { id: 2, nome: 'Feijão carioca (teste)', comida: 2900, ritmo: 0.2, g: 120 },
      { id: 3, nome: 'Abobrinha refogada (teste)', comida: 2600, ritmo: 0.04, g: 60 },
    ].map((c) => Object.assign(c, { cap: 4000, porcoes: 0, servido: 0, repos: 0 }));
    const s = { seq: 0, entradas: 0, saidas: 0 };
    const pub = (rel, obj, reter) => cliente && cliente.connected && cliente.publish(base + '/' + rel, typeof obj === 'string' ? obj : JSON.stringify(obj), { retain: !!reter });
    $('#av-teste').textContent = 'Parar o ESP32 de teste';
    simulador = setInterval(() => {
      const temp = 71.5 + R.normal(0, 0.3);
      for (const c of cubas) {
        if (c.comida < 0.25 * c.cap && R.chance(0.25)) {
          const add = c.cap - c.comida;
          c.comida += add; c.repos++;
          pub(`cuba/${c.id}/evento`, { tipo: 'completar', g: Math.round(add), nivel: Math.round(c.comida + 1000), comida: Math.round(c.comida), seq: ++s.seq });
        } else if (R.chance(c.ritmo)) {
          const g = Math.round(R.lognormal(c.g, 0.35));
          if (g < c.comida) {
            c.comida -= g; c.porcoes++; c.servido += g;
            pub(`cuba/${c.id}/evento`, { tipo: 'porcao', g, nivel: Math.round(c.comida + 1000), comida: Math.round(c.comida), seq: ++s.seq });
          }
        }
        pub(`cuba/${c.id}/status`, { id: c.id, nome: c.nome, peso: Math.round(c.comida + 1000), comida: Math.round(c.comida), cap: c.cap, pct: Math.round((100 * c.comida) / c.cap), temp, porcoes: c.porcoes, servido: c.servido, repos: c.repos, presente: 1 }, true);
      }
      if (R.chance(0.35)) { s.entradas++; pub('fila/churrasqueira/evento', { tipo: 'entrada', seq: ++s.seq }); }
      if (s.entradas > s.saidas && R.chance(0.3)) { s.saidas++; pub('fila/churrasqueira/evento', { tipo: 'saida', seq: ++s.seq }); }
      pub('fila/churrasqueira', { entradas: s.entradas, saidas: s.saidas, na_fila: s.entradas - s.saidas }, true);
    }, 1000);
  }

  BV.AoVivo = { montar, mostrar: desenhar, TOPICO_PADRAO };
})();

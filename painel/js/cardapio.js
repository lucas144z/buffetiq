/*
 * Dados fixos do restaurante: horários, cardápio do dia, praças dos garçons e cenários.
 *
 * O que vem da live de abertura (24/11/2026):
 *   - casa abre 11h30 e o serviço vai até 15h30; pico das 12h10 às 13h20
 *   - ~600 clientes por dia de segunda a sexta; 450 lugares; R$ 119 o quilo
 *   - 4 churrasqueiros no pico, 3 atendendo o cliente e 1 cuidando da grelha
 *   - 3 balanças, com 1 ou 2 operadores conforme o movimento
 *   - 8 garçons: 4 no salão superior e 4 no principal + inferior; cada um tem a sua praça
 *   - fila da churrasqueira medida em 4 min; bom seria 2,5 min
 *   - a fila da entrada que chega à escada faz o cliente desistir
 *   - cardápio do dia: seg virado à paulista, ter árabe, qua feijoada, qui italiano, sex frutos do mar
 *   - a cuba usada é a GN 1/1 ("cuba número 1, a inteira")
 *
 * O que é suposição nossa (trocar pelos números reais do restaurante):
 *   - custo por kg de cada item, quanto cada cliente costuma pegar e o tamanho de cada cuba
 */
(function () {
  'use strict';
  const BV = (globalThis.BV = globalThis.BV || {});

  function hm(texto) {
    const [h, m] = texto.split(':').map(Number);
    return h * 3600 + m * 60;
  }
  function fmtHora(seg, comSegundos) {
    seg = Math.round(seg);
    const h = Math.floor(seg / 3600), m = Math.floor((seg % 3600) / 60), s = seg % 60;
    const base = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    return comSegundos ? base + ':' + String(s).padStart(2, '0') : base;
  }
  function fmtNum(v, casas = 0) {
    return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }
  function fmtMin(minutos) {
    if (minutos == null || !isFinite(minutos)) return '–';
    return fmtNum(minutos, 1) + ' min';
  }
  function fmtReais(v) {
    return 'R$ ' + fmtNum(v, v >= 1000 ? 0 : 2);
  }
  function fmtKg(g) {
    return fmtNum(g / 1000, g >= 10000 ? 1 : 2) + ' kg';
  }

  const CONFIG = {
    precoKg: 119,
    abertura: hm('11:30'),
    fechamento: hm('15:30'),
    ultimaChegada: hm('15:10'),
    inicioSim: hm('11:00'),
    fimSim: hm('15:45'),
    picoInicio: hm('12:10'),
    picoFim: hm('13:20'),
    clientesPrevistos: 600,
    metaChurrasqueira_min: 2.5,
    metaPrimeiroPedido_min: 4, // sugestão nossa, a validar com o restaurante
    filaNaEscada_pessoas: 12, // a partir daqui a fila chega à escada (live, 29:29)
    custoCarneKg: 62, // média dos ~10 cortes da churrasqueira (exemplo)
    custoMolhoKg: 15,
    churrasqueirosNoBalcao: 3,
    servicoChurrasqueira_s: 30, // tempo médio para servir um cliente (suposição)
  };

  /* Curva de chegadas (pessoas por minuto na porta). Integra ~630 pessoas; ~4% desistem na porta. */
  const CURVA_CHEGADAS = [
    ['11:30', 0.8], ['11:45', 1.6], ['12:00', 3.2], ['12:10', 5.2], ['12:25', 6.0],
    ['12:45', 6.0], ['13:05', 5.0], ['13:20', 3.6], ['13:40', 2.2], ['14:00', 1.5],
    ['14:30', 0.9], ['15:00', 0.4], ['15:10', 0.0],
  ].map(([h, v]) => [hm(h), v * 0.98]);

  /* cat: 'salada' (saladas e frios) ou 'quente' (pratos quentes e guarnições)
     prob: fração dos clientes que pega o item; g: porção média (gramas)
     cap: comida numa cuba cheia (g); custo: R$/kg (exemplo); tara: cuba vazia (g); pegador: utensílio (g) */
  const BASE = [
    { id: 'folhas', nome: 'Folhas verdes', cat: 'salada', prob: 0.55, g: 30, cap: 1400, custo: 22, tara: 980, pegador: 140 },
    { id: 'tomate', nome: 'Tomate e cebola', cat: 'salada', prob: 0.45, g: 45, cap: 2600, custo: 9, tara: 980, pegador: 120 },
    { id: 'palmito', nome: 'Palmito', cat: 'salada', prob: 0.25, g: 40, cap: 2200, custo: 48, tara: 980, pegador: 120 },
    { id: 'maionese', nome: 'Salada de maionese', cat: 'salada', prob: 0.30, g: 80, cap: 3600, custo: 14, tara: 1000, pegador: 180 },
    { id: 'raladas', nome: 'Cenoura e beterraba', cat: 'salada', prob: 0.30, g: 40, cap: 2400, custo: 7, tara: 980, pegador: 140 },
    { id: 'graodebico', nome: 'Grão-de-bico', cat: 'salada', prob: 0.15, g: 50, cap: 2600, custo: 16, tara: 980, pegador: 170 },
    { id: 'queijos', nome: 'Queijos', cat: 'salada', prob: 0.22, g: 35, cap: 1600, custo: 60, tara: 980, pegador: 120 },
    { id: 'grelhados', nome: 'Legumes grelhados', cat: 'salada', prob: 0.20, g: 50, cap: 2400, custo: 18, tara: 980, pegador: 140 },
    { id: 'arroz', nome: 'Arroz branco', cat: 'quente', prob: 0.70, g: 110, cap: 4600, custo: 6, tara: 1250, pegador: 200 },
    { id: 'feijao', nome: 'Feijão carioca', cat: 'quente', prob: 0.50, g: 110, cap: 5200, custo: 8, tara: 1250, pegador: 210 },
    { id: 'farofa', nome: 'Farofa', cat: 'quente', prob: 0.35, g: 30, cap: 2000, custo: 12, tara: 1000, pegador: 150 },
    { id: 'batata', nome: 'Batata frita', cat: 'quente', prob: 0.40, g: 80, cap: 2800, custo: 15, tara: 1000, pegador: 140 },
    { id: 'mandioca', nome: 'Mandioca', cat: 'quente', prob: 0.20, g: 80, cap: 3400, custo: 9, tara: 1000, pegador: 150 },
    { id: 'vapor', nome: 'Legumes no vapor', cat: 'quente', prob: 0.25, g: 60, cap: 3000, custo: 11, tara: 1000, pegador: 140 },
    { id: 'abobrinha', nome: 'Abobrinha refogada', cat: 'quente', prob: 0.12, g: 60, cap: 3000, custo: 10, tara: 1000, pegador: 150 },
  ];

  const DIAS = {
    segunda: { nome: 'Segunda-feira', tema: 'Virado à paulista', pratos: [
      { id: 'virado', nome: 'Virado de feijão', prob: 0.30, g: 120, cap: 4800, custo: 12 },
      { id: 'bisteca', nome: 'Bisteca suína', prob: 0.25, g: 120, cap: 4200, custo: 28 },
      { id: 'couve', nome: 'Couve refogada', prob: 0.30, g: 40, cap: 2000, custo: 14 },
    ] },
    terca: { nome: 'Terça-feira', tema: 'Comida árabe', pratos: [
      { id: 'kibe', nome: 'Kibe assado', prob: 0.28, g: 110, cap: 4200, custo: 26 },
      { id: 'lentilha', nome: 'Arroz com lentilha', prob: 0.25, g: 100, cap: 4600, custo: 10 },
      { id: 'homus', nome: 'Homus', prob: 0.20, g: 50, cap: 2600, custo: 20 },
    ] },
    quarta: { nome: 'Quarta-feira', tema: 'Feijoada', pratos: [
      { id: 'feijoada', nome: 'Feijoada', prob: 0.55, g: 180, cap: 6000, custo: 24 },
      { id: 'couve', nome: 'Couve refogada', prob: 0.40, g: 40, cap: 2000, custo: 14 },
      { id: 'torresmo', nome: 'Torresmo', prob: 0.30, g: 40, cap: 2000, custo: 30 },
    ] },
    quinta: { nome: 'Quinta-feira', tema: 'Dia italiano', pratos: [
      { id: 'lasanha', nome: 'Lasanha à bolonhesa', prob: 0.30, g: 150, cap: 5000, custo: 22 },
      { id: 'risoto', nome: 'Risoto de funghi', prob: 0.22, g: 120, cap: 4200, custo: 30 },
      { id: 'nhoque', nome: 'Nhoque ao sugo', prob: 0.18, g: 130, cap: 4200, custo: 16 },
    ] },
    sexta: { nome: 'Sexta-feira', tema: 'Frutos do mar e mexicano', pratos: [
      { id: 'paella', nome: 'Paella', prob: 0.25, g: 140, cap: 5000, custo: 45 },
      { id: 'bacalhau', nome: 'Bacalhau à Gomes de Sá', prob: 0.18, g: 120, cap: 4500, custo: 70 },
      { id: 'chili', nome: 'Chili com carne', prob: 0.15, g: 110, cap: 4200, custo: 26 },
    ] },
  };

  /* 8 praças, uma por garçom: 4 no salão superior, 2 no principal e 2 no inferior (450 lugares) */
  const PRACAS = [
    { id: 'S1', salao: 'Superior', lugares: 48 },
    { id: 'S2', salao: 'Superior', lugares: 48 },
    { id: 'S3', salao: 'Superior', lugares: 48 },
    { id: 'S4', salao: 'Superior', lugares: 48 },
    { id: 'P1', salao: 'Principal', lugares: 75 },
    { id: 'P2', salao: 'Principal', lugares: 75 },
    { id: 'I1', salao: 'Inferior', lugares: 54 },
    { id: 'I2', salao: 'Inferior', lugares: 54 },
  ];

  /* Os três problemas escondidos no dia simulado. O painel não sabe deles: tem que descobrir pelos sensores. */
  const CENARIOS = {
    problemas: {
      nome: 'Dia com 3 problemas escondidos',
      churrasqueiroFora: { inicio: hm('12:27'), fim: hm('12:41') }, // 1 dos 3 sai do balcão (ex.: buscar carne)
      pratoEncalhado: 'abobrinha', // quase ninguém pega
      pracaLenta: 'S4', // garçom demora para chegar à mesa
    },
    normal: {
      nome: 'Dia normal (sem problemas)',
      churrasqueiroFora: null,
      pratoEncalhado: null,
      pracaLenta: null,
    },
  };

  function cardapioDoDia(dia, cenario) {
    const d = DIAS[dia] || DIAS.quinta;
    const itens = BASE.map((x) => Object.assign({}, x));
    for (const p of d.pratos) itens.push(Object.assign({ cat: 'quente', tara: 1250, pegador: 190, doDia: true }, p));
    itens.forEach((it, i) => {
      it.cuba = i + 1;
      it.probReal = it.prob;
      if (cenario && cenario.pratoEncalhado === it.id) it.probReal = it.prob * 0.1;
    });
    return itens;
  }

  BV.Cardapio = {
    CONFIG, CURVA_CHEGADAS, BASE, DIAS, PRACAS, CENARIOS,
    cardapioDoDia, hm, fmtHora, fmtNum, fmtMin, fmtReais, fmtKg,
  };
})();

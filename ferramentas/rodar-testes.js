/*
 * Roda os testes de "resposta conhecida" no terminal (precisa só do Node.js):
 *   node ferramentas/rodar-testes.js            → dia padrão (semente 507) + 20 dias aleatórios de cada cenário
 *   node ferramentas/rodar-testes.js 507 -v     → só a semente 507, mostrando cada critério
 * Os mesmos testes rodam no navegador em painel/testes.html.
 */
const path = require('path');
const js = path.join(__dirname, '..', 'painel', 'js');
for (const f of ['aleatorio', 'cardapio', 'detector', 'simulador', 'indicadores', 'validacao']) require(path.join(js, f + '.js'));
const BV = globalThis.BV;

const args = process.argv.slice(2);
const detalhar = args.includes('-v');
const sementes = args.filter((a) => /^\d+$/.test(a)).map(Number);

function rodar(semente, cenario) {
  const t0 = Date.now();
  const sim = BV.Simulador.simularDia({ semente, cenario, dia: 'quinta' });
  const ind = BV.Indicadores.calcular(sim);
  const v = BV.Validacao.comparar(sim, ind);
  const criterios = BV.Validacao.avaliar(v);
  return { semente, cenario, ms: Date.now() - t0, v, criterios, passou: criterios.every((c) => c.passou) };
}

const lista = sementes.length ? sementes : [507];
const resultados = [];
for (const s of lista) for (const c of ['problemas', 'normal']) resultados.push(rodar(s, c));
if (!sementes.length) {
  for (let k = 1; k <= 20; k++) for (const c of ['problemas', 'normal']) resultados.push(rodar(1000 + k * 37, c));
}

let falhas = 0;
for (const r of resultados) {
  const reprov = r.criterios.filter((c) => !c.passou);
  falhas += reprov.length ? 1 : 0;
  const v = r.v;
  console.log(`${r.passou ? 'OK   ' : 'FALHA'} semente ${String(r.semente).padEnd(5)} ${r.cenario.padEnd(9)} ${String(r.ms).padStart(4)} ms | churrasqueira pico ${v.churras.picoEst.toFixed(1)} (real ${v.churras.picoReal.toFixed(1)}) | gramas ${(v.detector.erroGramas * 100).toFixed(1)}% | desist ${v.desistencias.est}/${v.desistencias.real} | carne ${(v.mix.erroCarne * 100).toFixed(1)}%`);
  if (detalhar || reprov.length) for (const c of detalhar ? r.criterios : reprov) console.log(`        ${c.passou ? '✓' : '✗'} ${c.nome}: ${c.detalhe}`);
}
const ordenar = (a) => a.slice().sort((x, y) => x - y);
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
const relPico = ordenar(resultados.filter((r) => r.v.churras.picoReal > 1).map((r) => Math.abs(r.v.churras.picoEst / r.v.churras.picoReal - 1)));
const erroG = ordenar(resultados.map((r) => Math.abs(r.v.detector.erroGramas)));
const erroD = ordenar(resultados.map((r) => Math.abs(r.v.desistencias.est - r.v.desistencias.real)));
const erroC = ordenar(resultados.map((r) => Math.abs(r.v.mix.erroCarne)));
const p1 = resultados.filter((r) => r.cenario === 'problemas' && r.v.churras.realPassouDaMeta);
console.log('\nResumo de todos os dias:');
console.log(`  pico da churrasqueira: erro mediano ${(pct(relPico, 0.5) * 100).toFixed(0)}%; em 90% dos dias, abaixo de ${(pct(relPico, 0.9) * 100).toFixed(0)}%`);
console.log(`  gramas servidos: erro mediano ${(pct(erroG, 0.5) * 100).toFixed(1)}%; pior dia ${(erroG[erroG.length - 1] * 100).toFixed(1)}%`);
console.log(`  desistências: erro mediano de ${pct(erroD, 0.5)} pessoa(s); pior dia ${erroD[erroD.length - 1]}`);
console.log(`  carne (balanço de massa): erro mediano ${(pct(erroC, 0.5) * 100).toFixed(1)}%; pior dia ${(erroC[erroC.length - 1] * 100).toFixed(1)}%`);
console.log(`  problema 1 (falta de churrasqueiro): causa achada em ${p1.filter((r) => r.v.problemas.churrasqueira.achado).length} de ${p1.length} dias em que a fila passou da meta`);
const comProb = resultados.filter((r) => r.cenario === 'problemas'), normais = resultados.filter((r) => r.cenario === 'normal');
console.log(`  problema 2 (praça lenta): achado em ${comProb.filter((r) => r.v.problemas.praca.achado === r.v.problemas.praca.escondido).length} de ${comProb.length} dias`);
console.log(`  problema 3 (prato encalhado): achado em ${comProb.filter((r) => r.v.problemas.encalhado.achado === r.v.problemas.encalhado.escondido).length} de ${comProb.length} dias`);
console.log(`  dias normais com problema inventado: ${normais.filter((r) => r.v.problemas.praca.achado || r.v.problemas.encalhado.achado || r.v.problemas.churrasqueira.achado).length} de ${normais.length}`);
console.log(`  reposições: contagem exata em ${resultados.reduce((s, r) => s + r.v.detector.cubasComReposicaoCerta, 0)} de ${resultados.reduce((s, r) => s + r.v.cubas.length, 0)} cubas-dia`);
console.log(`  porções fantasmas (detectadas sem ninguém se servir): ${resultados.reduce((s, r) => s + r.v.detector.falsosPositivos, 0)} em ${resultados.reduce((s, r) => s + r.v.detector.porcoesDetectadas, 0)}`);
console.log(`\n${resultados.length - falhas} de ${resultados.length} dias passaram em todos os critérios.`);
process.exitCode = falhas ? 1 : 0;

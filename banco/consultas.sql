-- Consultas de cada indicador do painel (PostgreSQL). No piloto, o Grafana roda estas consultas.
-- Troque a data em cada uma (ou use a variável de data do Grafana).

-- 1) Reposições por item (o indicador que o restaurante pediu: "quantas vezes a cuba foi reposta")
SELECT item,
       count(*) FILTER (WHERE tipo IN ('troca', 'completar'))      AS reposicoes,
       sum(gramas) FILTER (WHERE tipo = 'porcao') / 1000.0         AS kg_servidos,
       count(*) FILTER (WHERE tipo = 'porcao')                     AS porcoes_detectadas
FROM eventos_cuba
WHERE hora::date = DATE '2026-11-26'
GROUP BY item
ORDER BY reposicoes DESC;

-- 2) Prato encalhado: gramas por cliente hoje x média das últimas 4 semanas no mesmo dia da semana
WITH clientes AS (
    SELECT balanca::date AS dia, count(*) AS n FROM jornada_comanda GROUP BY 1
), por_dia AS (
    SELECT e.hora::date AS dia, e.item, sum(e.gramas)::numeric / c.n AS g_por_cliente
    FROM eventos_cuba e JOIN clientes c ON c.dia = e.hora::date
    WHERE e.tipo = 'porcao'
    GROUP BY 1, 2, c.n
)
SELECT hoje.item, round(hoje.g_por_cliente, 1) AS hoje, round(avg(hist.g_por_cliente), 1) AS normal,
       round(100 * hoje.g_por_cliente / nullif(avg(hist.g_por_cliente), 0)) AS pct_do_normal
FROM por_dia hoje
JOIN por_dia hist ON hist.item = hoje.item
                 AND hist.dia BETWEEN hoje.dia - 28 AND hoje.dia - 7
                 AND extract(dow FROM hist.dia) = extract(dow FROM hoje.dia)
WHERE hoje.dia = DATE '2026-11-26'
GROUP BY hoje.item, hoje.g_por_cliente
HAVING hoje.g_por_cliente < 0.4 * avg(hist.g_por_cliente);   -- saiu menos de 40% do normal

-- 3) Espera na churrasqueira: minutos acima da meta de 2,5 min e pico do dia
SELECT count(*) FILTER (WHERE espera_est_min > 2.5) AS minutos_acima_da_meta,
       max(espera_est_min)                            AS pico_min,
       (array_agg(hora ORDER BY espera_est_min DESC))[1] AS hora_do_pico
FROM fila
WHERE zona = 'churrasqueira' AND hora::date = DATE '2026-11-26';

-- 4) Falta gente no balcão? Com fila formada (5+ pessoas), o ritmo deveria ficar perto de 6 por minuto
SELECT hora, pessoas, atendidos_por_min, espera_est_min
FROM fila
WHERE zona = 'churrasqueira' AND hora::date = DATE '2026-11-26'
  AND pessoas >= 5 AND atendidos_por_min < 0.7 * 6
ORDER BY hora;

-- 5) Jornada do cliente: entrada → balança, por faixa de 15 minutos
SELECT date_bin('15 minutes', balanca, TIMESTAMP '2026-11-26 00:00') AS faixa,
       count(*) AS clientes,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM balanca - entrada) / 60) AS mediana_min
FROM jornada_comanda
WHERE balanca::date = DATE '2026-11-26' AND entrada IS NOT NULL
GROUP BY 1 ORDER BY 1;

-- 6) Atendimento por praça: balança → 1º pedido
SELECT praca,
       count(*) AS comandas,
       round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM primeiro_pedido - balanca) / 60)::numeric, 1) AS mediana_min,
       round(100.0 * avg((primeiro_pedido - balanca > interval '4 minutes')::int), 0) AS pct_acima_4min
FROM jornada_comanda
WHERE balanca::date = DATE '2026-11-26' AND primeiro_pedido IS NOT NULL
GROUP BY praca ORDER BY mediana_min DESC;

-- 7) Mix do prato e CMV (balanço de massa: carne ≈ peso dos pratos − o que saiu das cubas)
WITH pratos AS (
    SELECT sum(peso_g) AS g, sum(valor) AS receita, count(*) AS n
    FROM jornada_comanda WHERE balanca::date = DATE '2026-11-26'
), cubas AS (
    SELECT sum(e.gramas) AS g, sum(e.gramas / 1000.0 * c.custo_kg) AS custo
    FROM eventos_cuba e
    JOIN cardapio_dia c ON c.data = e.hora::date AND c.cuba = e.cuba
    WHERE e.tipo = 'porcao' AND e.hora::date = DATE '2026-11-26'
)
SELECT pratos.n                                             AS clientes,
       round((pratos.g - cubas.g) / pratos.n)               AS carne_g_por_cliente,
       round(100.0 * (pratos.g - cubas.g) / pratos.g, 1)    AS carne_pct_do_peso,
       round(100.0 * (cubas.custo + (pratos.g - cubas.g) / 1000.0 * 62) / pratos.receita, 1) AS cmv_pct  -- 62 = R$/kg médio da carne
FROM pratos, cubas;

-- 8) Desistências: passagens pela porta sem comanda lida em até 20 s, em minutos com fila na entrada
SELECT count(*) AS desistencias
FROM passagens_porta p
WHERE p.hora::date = DATE '2026-11-26'
  AND NOT EXISTS (SELECT 1 FROM jornada_comanda j WHERE j.entrada BETWEEN p.hora AND p.hora + interval '20 seconds')
  AND EXISTS (SELECT 1 FROM fila f WHERE f.zona = 'entrada' AND f.pessoas >= 4
              AND f.hora BETWEEN p.hora - interval '1 minute' AND p.hora + interval '1 minute');
-- (versão simplificada: o painel faz o pareamento 1 para 1, para que duas pessoas não "usem" a mesma comanda)

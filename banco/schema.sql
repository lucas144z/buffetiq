-- Banco de dados do piloto (PostgreSQL 14+)
-- As mesmas 4 tabelas que o painel mostra na aba "Dados" (e que dá para importar a partir dos CSV).
-- Um mini PC no restaurante roda o Mosquitto (MQTT), este banco e o Grafana.

CREATE TABLE IF NOT EXISTS cardapio_dia (
    data        date         NOT NULL,
    cuba        smallint     NOT NULL,            -- posição no buffet
    item        text         NOT NULL,
    categoria   text         NOT NULL CHECK (categoria IN ('salada', 'quente')),
    custo_kg    numeric(8,2) NOT NULL,            -- da ficha técnica / planilha de compras
    PRIMARY KEY (data, cuba)
);

-- Um registro por evento detectado pelo ESP32 de cada cuba (o firmware só manda eventos, não o peso bruto)
CREATE TABLE IF NOT EXISTS eventos_cuba (
    id          bigserial    PRIMARY KEY,
    cuba        smallint     NOT NULL,
    item        text         NOT NULL,
    hora        timestamp    NOT NULL,
    tipo        text         NOT NULL CHECK (tipo IN ('montagem','porcao','completar','troca','retirada','retirada_parcial','correcao','ajuste')),
    gramas      integer      NOT NULL,            -- porção: g servidos; troca/completar: g colocados; retirada: g que voltaram
    comida_g    integer                           -- comida que ficou na cuba depois do evento
);
CREATE INDEX IF NOT EXISTS eventos_cuba_hora ON eventos_cuba (hora);

-- Um registro por minuto e por fila, calculado a partir das câmeras (ou dos sensores ToF)
CREATE TABLE IF NOT EXISTS fila (
    zona               text        NOT NULL CHECK (zona IN ('entrada', 'churrasqueira')),
    hora               timestamp   NOT NULL,
    pessoas            numeric(5,1) NOT NULL,     -- média das contagens dos últimos 2 min
    atendidos_por_min  numeric(5,2) NOT NULL,     -- saídas pela linha virtual, últimos 4 min
    espera_est_min     numeric(5,2) NOT NULL,     -- lei de Little: pessoas ÷ atendidos por minuto
    PRIMARY KEY (zona, hora)
);

-- Uma linha por comanda: leitor da recepção + dados lidos do Softcom (somente leitura)
CREATE TABLE IF NOT EXISTS jornada_comanda (
    comanda          integer     NOT NULL,        -- número de 4 dígitos do cartão (se repete em outros dias)
    entrada          timestamp,                   -- leitor de código de barras da recepcionista
    balanca          timestamp   NOT NULL,        -- Softcom
    peso_g           integer     NOT NULL,        -- Softcom
    valor            numeric(8,2) NOT NULL,       -- Softcom
    praca            text,                        -- praça do garçom que lançou o 1º pedido
    primeiro_pedido  timestamp,                   -- Softcom
    pagamento        timestamp,                   -- Softcom
    PRIMARY KEY (comanda, balanca)
);
CREATE INDEX IF NOT EXISTS jornada_comanda_balanca ON jornada_comanda (balanca);

-- Passagens pela porta (câmera da entrada), para medir quem desiste ao ver a fila
CREATE TABLE IF NOT EXISTS passagens_porta (
    hora   timestamp NOT NULL
);
CREATE INDEX IF NOT EXISTS passagens_porta_hora ON passagens_porta (hora);

-- Importar os CSV baixados na aba "Dados" do painel (psql):
-- \copy cardapio_dia    FROM 'cardapio_dia_2026-11-26_semente507.csv'    CSV HEADER
-- \copy eventos_cuba (cuba,item,hora,tipo,gramas,comida_g) FROM 'eventos_cuba_2026-11-26_semente507.csv' CSV HEADER
-- \copy fila            FROM 'fila_2026-11-26_semente507.csv'            CSV HEADER
-- \copy jornada_comanda FROM 'jornada_comanda_2026-11-26_semente507.csv' CSV HEADER

"""Grava num banco SQLite os eventos que a ESP32 do BuffetIQ publica no MQTT.

Adaptado do consumer.py do Renato (repositório hackathon-fmu-catraca): a mesma ideia
(paho-mqtt + uma conexão SQLite por mensagem), com os tópicos e campos do BuffetIQ.
As tabelas seguem o banco/schema.sql, numa versão simples em SQLite para o protótipo.

Uso (na pasta do projeto):
  pip install -r banco/requirements.txt
  python banco/gravar_eventos.py             fica escutando e gravando (Ctrl+C para parar)
  python banco/gravar_eventos.py --resumo    mostra o que já foi gravado

Configuração opcional: MQTT_SERVIDOR, MQTT_PORTA, MQTT_TOPICO e BANCO (caminho do .db).
"""

from __future__ import annotations

import json
import os
import sqlite3
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path

import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion

SERVIDOR = os.getenv("MQTT_SERVIDOR", "broker.hivemq.com")
PORTA = int(os.getenv("MQTT_PORTA", "1883"))
TOPICO = os.getenv("MQTT_TOPICO", "bovinus-fmu26/demo-x9k4").strip("/")  # o mesmo do sketch e do painel
BANCO = os.getenv("BANCO", str(Path(__file__).with_name("buffetiq.db")))
LEITURA_A_CADA_S = 30  # grava a leitura de status de cada cuba no máximo a cada 30 s

TIPOS_CUBA = {"montagem", "porcao", "completar", "troca", "retirada", "retirada_parcial", "correcao", "ajuste"}
nomes: dict[int, str] = {}           # nome do prato de cada cuba, vindo das mensagens de status
ultima_leitura: dict[int, float] = {}


def conectar() -> sqlite3.Connection:
    return sqlite3.connect(BANCO, timeout=10)


def criar_tabelas() -> None:
    with conectar() as c:
        c.executescript(
            """
            CREATE TABLE IF NOT EXISTS eventos_cuba (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                hora      TEXT    NOT NULL,
                cuba      INTEGER NOT NULL,
                item      TEXT    NOT NULL,
                tipo      TEXT    NOT NULL,
                gramas    INTEGER NOT NULL,  -- porção: g servidos; completar/troca: g colocados; correção: negativo
                comida_g  INTEGER,           -- comida que ficou na cuba depois do evento
                seq       INTEGER
            );
            CREATE TABLE IF NOT EXISTS eventos_fila (
                id    INTEGER PRIMARY KEY AUTOINCREMENT,
                hora  TEXT NOT NULL,
                zona  TEXT NOT NULL,
                tipo  TEXT NOT NULL,         -- entrada ou saida
                seq   INTEGER
            );
            CREATE TABLE IF NOT EXISTS leituras_cuba (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                hora        TEXT    NOT NULL,
                cuba        INTEGER NOT NULL,
                item        TEXT    NOT NULL,
                comida_g    INTEGER,
                pct         INTEGER,
                temp_c      REAL,
                porcoes     INTEGER,
                servido_g   INTEGER,
                reposicoes  INTEGER
            );
            CREATE INDEX IF NOT EXISTS eventos_cuba_hora ON eventos_cuba (hora);
            """
        )


def agora() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def inteiro(dados: dict, campo: str) -> int:
    valor = dados.get(campo)
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValueError(f"'{campo}' precisa ser um número")
    return int(round(valor))


def processar(topico: str, carga: bytes, retida: bool) -> str | None:
    """Valida a mensagem, grava no banco e devolve uma linha para mostrar (ou None se não grava)."""
    partes = topico[len(TOPICO) + 1:].split("/")
    texto = carga.decode("utf-8")

    if partes == ["status"]:                                   # "online" / "offline" da ESP32
        return f"ESP32 {texto}" + (" (última situação conhecida)" if retida else "")

    dados = json.loads(texto)
    if not isinstance(dados, dict):
        raise ValueError("o JSON precisa ser um objeto")

    if len(partes) == 3 and partes[0] == "cuba" and partes[2] == "status":
        cuba = int(partes[1])
        nomes[cuba] = str(dados.get("nome") or f"cuba {cuba}")
        if retida:  # mensagem guardada no servidor desde a última vez: serve só para saber o nome do prato
            return None
        if time.monotonic() - ultima_leitura.get(cuba, -1e9) < LEITURA_A_CADA_S:
            return None
        ultima_leitura[cuba] = time.monotonic()
        with conectar() as c:
            c.execute(
                "INSERT INTO leituras_cuba (hora, cuba, item, comida_g, pct, temp_c, porcoes, servido_g, reposicoes)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (agora(), cuba, nomes[cuba], inteiro(dados, "comida"), inteiro(dados, "pct"), float(dados.get("temp", 0)),
                 inteiro(dados, "porcoes"), inteiro(dados, "servido"), inteiro(dados, "repos")),
            )
        return f"leitura  cuba {cuba} ({nomes[cuba]}): {dados.get('comida')} g, {dados.get('temp')} °C"

    if len(partes) == 3 and partes[0] == "cuba" and partes[2] == "evento":
        if retida:
            return None
        cuba = int(partes[1])
        tipo = str(dados.get("tipo"))
        if tipo not in TIPOS_CUBA:
            raise ValueError(f"tipo de evento desconhecido: {tipo}")
        item = nomes.get(cuba, f"cuba {cuba}")
        with conectar() as c:
            c.execute(
                "INSERT INTO eventos_cuba (hora, cuba, item, tipo, gramas, comida_g, seq) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (agora(), cuba, item, tipo, inteiro(dados, "g"), inteiro(dados, "comida"), dados.get("seq")),
            )
        return f"evento   cuba {cuba} ({item}): {tipo} {dados.get('g')} g"

    if len(partes) == 3 and partes[0] == "fila" and partes[2] == "evento":
        if retida:
            return None
        tipo = str(dados.get("tipo"))
        if tipo not in {"entrada", "saida"}:
            raise ValueError(f"tipo de evento da fila desconhecido: {tipo}")
        with conectar() as c:
            c.execute("INSERT INTO eventos_fila (hora, zona, tipo, seq) VALUES (?, ?, ?, ?)",
                      (agora(), partes[1], tipo, dados.get("seq")))
        return f"fila     {partes[1]}: {tipo}"

    return None  # contadores da fila e outros tópicos: o painel usa, o banco não precisa


def ao_conectar(cliente, userdata, flags, codigo, propriedades) -> None:
    if codigo.is_failure:
        print(f"Falha ao conectar no MQTT: {codigo}", file=sys.stderr)
        return
    cliente.subscribe(f"{TOPICO}/#", qos=0)
    print(f"Conectado a {SERVIDOR}:{PORTA}, ouvindo {TOPICO}/#")
    print("Pode mexer nas cubas no Wokwi. Ctrl+C para parar.\n")


def ao_receber(cliente, userdata, msg) -> None:
    try:
        linha = processar(msg.topic, msg.payload, msg.retain)
        if linha:
            print(f"{datetime.now():%H:%M:%S}  {linha}")
    except (ValueError, KeyError, UnicodeDecodeError, json.JSONDecodeError, sqlite3.Error) as erro:
        print(f"Mensagem ignorada ({msg.topic}): {erro}", file=sys.stderr)


def plural(n: int, um: str, varios: str) -> str:
    return f"{n} {um if n == 1 else varios}"


def resumo() -> None:
    criar_tabelas()
    with conectar() as c:
        print(f"Banco: {BANCO}\n")
        print("Cubas (eventos gravados)")
        linhas = c.execute(
            """
            SELECT cuba, item,
                   SUM(tipo = 'porcao') AS porcoes,
                   SUM(CASE WHEN tipo IN ('porcao', 'correcao') THEN gramas ELSE 0 END) AS servido_g,
                   SUM(tipo IN ('completar', 'troca')) AS reposicoes,
                   COUNT(*) AS eventos
            FROM eventos_cuba GROUP BY cuba, item ORDER BY cuba
            """
        ).fetchall()
        if not linhas:
            print("  nenhum evento ainda")
        for cuba, item, porcoes, servido, repos, eventos in linhas:
            media = f"{servido / porcoes:.0f} g por porção" if porcoes else "sem porções"
            print(f"  cuba {cuba} · {item}: {plural(porcoes, 'porção', 'porções')}, {servido} g servidos ({media}), "
                  f"{plural(repos, 'reposição', 'reposições')}, {plural(eventos, 'evento', 'eventos')}")
        fila = dict(c.execute("SELECT tipo, COUNT(*) FROM eventos_fila GROUP BY tipo").fetchall())
        print(f"\nFila da churrasqueira: {plural(fila.get('entrada', 0), 'entrada', 'entradas')}, "
              f"{plural(fila.get('saida', 0), 'saída', 'saídas')}")
        temps = c.execute(
            """
            SELECT cuba, item, temp_c, hora FROM leituras_cuba l
            WHERE id = (SELECT MAX(id) FROM leituras_cuba WHERE cuba = l.cuba) ORDER BY cuba
            """
        ).fetchall()
        if temps:
            print("\nÚltima temperatura gravada")
            for cuba, item, temp, hora in temps:
                print(f"  cuba {cuba} · {item}: {temp:.1f} °C às {hora[11:19]}")


def main() -> None:
    sys.stdout.reconfigure(errors="replace")
    if "--resumo" in sys.argv:
        resumo()
        return
    criar_tabelas()
    print(f"Banco SQLite: {BANCO}")
    cliente = mqtt.Client(CallbackAPIVersion.VERSION2, client_id=f"buffetiq-banco-{uuid.uuid4().hex[:8]}")
    cliente.on_connect = ao_conectar
    cliente.on_message = ao_receber
    try:
        cliente.connect(SERVIDOR, PORTA, keepalive=60)
        cliente.loop_forever()
    except KeyboardInterrupt:
        print("\nParando. Para ver o que foi gravado: python banco/gravar_eventos.py --resumo")
    finally:
        cliente.disconnect()


if __name__ == "__main__":
    main()

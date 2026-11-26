/*
 * BuffetIQ · nó sensor ESP32 (protótipo para o simulador Wokwi)
 * Hackathon Tech FMU 2026.2 · desafio Bovinu's Augusta
 *
 * Um ESP32 cuida de 3 cubas do buffet e da fila da churrasqueira:
 *   1. Lê as 3 células de carga (uma por cuba, com HX711) 10 vezes por segundo.
 *   2. Detecta porções e reposições de cada cuba na hora, com o MESMO algoritmo do painel
 *      (painel/js/detector.js): só compara o peso quando ele fica parado por 2,5 s.
 *   3. Conta quem entra e quem sai da fila da churrasqueira com 2 sensores de distância
 *      (no restaurante: sensores ToF no teto ou a câmera; aqui, HC-SR04).
 *   4. Lê a temperatura do banho-maria (DS18B20).
 *   5. Publica tudo por MQTT. O painel (aba "Ao vivo") recebe por WebSocket.
 *   6. Acende o LED REPOR quando alguma cuba fica com menos de 25% ou a comida esfria.
 *
 * No restaurante ninguém digita nada: o peso muda sozinho quando o cliente se serve.
 * No Wokwi, para testar:
 *   - Clique numa célula de carga e arraste o peso (0 kg = sem cuba; 1 kg = cuba vazia; 5 kg = cheia).
 *     De cima para baixo: cuba 1 (arroz), cuba 2 (feijão), cuba 3 (abobrinha).
 *   - Ou digite no Monitor Serial o número da cuba e o peso:
 *       1+2300   coloca na cuba 1 uma cuba com 1,3 kg de comida     2-150   cliente pegou 150 g da cuba 2
 *       3+2000   reposição de 2 kg na cuba 3                         -150    mesma cuba do último comando
 *       0        zera o peso digitado das 3 cubas                     e / s   alguém entrou / saiu da fila
 */
#include <WiFi.h>
#include <PubSubClient.h>
#include <HX711.h>
#include <OneWire.h>
#include <DallasTemperature.h>

// ===================== configuração =====================
const char* WIFI_REDE = "Wokwi-GUEST";
const char* WIFI_SENHA = "";
const char* MQTT_SERVIDOR = "broker.hivemq.com";
const uint16_t MQTT_PORTA = 1883;
const char* TOPICO = "bovinus-fmu26/demo-x9k4";  // o mesmo tópico da aba "Ao vivo" do painel

struct ConfigCuba {
  int id;
  const char* nome;  // aparece no painel
  int pinoDT;
  int pinoSCK;
};
const int N_CUBAS = 3;
const ConfigCuba CUBAS[N_CUBAS] = {
  {1, "Arroz branco", 19, 18},
  {2, "Feijão carioca", 5, 17},
  {3, "Abobrinha refogada", 16, 4},
};
const float TARA_G = 1000.0;        // cuba vazia + pegador (calibrado uma vez)
const float CAPACIDADE_G = 4000.0;  // comida numa cuba cheia (GN 1/1)
const float PEGADOR_G = 0.0;        // peso do pegador; 0 = desconhecido (no Wokwi não há pegador)
const float ESCALA = 0.42;          // Wokwi (célula de 5 kg): 2100 leituras = 5 kg. No real: calibrar com peso conhecido.

// pinos
const int PINO_ENTRADA_TRIG = 25;
const int PINO_ENTRADA_ECHO = 33;
const int PINO_SAIDA_TRIG = 32;
const int PINO_SAIDA_ECHO = 34;
const int PINO_TEMPERATURA = 15;
const int PINO_LED_REPOR = 13;

// detector de eventos (os mesmos números de painel/js/detector.js)
const float LEITURAS_POR_SEG = 10.0;
const float JANELA_QUIETA_S = 2.5;     // tempo com o peso parado para aceitar a leitura
const float FAIXA_ESTAVEL_G = 8.0;     // variação máxima dentro dessa janela
const float DELTA_MIN_G = 12.0;        // abaixo disso é ruído
const float LIMIAR_PRESENCA_G = 400.0; // abaixo disso não há cuba no lugar
const float PORCAO_MAX_G = 800.0;
const float REPOSICAO_MIN_G = 300.0;
const float JANELA_PEGADOR_S = 60.0;
const int N_JANELA = 25;               // JANELA_QUIETA_S * LEITURAS_POR_SEG

// fila
const float DIST_OCUPADO_CM = 80.0;    // alguém embaixo do sensor
const float DIST_LIVRE_CM = 100.0;     // passou (histerese para não contar duas vezes)

// ===================== objetos =====================
WiFiClient redeCliente;
PubSubClient mqtt(redeCliente);
HX711 balancas[N_CUBAS];
OneWire umFio(PINO_TEMPERATURA);
DallasTemperature termometro(&umFio);

// ===================== estado =====================
struct EstadoCuba {
  float janela[N_JANELA];
  int janelaCheias;
  int janelaPos;
  bool temRef;
  bool quieto;
  bool presente;
  bool montou;
  float ref;
  bool temCarregador;          // existe uma porção que pode ter "levado" o pegador junto
  float carregadorG;
  unsigned long carregadorMs;
  float pesoAtual;             // última leitura (g)
  float cargaDigitada;         // peso somado pelos comandos do Monitor Serial
  unsigned long porcoes;
  unsigned long servidoG;
  unsigned long reposicoes;
};
EstadoCuba estado[N_CUBAS];    // variável global: começa toda zerada
int cubaEscolhida = 0;         // cuba dos comandos sem número (índice: 0 = cuba 1)
unsigned long seq = 0;

unsigned long entradas = 0, saidas = 0;
bool entradaOcupada = false, saidaOcupada = false;
float temperatura = -127.0;

unsigned long tLeitura = 0, tFila = 0, tTemperatura = 0, tStatus = 0, tMqtt = 0;
bool lerEntradaAgora = true;

// ===================== MQTT =====================
void topico(char* destino, size_t tamanho, const char* sufixo) {
  snprintf(destino, tamanho, "%s/%s", TOPICO, sufixo);
}

void publicar(const char* sufixo, const char* carga, bool reter) {
  char t[96];
  topico(t, sizeof(t), sufixo);
  if (mqtt.connected()) mqtt.publish(t, carga, reter);
}

float comidaAtual(int k) {
  return estado[k].presente ? max(0.0f, estado[k].ref - TARA_G) : 0.0f;
}

void publicarEventoCuba(int k, const char* tipo, float gramas, float nivel) {
  seq++;
  char carga[160];
  float comida = (nivel > LIMIAR_PRESENCA_G) ? max(0.0f, nivel - TARA_G) : 0.0f;
  snprintf(carga, sizeof(carga), "{\"tipo\":\"%s\",\"g\":%d,\"nivel\":%d,\"comida\":%d,\"seq\":%lu}",
           tipo, (int)lroundf(gramas), (int)lroundf(nivel), (int)lroundf(comida), seq);
  char sufixo[32];
  snprintf(sufixo, sizeof(sufixo), "cuba/%d/evento", CUBAS[k].id);
  publicar(sufixo, carga, false);
  Serial.printf("[cuba %d · %s] %s %d g  (comida: %d g)\n", CUBAS[k].id, CUBAS[k].nome, tipo,
                (int)lroundf(gramas), (int)lroundf(comida));
}

void publicarStatusCuba(int k) {
  const EstadoCuba& e = estado[k];
  char carga[288];
  float comida = comidaAtual(k);
  int pct = (int)lroundf(100.0f * comida / CAPACIDADE_G);
  snprintf(carga, sizeof(carga),
           "{\"id\":%d,\"nome\":\"%s\",\"peso\":%d,\"comida\":%d,\"cap\":%d,\"pct\":%d,\"temp\":%.1f,"
           "\"porcoes\":%lu,\"servido\":%lu,\"repos\":%lu,\"presente\":%d}",
           CUBAS[k].id, CUBAS[k].nome, (int)lroundf(e.pesoAtual), (int)lroundf(comida), (int)CAPACIDADE_G, pct,
           temperatura, e.porcoes, e.servidoG, e.reposicoes, e.presente ? 1 : 0);
  char sufixo[32];
  snprintf(sufixo, sizeof(sufixo), "cuba/%d/status", CUBAS[k].id);
  publicar(sufixo, carga, true);
}

void publicarFila() {
  char carga[96];
  long naFila = (long)entradas - (long)saidas;
  if (naFila < 0) naFila = 0;
  snprintf(carga, sizeof(carga), "{\"entradas\":%lu,\"saidas\":%lu,\"na_fila\":%ld}", entradas, saidas, naFila);
  publicar("fila/churrasqueira", carga, true);
}

void publicarEventoFila(const char* tipo) {
  seq++;
  char carga[64];
  snprintf(carga, sizeof(carga), "{\"tipo\":\"%s\",\"seq\":%lu}", tipo, seq);
  publicar("fila/churrasqueira/evento", carga, false);
  publicarFila();
  Serial.printf("[fila] %s  (entradas %lu, saidas %lu)\n", tipo, entradas, saidas);
}

void conectarMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED) return;
  if (millis() - tMqtt < 3000) return;
  tMqtt = millis();
  char id[32];
  snprintf(id, sizeof(id), "bovinus-esp32-%04lx", (unsigned long)random(0xFFFF));
  char tStatusMqtt[96];
  topico(tStatusMqtt, sizeof(tStatusMqtt), "status");
  Serial.printf("MQTT: conectando a %s ... ", MQTT_SERVIDOR);
  if (mqtt.connect(id, tStatusMqtt, 0, true, "offline")) {
    Serial.println("ok");
    mqtt.publish(tStatusMqtt, "online", true);
    for (int k = 0; k < N_CUBAS; k++) publicarStatusCuba(k);
    publicarFila();
  } else {
    Serial.printf("falhou (estado %d), tento de novo em 3 s\n", mqtt.state());
  }
}

// ===================== detector (porta de painel/js/detector.js) =====================
void classificar(int k, float delta, float nivel) {
  EstadoCuba& e = estado[k];
  bool temCuba = nivel > LIMIAR_PRESENCA_G;
  if (e.presente && !temCuba) {                  // a cuba saiu: o que sobrou volta para a cozinha
    e.presente = false;
    e.temCarregador = false;
    publicarEventoCuba(k, "retirada", max(0.0f, e.ref - TARA_G), nivel);
    return;
  }
  if (!e.presente && temCuba) {                  // cuba colocada: a primeira é a montagem, as outras são trocas
    e.presente = true;
    e.temCarregador = false;
    if (e.montou) e.reposicoes++;
    publicarEventoCuba(k, e.montou ? "troca" : "montagem", max(0.0f, nivel - TARA_G), nivel);
    e.montou = true;
    return;
  }
  if (!e.presente) return;
  if (delta < 0) {
    if (-delta > PORCAO_MAX_G) {
      e.temCarregador = false;
      publicarEventoCuba(k, "retirada_parcial", -delta, nivel);
      return;
    }
    e.porcoes++;
    e.servidoG += (unsigned long)lroundf(-delta);
    publicarEventoCuba(k, "porcao", -delta, nivel);
    if (PEGADOR_G <= 0 || -delta >= 0.7f * PEGADOR_G) {
      e.temCarregador = true;
      e.carregadorG = -delta;
      e.carregadorMs = millis();
    }
    return;
  }
  if (delta >= REPOSICAO_MIN_G) {                // completaram a cuba
    e.temCarregador = false;
    e.reposicoes++;
    publicarEventoCuba(k, "completar", delta, nivel);
    return;
  }
  float pegMin = PEGADOR_G > 0 ? 0.6f * PEGADOR_G : 60.0f;
  float pegMax = PEGADOR_G > 0 ? 1.4f * PEGADOR_G : 300.0f;
  if (e.temCarregador && (millis() - e.carregadorMs) <= (unsigned long)(JANELA_PEGADOR_S * 1000) && delta >= pegMin && delta <= pegMax) {
    // o pegador voltou para a cuba: a última porção grande tinha o pegador junto
    float corrigida = e.carregadorG - delta;
    unsigned long d = (unsigned long)lroundf(delta);
    e.servidoG = e.servidoG > d ? e.servidoG - d : 0;
    if (corrigida < DELTA_MIN_G && e.porcoes > 0) e.porcoes--;
    e.temCarregador = false;
    publicarEventoCuba(k, "correcao", -delta, nivel);
    return;
  }
  publicarEventoCuba(k, "ajuste", delta, nivel);
}

void novaLeitura(int k, float v) {
  EstadoCuba& e = estado[k];
  e.janela[e.janelaPos] = v;
  e.janelaPos = (e.janelaPos + 1) % N_JANELA;
  if (e.janelaCheias < N_JANELA) {
    e.janelaCheias++;
    if (e.janelaCheias < N_JANELA) return;
  }
  float mn = e.janela[0], mx = e.janela[0], soma = 0;
  for (int i = 0; i < N_JANELA; i++) {
    if (e.janela[i] < mn) mn = e.janela[i];
    if (e.janela[i] > mx) mx = e.janela[i];
    soma += e.janela[i];
  }
  if (mx - mn > FAIXA_ESTAVEL_G) {               // alguém mexendo: ignora
    e.quieto = false;
    return;
  }
  float nivel = soma / N_JANELA;
  if (!e.temRef) {
    e.temRef = true;
    e.ref = nivel;
    e.quieto = true;
    e.presente = nivel > LIMIAR_PRESENCA_G;
    if (e.presente) {
      e.montou = true;
      publicarEventoCuba(k, "montagem", nivel - TARA_G, nivel);
    }
    return;
  }
  float delta = nivel - e.ref;
  if (fabsf(delta) < DELTA_MIN_G) {              // ruído ou deriva lenta: a referência acompanha
    if (e.quieto) e.ref += (nivel - e.ref) * 0.05f;
    else e.ref = nivel;
    e.quieto = true;
    return;
  }
  e.quieto = true;
  classificar(k, delta, nivel);
  e.ref = nivel;
}

// ===================== fila (sensores de distância) =====================
float medirDistanciaCm(int trig, int echo) {
  digitalWrite(trig, LOW);
  delayMicroseconds(2);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);
  unsigned long us = pulseIn(echo, HIGH, 30000UL);
  if (us == 0) return 999.0;                     // nada na frente
  return us / 58.0;
}

void lerFila() {
  if (lerEntradaAgora) {
    float d = medirDistanciaCm(PINO_ENTRADA_TRIG, PINO_ENTRADA_ECHO);
    if (!entradaOcupada && d < DIST_OCUPADO_CM) entradaOcupada = true;
    else if (entradaOcupada && d > DIST_LIVRE_CM) { entradaOcupada = false; entradas++; publicarEventoFila("entrada"); }
  } else {
    float d = medirDistanciaCm(PINO_SAIDA_TRIG, PINO_SAIDA_ECHO);
    if (!saidaOcupada && d < DIST_OCUPADO_CM) saidaOcupada = true;
    else if (saidaOcupada && d > DIST_LIVRE_CM) { saidaOcupada = false; saidas++; publicarEventoFila("saida"); }
  }
  lerEntradaAgora = !lerEntradaAgora;
}

// ===================== Monitor Serial =====================
void mostrarComandos() {
  Serial.println("Comandos: 1+2300 (cuba 1 recebe 2,3 kg)   2-150 (porcao de 150 g na cuba 2)   -150 (mesma cuba)");
  Serial.println("          1 / 2 / 3 (escolhe a cuba)   0 (zera o peso digitado)   e / s (entrou / saiu da fila)");
}

void lerComandos() {
  if (!Serial.available()) return;
  String c = Serial.readStringUntil('\n');
  c.trim();
  c.replace(" ", "");
  if (c.length() == 0) return;
  if (c == "e") { entradas++; publicarEventoFila("entrada"); return; }
  if (c == "s") { saidas++; publicarEventoFila("saida"); return; }
  if (c == "0") {
    for (int k = 0; k < N_CUBAS; k++) estado[k].cargaDigitada = 0;
    Serial.println("peso digitado zerado nas 3 cubas");
    return;
  }
  int k = cubaEscolhida;
  int inicio = 0;
  if (c[0] >= '1' && c[0] < '1' + N_CUBAS) {     // começa com o número da cuba
    k = c[0] - '1';
    inicio = 1;
    if (c.length() == 1) {
      cubaEscolhida = k;
      Serial.printf("cuba %d (%s) escolhida\n", CUBAS[k].id, CUBAS[k].nome);
      return;
    }
  }
  if ((int)c.length() > inicio && (c[inicio] == '+' || c[inicio] == '-')) {
    float g = c.substring(inicio).toFloat();
    cubaEscolhida = k;
    estado[k].cargaDigitada += g;
    Serial.printf("cuba %d (%s): %+.0f g  (peso na celula: %.0f g)\n", CUBAS[k].id, CUBAS[k].nome, g,
                  estado[k].pesoAtual + g);
    return;
  }
  mostrarComandos();
}

// ===================== setup / loop =====================
void setup() {
  Serial.begin(115200);
  Serial.setTimeout(20);
  pinMode(PINO_ENTRADA_TRIG, OUTPUT);
  pinMode(PINO_SAIDA_TRIG, OUTPUT);
  pinMode(PINO_ENTRADA_ECHO, INPUT);
  pinMode(PINO_SAIDA_ECHO, INPUT);
  pinMode(PINO_LED_REPOR, OUTPUT);

  for (int k = 0; k < N_CUBAS; k++) {
    balancas[k].begin(CUBAS[k].pinoDT, CUBAS[k].pinoSCK);
    balancas[k].set_scale(ESCALA);
    balancas[k].set_offset(0);  // Wokwi: 0 kg = leitura 0. No real: tare() com a base vazia.
  }

  termometro.begin();
  termometro.setResolution(10);
  termometro.setWaitForConversion(false);
  termometro.requestTemperatures();

  Serial.println();
  Serial.println("BuffetIQ | ESP32 de 3 cubas + fila (prototipo)");
  for (int k = 0; k < N_CUBAS; k++) Serial.printf("  cuba %d: %s\n", CUBAS[k].id, CUBAS[k].nome);
  Serial.printf("Topico MQTT: %s/#\n", TOPICO);
  mostrarComandos();

  WiFi.begin(WIFI_REDE, WIFI_SENHA, 6);  // canal 6 deixa a conexão no Wokwi mais rápida
  mqtt.setServer(MQTT_SERVIDOR, MQTT_PORTA);
  mqtt.setBufferSize(512);
}

void loop() {
  unsigned long agora = millis();
  lerComandos();

  if (agora - tLeitura >= (unsigned long)(1000 / LEITURAS_POR_SEG)) {
    tLeitura = agora;
    for (int k = 0; k < N_CUBAS; k++) {
      if (balancas[k].is_ready()) {
        estado[k].pesoAtual = balancas[k].get_units(1) + estado[k].cargaDigitada;
        novaLeitura(k, estado[k].pesoAtual);
      }
    }
  }
  if (agora - tFila >= 60) { tFila = agora; lerFila(); }
  if (agora - tTemperatura >= 1000) {
    tTemperatura = agora;
    float t = termometro.getTempCByIndex(0);
    if (t > -100) temperatura = t;
    termometro.requestTemperatures();
  }

  bool repor = false, algumaCuba = false;
  for (int k = 0; k < N_CUBAS; k++) {
    if (!estado[k].presente) continue;
    algumaCuba = true;
    if (comidaAtual(k) < 0.25f * CAPACIDADE_G) repor = true;
  }
  bool frio = algumaCuba && temperatura > -100 && temperatura < 60.0f;
  digitalWrite(PINO_LED_REPOR, (repor || frio) ? HIGH : LOW);

  conectarMqtt();
  mqtt.loop();
  if (agora - tStatus >= 2000) {
    tStatus = agora;
    for (int k = 0; k < N_CUBAS; k++) publicarStatusCuba(k);
  }
}

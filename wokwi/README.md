# Protótipo no Wokwi: ESP32 de 3 cubas + contador da fila

O [Wokwi](https://wokwi.com) simula o ESP32 no navegador, com células de carga (HX711), sensores de distância, sensor de temperatura e Wi-Fi com internet de verdade. Não precisa de nenhuma peça.

**Projeto pronto no Wokwi:** [wokwi.com/projects/481698022270692353](https://wokwi.com/projects/481698022270692353). Abra e clique em ▶. Os arquivos desta pasta são a mesma coisa, para quem quiser montar do zero.

Um ESP32 cuida de **3 cubas** do buffet, cada uma com a sua balança:

| Cuba | Prato | Posição no desenho |
|---|---|---|
| 1 | Arroz branco | célula de carga de cima |
| 2 | Feijão carioca | do meio |
| 3 | Abobrinha refogada | de baixo |

Para trocar um prato, mude o nome na lista `CUBAS` no começo do [`sketch.ino`](sketch.ino).

## Montar o projeto (5 minutos)

> **Se o Wokwi aparecer em português** ("SALVAR", "Gerente de Biblioteca"), é o Chrome traduzindo a página. A tradução também altera o código mostrado na tela (`1000.0` aparece como `1000,0`). Desligue para esse site: ícone de tradução na barra de endereço → **Inglês** → ⋮ → **Nunca traduzir este site**.

1. Entre em <https://wokwi.com>, faça login e clique em **New Project → ESP32** (o modelo Arduino chamado só "ESP32").
2. Na aba `sketch.ino`, clique dentro do código, aperte **Ctrl+A** e cole o conteúdo de [`sketch.ino`](sketch.ino) por cima.
3. Faça o mesmo na aba `diagram.json` com [`diagram.json`](diagram.json). O desenho à direita muda na hora: ESP32, 3 células de carga, 2 sensores de distância, sensor de temperatura, LED vermelho e 2 resistores. Se continuar só o ESP32, o arquivo não foi substituído inteiro: repita com Ctrl+A.
4. Clique em **Save** (ou Ctrl+S). O endereço muda para `wokwi.com/projects/…`: esse é o link do projeto.
5. Na aba **Library Manager**, clique no **+** azul e adicione, uma de cada vez, as bibliotecas de [`libraries.txt`](libraries.txt): **HX711 Arduino Library**, **PubSubClient**, **OneWire** e **DallasTemperature**. Se alguma já estiver na lista, pule. O Wokwi cria o `libraries.txt` sozinho.
6. Salve de novo e clique em **▶ (Start)**. A primeira compilação leva de 30 a 60 segundos. No Monitor Serial deve aparecer `MQTT: conectando a broker.hivemq.com ... ok`.
7. Copie o link do projeto para o README principal.

## Demonstração com o painel

1. Abra o painel → aba **Ao vivo (Wokwi)** → **Conectar**. O tópico tem que ser o mesmo da linha `TOPICO` do sketch (`bovinus-fmu26/demo-x9k4`). Se trocar num lugar, troque no outro.
2. **Espere o `MQTT ... ok`** no Monitor Serial antes de mexer em qualquer coisa. O que acontece antes disso o ESP32 conta, mas não chega ao painel.
3. No Wokwi, clique numa célula de carga e arraste o peso:
   - de 0 para 4,5 kg: **cuba colocada** com 3,5 kg de comida (a cuba vazia pesa 1 kg);
   - desça uns 150 g e solte: **porção de 150 g** naquela cuba (aparece no cartão dela em 1 a 3 segundos);
   - desça até perto de 1 kg: o LED **REPOR** acende (menos de 25% da cuba), e o cartão da cuba mostra "▲ repor";
   - suba 2 kg: **reposição**;
   - volte para 0: **cuba retirada** (o que sobrou volta para a cozinha).
4. Clique no sensor de distância da esquerda (entrada da fila), arraste para menos de 80 cm e de volta: **uma pessoa entrou na fila**. O outro conta quem foi atendido.
5. Clique no sensor de temperatura e baixe para menos de 60 °C: o LED acende e o painel avisa (a comida quente deve ficar acima de 60 °C).

Também dá para fazer tudo pelo **Monitor Serial** do Wokwi: digite o **número da cuba** e o peso, e aperte Enter. Espere aparecer a linha `[cuba …]` antes do próximo comando, porque o ESP32 só aceita o peso depois de 2,5 segundos parado.

| Digite | O que acontece |
|---|---|
| `1+2300` | coloca na cuba 1 uma cuba com 1,3 kg de comida |
| `2-150` | um cliente pegou 150 g da cuba 2 (uma porção) |
| `3+2000` | reposição de 2 kg na cuba 3 |
| `-150` | porção na mesma cuba do último comando |
| `1`, `2` ou `3` | escolhe a cuba para os próximos comandos sem número |
| `0` | zera o peso digitado nas 3 cubas |
| `e` / `s` | uma pessoa entra / sai da fila |

O peso digitado é o que a balança vê: a cuba vazia (1 kg, a linha `TARA_G` do sketch) mais a comida. O ESP32 desconta a cuba e mostra só a comida. Para colocar uma cuba com 3,5 kg de comida, digite `1+4500`.

Um roteiro curto para o vídeo, digitando um comando por vez:

```
1+2300   2+4000   3+4000          (as 3 cubas colocadas)
1-150    2-120    1-200           (o arroz fica abaixo de 25%: o LED REPOR acende)
1+2500                            (reposição do arroz: o LED apaga)
e   e   e   s                     (fila da churrasqueira: 2 pessoas esperando)
```

A abobrinha quase não sai: no painel, ela fica parada enquanto o arroz e o feijão descem. É o "prato encalhado" do dia simulado.

**Se o painel ficar em "Conectando…"**, o servidor público pode estar lento. O painel tenta de novo sozinho a cada 4 segundos. Se não voltar, troque os dois lados para o EMQX: no `sketch.ino`, `MQTT_SERVIDOR = "broker.emqx.io"`; no painel, escolha **EMQX público**.

## O circuito

| Peça | Pinos do ESP32 | Para que serve | No restaurante |
|---|---|---|---|
| 3 × célula de carga 5 kg + HX711 | cuba 1: DT 19, SCK 18 · cuba 2: DT 5, SCK 17 · cuba 3: DT 16, SCK 4 | pesam cada cuba 10 vezes por segundo | célula de 10 a 20 kg, inox IP67, sob a borda da cuba; um ESP32 atende várias cubas vizinhas |
| 2 × HC-SR04 | entrada: TRIG 25 / ECHO 33 · saída: TRIG 32 / ECHO 34 | contam quem entra e sai da fila | sensores ToF VL53L1X no teto, ou as câmeras que já existem |
| DS18B20 + resistor 4,7 kΩ | DQ 15 | temperatura do banho-maria | corrige o efeito do calor na célula e vigia os 60 °C |
| LED vermelho + 220 Ω | 13 | acende quando alguma cuba precisa de reposição ou a comida esfriou | aviso no balcão ou na cozinha |

Os HX711 recebem 3,3 V e GND por dois barramentos ao lado das células de carga. Os sensores de distância usam 5 V.

## Como o ESP32 decide o que aconteceu

O peso só é comparado quando fica **parado por 2,5 segundos**. Enquanto alguém mexe no pegador ou esbarra na cuba, a leitura balança e é ignorada. Quando o peso para, o firmware compara com o último peso parado daquela cuba:

- caiu de 12 a 800 g → **porção**;
- subiu 300 g ou mais → **reposição** (completaram a cuba);
- caiu para perto de zero → **cuba retirada**; voltou de perto de zero → **cuba nova** (troca);
- subiu de 60 a 300 g logo depois de uma porção → era o **pegador voltando** para a cuba: a porção é corrigida.

É o mesmo algoritmo do painel ([`painel/js/detector.js`](../painel/js/detector.js)), que foi testado contra o gabarito em 42 dias simulados. Cada cuba tem o seu próprio detector.

O ESP32 manda por MQTT só os **eventos** (e um resumo de cada cuba a cada 2 s), não as 10 leituras por segundo. Isso deixa a rede leve. No piloto, o servidor MQTT fica num mini PC do restaurante (Mosquitto com senha), numa rede Wi-Fi só dos sensores. Aqui usamos um servidor público de testes, então **não mande nada sigiloso** nesse tópico.

> O firmware de 3 cubas compila e roda no Wokwi (testado em 25/11/2026), e o painel mostrou cada cuba no seu cartão. Não foi compilado fora do Wokwi nem testado em hardware real.

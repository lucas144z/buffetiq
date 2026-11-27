![BuffetIQ, equipe Largatixa Tropical, com as três falas do Bovinu's na live de abertura](docs/img/capa-buffetiq.png)

# BuffetIQ: o almoço do Bovinu's em números que o gerente usa na hora

[![Licença: GPL v3](https://img.shields.io/badge/licen%C3%A7a-GPL%20v3-blue.svg)](LICENSE)

**A ideia em duas frases:** sensores de peso embaixo das cubas reconhecem sozinhos cada porção servida, cada reposição e cada troca de cuba. O BuffetIQ junta isso com as filas e com os dados que o Softcom já guarda, e mostra ao gerente o que fazer **agora**: repor uma cuba, mandar alguém para a churrasqueira, olhar uma praça lenta.

Protótipo do **Hackathon Tech FMU 2026.2**, para o desafio do Bovinu's Grill & Beer da Rua Augusta.

| | |
|---|---|
| **Painel online** | [lucas144z.github.io/buffetiq](https://lucas144z.github.io/buffetiq/) |
| **ESP32 no Wokwi** | [wokwi.com/projects/481698022270692353](https://wokwi.com/projects/481698022270692353) |
| **Vídeo (2 min)** | [youtu.be/2aiQaC1ipwY](https://youtu.be/2aiQaC1ipwY) |
| **Apresentação (5 slides)** | [docs/apresentacao-buffetiq.pdf](docs/apresentacao-buffetiq.pdf) |
| **Análise das ideias** | [docs/analise-das-3-ideias.pdf](docs/analise-das-3-ideias.pdf) |
| **Soluções e complementos** | [docs/solucoes.md](docs/solucoes.md): as partes do BuffetIQ e o investimento de cada uma |

> Todos os números do painel vêm de um **dia simulado**. Nenhum dado real do restaurante foi usado, e os custos por kg são exemplos. A seção [O que é real e o que é simulado](#o-que-é-real-e-o-que-é-simulado) separa uma coisa da outra.

---

## Por que isso importa

> “A gente mediu há pouco tempo e chegou a dar **quatro minutos**, que para a gente é ruim. Um tempo bom seria mais ou menos dois minutos e meio.”
>
> “Se o arroz for **reposto cinco vezes**, já é um dado bastante relevante.”
>
> “O cliente serviu **600 gramas**. Só que eu não sei se é 600 gramas de arroz e feijão […] ou 600 gramas de picanha.”
>
> *Equipe do Bovinu's Augusta, na live de abertura (24/11/2026)*

Na apresentação de abertura, o Bovinu's contou:

- São **cerca de 600 clientes** por dia útil, com pico das **12h10 às 13h20**. A maioria são executivos com 30 a 40 minutos para almoçar.
- **O prato é uma caixa-preta.** O sistema sabe que o cliente pesou 600 g, mas não sabe se foram 600 g de salada ou de picanha. A carne é o que mais pesa no custo.
- **As filas custam clientes.** A da churrasqueira chegou a **4 minutos**, e o bom seria **2,5**. Quando a fila da entrada chega à escada, o cliente desiste e vai para outro restaurante.
- **Nas cubas**, o que eles querem saber é **quantas vezes cada uma foi reposta**.
- **Os dados existem, mas ninguém usa.** O JS Softcom já grava, por comanda, o peso, o valor, os pedidos e o pagamento. As câmeras Intelbras cobrem o salão, mas não geram nenhum número.
- **Restrições:** nada de catraca nem biometria ("falta acolhimento"). Um investimento pequeno, na faixa dos R$ 10 mil, é aceitável.

Com o BuffetIQ, o gerente passa a ver:

- quanto cada cuba serviu, quantas vezes foi reposta e qual vai acabar primeiro;
- o prato que quase ninguém pega, antes de virar sobra;
- quanto tempo o cliente espera na entrada e na churrasqueira, e por que a fila cresceu;
- quanto o garçom demora para chegar à mesa, por praça;
- quanto do prato é carne, que é o que mais pesa no custo.

## Como funciona, em 5 passos

```mermaid
flowchart LR
    A[1. Célula de carga<br>embaixo da cuba] --> B[2. ESP32 reconhece<br>porção, reposição e troca]
    B --> C[3. Envia o evento<br>pelo Wi-Fi]
    C --> D[4. Painel junta com as filas<br>e com o Softcom]
    D --> E[5. Gerente vê<br>o que fazer agora]
```

1. **Pesa.** Uma célula de carga fica sob a borda de cada cuba, longe da água do banho-maria. Para o cliente, nada muda no buffet.
2. **Entende.** O ESP32 só considera o peso quando ele para de mexer. Uma queda pequena é uma porção. Uma subida grande é uma reposição. Quando o peso vai a zero e volta, é uma troca de cuba. O pegador saindo e voltando é descontado.
3. **Avisa.** Cada evento sai pelo Wi-Fi (MQTT), e o banco de dados guarda tudo.
4. **Junta.** O painel cruza as cubas com as filas e com os dados do Softcom (balança, pedidos e pagamento).
5. **Mostra o que fazer.** O painel mostra no máximo 4 ações por vez, das mais urgentes para as outras. Por exemplo: "Feijão acaba em ~5 min: peça a reposição para a cozinha" ou "Espera de 4 min na churrasqueira: mande alguém de volta ao balcão".

### As três ideias da equipe, ajustadas ao que o restaurante disse

| Ideia | Como ficou | O que mede |
|---|---|---|
| **1. ESP32 com célula de carga nas cubas** | A célula fica sob a borda da cuba, e o ESP32 detecta sozinho cada porção, reposição e troca. | Reposições por item; gramas por cliente; prato que quase não sai; cuba que vai acabar; sobra no fechamento |
| **2. Pesagem na reposição** | Sai de graça da mesma célula: reposição é uma subida grande de peso, e troca é quando o peso vai a zero e volta. | Giro de cada item e sobra que volta para a cozinha |
| **3. Catraca → "catraca invisível"** | As câmeras que já existem contam pessoas na área da fila e numa linha virtual, sem reconhecimento facial. A recepcionista lê o código de barras da comanda ao entregá-la. | Espera nas filas; desistências na porta; tempo da entrada até a balança e da balança até o 1º pedido, por praça |

**O que liga tudo é a comanda.** Com a hora da entrada (leitor da recepção), mais a balança, os pedidos e o pagamento (Softcom), cada comanda vira a jornada completa do cliente.

### Como fica a instalação no salão

![Corte do balcão do buffet: a cuba apoia a borda em células de carga fora da água, com a sonda de temperatura e o ESP32 com HX711](docs/img/instalacao-cuba.png)

A célula de carga fica sob a borda da cuba, fora da água. A sonda de temperatura fica no banho-maria. O ESP32 com o HX711 fica embaixo do balcão, lê a balança 10 vezes por segundo e manda tudo pelo Wi-Fi. A cuba sai e volta cheia; a célula fica no balcão.

**O ponto em aberto: o empuxo da água.** No banho-maria com água, a cuba fica parcialmente mergulhada, e a água empurra a cuba para cima. Se o nível da água ficar constante, esse efeito é sempre o mesmo e sai na calibração: funciona normalmente. Se o nível variar, cada 1 mm de água a mais tira cerca de 150 g da leitura de uma cuba GN 1/1, e o sistema pode confundir isso com uma porção servida.

- **Nossas ideias para resolver:** uma boia de nível, como a de caixa d'água, para manter a água sempre na mesma altura; e um sensor de nível que avisa quando a água baixa, para completar e recalibrar. Se o banho-maria for a vapor, a cuba não encosta na água e o problema não existe. Os detalhes estão em [docs/banho-maria-nivel-da-agua.md](docs/banho-maria-nivel-da-agua.md).
- **Por que não testamos:** não tínhamos os materiais (banho-maria, cuba, boia, sensor de nível e células de carga de verdade), o tempo do hackathon foi curto, e o Wokwi não simula água nem empuxo.

![Fila da churrasqueira vista de lado: um sensor no teto conta quem entra e outro conta quem foi atendido](docs/img/instalacao-fila.png)

Na fila da churrasqueira, um sensor no teto conta quem entra e outro conta quem sai depois de ser servido. Com esse ritmo, o painel calcula a espera. No piloto, as câmeras que o restaurante já tem podem fazer a mesma contagem, sem reconhecer ninguém.

**Os dois também podem trabalhar juntos.** O sensor de distância marca cada passagem na hora, mas, quando duas pessoas passam ao mesmo tempo, ele conta uma só. A câmera vê quantas pessoas cruzaram a linha e corrige essa contagem. Já se a câmera perder alguém, por um reflexo ou por uma pessoa na frente da outra, o sensor continua contando. No protótipo, os dois aparecem separados (sensores de distância no Wokwi e câmeras simuladas no painel) e ainda não são cruzados.

### O mix do prato sem câmera na balança

Tudo o que está no prato veio das cubas ou da churrasqueira. Então:

> carne ≈ peso dos pratos na balança − o que saiu das cubas

No dia simulado, a carne é **30% do peso e 63% do custo da comida**.

### Como as peças conversam

```mermaid
flowchart LR
    cubas[Cubas: ESP32 + célula de carga] --> mqtt((MQTT))
    filas["Filas: câmeras e/ou sensores"] --> mqtt
    leitor[Leitor de comanda na recepção] --> mqtt
    mqtt --> banco[(Banco de dados)]
    softcom[Softcom: balança, pedidos, pagamento] -- só leitura --> banco
    banco --> painel[Painel do gerente + alertas]
```

## O que é de verdade e o que é simulado

O protótipo roda sem nenhuma peça comprada. O ESP32 roda no **Wokwi**, um simulador de eletrônica gratuito que funciona no navegador. O resto do restaurante é simulado no próprio painel.

| No restaurante | No protótipo | Por quê |
|---|---|---|
| Células de carga sob as cubas | 3 células de carga no Wokwi (arroz, feijão e abobrinha), mais 18 simuladas no painel | O Wokwi prova o ESP32 de verdade; o painel precisa de um buffet inteiro |
| Câmeras contando a fila | Sensores de distância no Wokwi e contagens simuladas com erro no painel | O simulador não tem câmera |
| Softcom (balança, pedidos, pagamento) | Registros simulados por comanda | Ainda não temos acesso ao sistema do restaurante |
| Mini PC no restaurante | O painel abre direto no navegador; o banco grava num arquivo SQLite | Para testar, não precisa de servidor |

| Parte | Situação |
|---|---|
| Algoritmo que detecta porções, reposições e trocas | **Testado** contra o gabarito em 42 dias simulados (tabela mais abaixo) |
| Firmware do ESP32 (3 cubas com HX711, sensores de distância, DS18B20, MQTT) | **Compila e roda no Wokwi** (25/11/2026). Não foi testado em hardware real |
| Caminho MQTT → painel | **Testado de ponta a ponta** em 25/11/2026: o ESP32 do Wokwi publicou no servidor público HiveMQ, e o painel recebeu por WebSocket. Cubas: conferidas com as 3 cubas, cada uma no seu cartão. Fila e temperatura: conferidas na versão anterior, de 1 cuba, que usa o mesmo código para elas |
| Banco de dados | **Grava de verdade** em SQLite com `banco/gravar_eventos.py`: testado em 26/11/2026 com o ESP32 do Wokwi, cujas montagens e porções chegaram ao banco pelo servidor HiveMQ. O PostgreSQL do `schema.sql` é a versão do piloto e não está rodando no protótipo |
| Painel e indicadores | **Funcionando**, com dados simulados |
| Dados do Softcom (balança, pedidos, pagamento) | **Simulados**. No piloto: leitura do banco do Softcom, combinada com a JS Softcom |
| Câmeras com YOLO e linhas virtuais | **Simuladas** (contagens com erro). No piloto: YOLO num mini PC lendo as câmeras Intelbras (RTSP) |
| Comportamento dos clientes (chegadas, quanto pegam) | **Suposições** calibradas com a live (600 clientes, pico 12h10–13h20, fila de 4 min) |
| Custos por kg | **Exemplos**. Dá para trocar na aba *Resumo do dia* ("Ajustar o custo por kg de cada item") pela planilha do restaurante |
| Calor e vapor do banho-maria sobre a célula de carga | **A validar no piloto**. No simulador, entra só como uma deriva lenta |
| Empuxo da água do banho-maria | **Ponto em aberto, fora do escopo.** Ver a pergunta sobre a água, mais abaixo |

## Como testar (5 minutos)

1. **Abra o painel:** pelo link do GitHub Pages ou abrindo `painel/index.html` no navegador. Não precisa instalar nada.
2. **Clique em ▶ Reproduzir o dia.** Na velocidade 120×, as 4 horas de almoço passam em 2 minutos. Escondemos três problemas nesse dia. Veja o painel encontrar os três:
   - um churrasqueiro sai do balcão no pico, das 12h27 às 12h41;
   - a abobrinha encalha, porque quase ninguém pega;
   - a praça S4 tem um garçom que demora.
3. **Veja o resumo.** A aba **Resumo do dia** junta o que o painel encontrou, o mix do prato e o custo, as cubas e os garçons. Cada ponto na linha do tempo é um alerta: vermelho é crítico, amarelo é atenção. Clicar num ponto leva até aquele horário.
4. **Tire a prova.** Na aba **Como testamos**, troque o cenário para **dia normal**. O painel não pode inventar nenhum problema. Também dá para trocar o dia da semana (o cardápio muda) e a semente (gera outro dia).
5. **Veja o ESP32 ao vivo.** Abra o link do Wokwi e clique em ▶. Espere aparecer `MQTT ... ok` no Monitor Serial. No painel, abra a aba **Ao vivo · ESP32** e clique em *Conectar*. Depois, no Monitor Serial do Wokwi, digite `1+2300` (põe comida na cuba 1) e `1-150` (alguém se serviu): o cartão da cuba muda no painel. Os outros comandos estão em [wokwi/README.md](wokwi/README.md). Deixe o Wokwi visível, numa janela ao lado do painel: quando a aba do Wokwi fica escondida, o navegador pode desacelerar a simulação, e o ESP32 perde a conexão por alguns segundos.

## Telas do painel

<p align="center">
  <img src="prints/1-agora.png" width="49%" alt="Aba Agora: até 4 ações para o gerente, números principais e cubas">
  <img src="prints/5-ao-vivo.png" width="49%" alt="Aba Ao vivo: cartões das 3 cubas recebendo o ESP32 do Wokwi">
</p>
<p align="center">
  <img src="prints/2-resumo-do-dia.png" width="32%" alt="Aba Resumo do dia">
  <img src="prints/4-como-testamos.png" width="32%" alt="Aba Como testamos">
  <img src="prints/3-celular.png" width="16%" alt="Painel no celular">
</p>

*Agora · Ao vivo (ESP32) · Resumo do dia · Como testamos · no celular*

## Como testamos sem ter as peças

**Teste de resposta conhecida.** O simulador gera o almoço inteiro e guarda duas coisas separadas:

1. **o gabarito:** quanto cada cliente esperou, quanto pegou de cada cuba e quanta carne levou;
2. **os sinais dos sensores:** o peso bruto de 18 células de carga, 2 leituras por segundo, com ruído, deriva de temperatura, esbarrões e o pegador saindo e voltando; as contagens das câmeras, com erro; e os registros do Softcom.

O painel calcula tudo **só com os sinais** e depois comparamos com o gabarito. No dia com problemas, ele precisa achar os três escondidos. No **dia normal**, não pode inventar nenhum.

Resultado em **42 dias simulados**: o dia padrão (nº 507) e mais 20 sorteados, cada um nos dois cenários.

| O que conferimos | Resultado |
|---|---|
| Problema 1: falta de churrasqueiro (pela queda no ritmo com fila formada) | achado em **17 de 18** dias em que a fila passou da meta |
| Problema 2: praça lenta | achado em **21 de 21** dias |
| Problema 3: prato encalhado | achado em **21 de 21** dias |
| Problema inventado em dia normal | **0 de 21** dias |
| Gramas servidos, detectados pelas células de carga | erro mediano de **0,5%** (pior dia 1,4%) |
| Reposições contadas | exatas em **756 de 756** cubas-dia |
| Porções "fantasmas" (detectadas sem ninguém se servir) | **0** em 113 mil detecções |
| Desistências na porta | erro mediano de **1 pessoa** (pior dia 3) |
| Carne pelo balanço de massa | erro mediano de **1,1%** (pior dia 3,0%) |
| Pico de espera na churrasqueira | erro mediano de **10%**; em 90% dos dias, abaixo de 28% |
| **Dias aprovados em todos os critérios** | **41 de 42** |

No dia que não passou em tudo (nº 1444), o churrasqueiro saiu num momento mais calmo. A fila cresceu devagar e só passou da meta às 12h40, um minuto antes de ele voltar, com pico real de 2,7 min. Quando o painel procurou a causa, o balcão já atendia no ritmo normal. Por isso ele viu a fila, mas atribuiu o atraso a "muita gente chegando de uma vez" em vez de "falta de churrasqueiro". Foi o caso de menor efeito no cliente entre todos os dias com problema.

## Perguntas difíceis e as nossas respostas

**"O cliente vai perceber alguma coisa?"**
Não. A célula de carga fica embaixo da borda da cuba, e o buffet continua igual. Ninguém passa por catraca nem é identificado.

**"E a água quente do banho-maria? Ela não muda o peso?"**
Depende de como o banho-maria do Bovinu's aquece, e isso ainda precisa ser confirmado no restaurante. Se for a vapor, a cuba não encosta na água e não há o que fazer. Se for com água e o nível ficar parado, o efeito é constante e sai na calibração. Se o nível variar, cada 1 mm de água muda a leitura de uma cuba GN 1/1 em cerca de 150 g. A solução avaliada para esse caso está em [docs/banho-maria-nivel-da-agua.md](docs/banho-maria-nivel-da-agua.md), fora do escopo deste projeto. O efeito do calor sobre a célula também vai ser medido no piloto.

**"E quando dois clientes se servem ao mesmo tempo?"**
Se o peso não parar entre um e outro, o detector conta **uma porção**. O total em gramas continua certo, e é ele que entra no custo e na previsão de reposição.

**"As câmeras não ferem a privacidade (LGPD)?"**
As câmeras só **contam** pessoas numa área e numa linha virtual. Não há reconhecimento facial nem identificação de ninguém. A comanda já é anônima.

**"Precisa trocar o sistema do restaurante?"**
Não. O Softcom continua sendo a fonte oficial de pedidos, peso e pagamento. O BuffetIQ só **lê** esses dados. A forma exata de ler ainda precisa ser combinada com a JS Softcom.

**"Por que não colocar uma câmera na balança para ver o prato?"**
Porque o balanço de massa já dá a carne de graça, com erro mediano de 1,1% nos testes. Se o mix do prato mostrar valor no piloto, a câmera na balança é o próximo passo.

**"Quanto custa?"**
A estimativa de mercado para o piloto é de **R$ 6 a 10 mil** (tabela abaixo), dentro da faixa que o restaurante citou. Os preços ainda precisam de cotação.

**"Os números do painel são reais?"**
Ainda não: são de um dia simulado, calibrado com o que o restaurante contou na live. O que já funciona de verdade é o caminho dos dados: o ESP32 no Wokwi manda os eventos, o painel recebe na hora e o banco grava.

### Outras limitações que conhecemos

- A espera estimada supõe que o ritmo atual continua. Quando o churrasqueiro volta ao balcão, a espera real cai alguns minutos antes da estimada.
- "Prato encalhado" compara o consumo com o normal do prato. No piloto, esse normal será a média das últimas semanas no mesmo dia da semana. No protótipo, é o valor de referência do cardápio.
- A carne estimada inclui molhos e itens sem sensor, cerca de 3% do peso.
- Se a conexão cair, o ESP32 reconecta sozinho em poucos segundos, mas os eventos desse intervalo não ficam guardados. No piloto, ele precisa guardar os eventos e reenviar quando a rede voltar.
- O servidor MQTT da demonstração é público. No piloto, ele fica no mini PC do restaurante, com senha, numa rede Wi-Fi só dos sensores.

## Custo do piloto (estimativa de mercado, precisa de cotação)

| Item | Faixa |
|---|---|
| Mini PC servidor (MQTT, banco, painel e YOLO) | R$ 2.500 a 4.000 |
| Piloto com 6 a 8 cubas (célula inox IP67 + HX711 + ESP32) | R$ 1.500 a 3.000 |
| 3 pontos de fila com ESP32 + ToF (no lugar das câmeras ou junto com elas) | R$ 450 a 750 |
| Leitor de código de barras na recepção | R$ 150 a 300 |
| Balança com saída de dados + tablet (reposição manual, opcional) | R$ 1.400 a 2.300 |
| Software (Mosquitto, PostgreSQL, Grafana, YOLO) | R$ 0 (código aberto) |
| **Total** | **R$ 6 a 10 mil** |

## Próximos passos (piloto de 1 mês)

1. Instalar células de carga em 6 a 8 cubas: os pratos quentes mais caros, mais arroz e feijão como referência.
2. Colocar o leitor de comanda na recepção e conseguir acesso de leitura aos dados do Softcom.
3. Rodar o YOLO nas câmeras da entrada e da churrasqueira.
4. Calibrar no próprio restaurante: o ritmo normal da churrasqueira, o normal de cada prato e o efeito do calor nas células.
5. Se o mix do prato mostrar valor, ampliar para mais cubas ou colocar uma câmera na balança.

## Para quem vai rodar o código

### O que tem neste repositório

```
painel/            painel web (abre direto no navegador, sem instalar nada)
  index.html         para o gerente: "Agora" e "Resumo do dia"; para a demonstração: "Ao vivo · ESP32" e "Como testamos"
  testes.html        roda os testes de resposta conhecida em 42 dias simulados
  js/simulador.js    gera um almoço inteiro, segundo a segundo, com o gabarito separado dos sensores
  js/detector.js     detector de porções/reposições (o mesmo algoritmo do ESP32)
  js/indicadores.js  todos os indicadores, calculados só com os dados dos sensores
  js/validacao.js    compara os indicadores com o gabarito
  js/aovivo.js       recebe o ESP32 do Wokwi por MQTT (WebSocket)
wokwi/             ESP32 simulado: sketch.ino, diagram.json, libraries.txt e instruções
banco/             gravar_eventos.py (grava os eventos do ESP32 num banco SQLite), schema.sql (tabelas do PostgreSQL do piloto) e consultas.sql (cada indicador em SQL)
ferramentas/       rodar-testes.js (os mesmos testes pelo terminal, com Node.js)
docs/              apresentação (5 slides, PDF), análise das três ideias (PDF) e as soluções complementares
prints/            capturas de tela do painel
```

### Comandos

- **Testes:** abra `painel/testes.html` e clique em *Rodar*, ou no terminal: `node ferramentas/rodar-testes.js`.
- **ESP32 no Wokwi:** siga [wokwi/README.md](wokwi/README.md). São 3 cubas, cada uma com a sua célula de carga. No Monitor Serial, digite o número da cuba e o peso (`1+2300`, `2-150`…).
- **Banco gravando ao vivo:** com Python 3, rode `pip install -r banco/requirements.txt` e depois `python banco/gravar_eventos.py`. Ele escuta o mesmo tópico MQTT do painel e grava cada evento das cubas e da fila em `banco/buffetiq.db` (SQLite), além de uma leitura de peso e temperatura de cada cuba a cada 30 s. Deixe rodando enquanto mexe no Wokwi e depois veja o que ficou salvo com `python banco/gravar_eventos.py --resumo`. O código foi adaptado de um consumidor MQTT feito pelo Renato, da equipe.
- **Banco do piloto (PostgreSQL):** crie as tabelas com [banco/schema.sql](banco/schema.sql), baixe os CSV na aba **Como testamos** (bloco "Tabelas para o banco") e rode [banco/consultas.sql](banco/consultas.sql).
- **Publicar no GitHub Pages:** *Settings → Pages → Branch: main, pasta / (root)*. O `index.html` da raiz abre o painel.

## Pequeno glossário

- **Cuba:** a travessa de inox do buffet onde fica cada prato.
- **Banho-maria:** o balcão aquecido onde as cubas ficam encaixadas.
- **Célula de carga:** o sensor que mede peso. **HX711** é o pequeno circuito que lê a célula.
- **ESP32:** a pequena placa com Wi-Fi que funciona como o "cérebro" de cada sensor.
- **Wokwi:** simulador de eletrônica que roda no navegador.
- **MQTT:** um jeito simples de mandar mensagens curtas pela rede. É por ele que cada evento chega ao painel e ao banco.
- **Balanço de massa:** a conta que estima a carne do prato: o peso na balança menos o que saiu das cubas.
- **YOLO:** um programa de visão computacional que conta pessoas nas imagens das câmeras.
- **Comanda:** o cartão de 4 números com código de barras que o cliente recebe na porta.
- **Softcom:** o sistema do restaurante, que guarda o peso, os pedidos e o pagamento de cada comanda.

## Equipe

**Largatixa Tropical**

| Integrante | RA |
|---|---|
| Lucas Felipe do Carmo | 2026106782 |
| Thiago Araújo Linhares Fidelis | 2025200106 |
| Renato Guedes da Fonseca | 2026105211 |

## Licença

Copyright (C) 2026 Lucas Felipe do Carmo, Thiago Araújo Linhares Fidelis e Renato Guedes da Fonseca (equipe Largatixa Tropical).

O BuffetIQ é software livre, sob a [GNU General Public License v3.0](LICENSE). Em resumo: qualquer pessoa pode usar, estudar, modificar e até vender o projeto, desde que mantenha o crédito da equipe. Quem distribuir uma versão modificada precisa liberar o código dela com a mesma licença. O que vale é o texto completo, no arquivo [LICENSE](LICENSE).

O arquivo `painel/vendor/mqtt.min.js` é da biblioteca [MQTT.js](https://github.com/mqttjs/MQTT.js) e segue a licença MIT dela.

# Pesagem na cozinha com botão

Solução complementar do BuffetIQ, de baixo custo e sem nenhum sensor no balcão quente. Ela registra o que a cozinha manda para o buffet e o que volta.

> **Não foi testada fisicamente.** Os custos são as estimativas de mercado do [README](../README.md) e precisam de cotação.
> Marcações: **[Fundamentado]** vem da física, de componentes conhecidos ou do código do protótipo; **[Hipótese]** depende de algo que não conhecemos; **[A validar]** precisa de teste físico.

## Como funciona

1. Antes de mandar uma cuba de reposição para o salão, o cozinheiro coloca a cuba na balança da cozinha. A balança desconta o peso da cuba vazia.
2. Ele aperta o botão do prato, ou toca no prato num tablet.
3. O sistema registra o prato, os quilos e a hora. Quando uma cuba volta com sobra, ele pesa de novo e aperta "sobra".

## O que entrega

- Quantas vezes cada prato foi reposto, que é o número que o restaurante pediu na live, e quantos quilos saíram.
- Quanto voltou para a cozinha, ou seja, o desperdício por prato.
- Base para planejar a produção por dia da semana.
- No fim do dia: quilos enviados − quilos que voltaram = quilos servidos de cada prato. Com o peso total dos pratos que já está no Softcom, dá para estimar a carne do dia pelo mesmo balanço de massa do protótipo, só que no dia inteiro e não em tempo real. [Fundamentado: é a mesma conta do protótipo]

## O que não entrega

- O nível das cubas e o alerta de reposição durante o almoço.
- As porções por cliente ao longo do serviço.
- Nada sobre filas.

## Duas formas de montar

- **Balança comercial com saída de dados e um tablet.** O README estima de R$ 1.400 a 2.300; precisa de cotação.
- **Versão montada com a mesma arquitetura do protótipo:** ESP32 + HX711 + uma célula de carga de plataforma + botões e um display pequeno, publicando no mesmo MQTT do painel.
  - O custo precisa ser cotado.
  - Precisa de uma superfície própria para alimento e de calibração com peso conhecido.
  - Os eventos seguiriam o padrão de tópicos que o painel já recebe (por exemplo, um evento de reposição com prato e gramas). É uma proposta, **ainda não implementada**.

## Riscos

- Depende de alguém pesar e apertar o botão no pico, justamente quando há mais reposições e menos tempo. [Hipótese: medir quantas reposições foram registradas na primeira semana]
- Apertar o botão do prato errado.
- Alguns segundos a mais por reposição.

## Quando faz sentido

- Como primeiro passo barato, sem nenhum sensor no balcão quente.
- Junto com a balança em cada cuba, para conferir os números dela: o que saiu da cozinha tem que bater com o que as cubas receberam.

## Testes antes de adotar

1. Uma semana de uso na cozinha: quantas reposições foram registradas, comparadas com as que aconteceram (contagem manual de um dia).
2. Conferir a balança com pesos conhecidos no começo de cada semana.
3. Perguntar à equipe da cozinha onde o passo atrapalha e ajustar o lugar da balança e dos botões.

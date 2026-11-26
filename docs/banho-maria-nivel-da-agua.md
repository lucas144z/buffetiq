# Nível da água do banho-maria

> **Ponto em aberto, fora do escopo do projeto.** Só vale se o banho-maria do Bovinu's aquecer com água em contato com as cubas. Se for a vapor, nada disto é necessário. Fica registrado para o restaurante decidir depois.

Avaliação da proposta de manter o nível da água do banho-maria com uma **boia mecânica com válvula de reposição automática**, com uma **chave de nível baixo** opcional como alarme. Sem ela, o protótipo fica como está (veja a parte "Se o restaurante não quiser investir").

> **Nada aqui foi testado fisicamente.** Os números são cálculos a partir da medida da cuba GN 1/1 e dos parâmetros do firmware.
> Marcações: **[Fundamentado]** vem da física, do funcionamento conhecido de um tipo de componente ou do código do protótipo; **[Hipótese]** depende de algo que não conhecemos (o equipamento do restaurante, a rotina da equipe, o produto escolhido); **[A validar]** precisa de teste físico.

## Por que o nível da água importa

- A parte da cuba que fica dentro da água é empurrada para cima (empuxo), e a balança marca menos. O empuxo é igual ao peso da água que a cuba desloca. [Fundamentado: princípio de Arquimedes]
- A cuba fica apoiada pela borda, numa altura fixa. A célula cede só uma fração de milímetro. Por isso, com o nível da água parado, o empuxo é constante e sai na calibração, porque a tara é medida com a cuba vazia já dentro da água. [Fundamentado]
- O que muda o empuxo é o **nível da água**. A cuba GN 1/1 mede 530 × 325 mm (padrão Gastronorm). A parte dentro da água é um pouco menor, porque as paredes afinam: uns 0,15 a 0,17 m². Com a água a cerca de 80 °C (0,97 kg por litro), **cada 1 mm de nível muda a leitura em cerca de 145 a 165 g**. [Fundamentado como cálculo; o valor exato é A validar]

**O que isso significa para o detector do ESP32** (parâmetros do `wokwi/sketch.ino`):

- O detector só aceita uma leitura quando o peso varia menos de 8 g em 2,5 segundos.
- Uma mudança de 12 g ou mais vira evento.
- Mudanças menores que isso são acompanhadas como deriva lenta: a referência anda 5% a cada leitura, com 10 leituras por segundo. [Fundamentado: código]
- Consequência: uma mudança **rápida** de só 0,1 mm no nível (uns 15 g) já aparece como evento. Se o nível subir, a leitura cai, e isso pode ser lido como uma porção falsa. [Fundamentado como cálculo]
- Uma mudança **lenta** é acompanhada sem gerar evento. O limite fica na casa de 0,5 a 1 mm por minuto e depende do ruído real da célula. [Cálculo; A validar]

## Antes de tudo: as cubas do Bovinu's encostam na água?

- Há banho-maria em que a água envolve o fundo das cubas, e há os que aquecem só com vapor ou ar quente, sem a cuba tocar a água.
- **Não sabemos qual é o do Bovinu's Augusta.** Se as cubas não encostam na água, não existe empuxo, e este documento inteiro é desnecessário.
- **É a primeira coisa a confirmar numa visita ou por foto.** [A validar]

## A boia mecânica serve para banho-maria?

Serve, com cuidados. O que pesa:

| Ponto | O que sabemos | Marcação |
|---|---|---|
| Temperatura | A água do banho-maria fica bem acima de 60 °C, porque a comida precisa ficar acima disso. Boias plásticas de caixa d'água são feitas para água fria. Para esse uso, o corpo da válvula precisa ser de latão ou inox e a boia de inox, com temperatura máxima conferida na ficha do fabricante. | Princípio: Fundamentado. Produto específico: A validar |
| Vapor | A boia é mecânica e não tem eletrônica. O vapor afeta mais os sensores eletrônicos do que a boia. | Fundamentado |
| Gordura e calcário | A água recebe respingos. A água quente forma mais calcário. As duas coisas podem travar a boia, aberta ou fechada. | Calcário: Fundamentado. Gordura: Hipótese |
| Higiene | A água do banho-maria não toca a comida, mas a boia precisa sair fácil para limpeza. A rotina de esvaziar e limpar o banho-maria no fim do dia precisa ser confirmada com o restaurante. | Hipótese |
| Instalação hidráulica | Precisa de um ponto de água no balcão. A saída da válvula tem que ficar acima do nível máximo, com folga, para a água do banho-maria nunca voltar para o encanamento (separação atmosférica). Também precisa de um ladrão ligado ao esgoto, caso a válvula trave aberta. Instalação por encanador. | Fundamentado como prática; viabilidade no balcão: A validar |
| Água fria entrando | A água nova entra fria e esfria o banho perto da entrada. Vazão baixa e entrada longe das cubas reduzem o efeito. | Princípio: Fundamentado. Se a comida continua acima de 60 °C: A validar |

## Que boia e que válvula

Uma combinação simples. São tipos de componente conhecidos, mas o modelo e o fornecedor ainda precisam ser escolhidos:

- **Válvula de boia de alavanca** com corpo de latão ou inox e boia de inox, especificada para água quente e com regulagem de nível.
- **Restritor de vazão ou registro de agulha** antes da válvula, para a água entrar devagar. É a peça mais importante para não atrapalhar as balanças (veja a próxima seção).
- A boia num **canto calmo**: atrás de uma chapa perfurada ou num pote lateral ligado ao banho-maria (vasos comunicantes). Fica longe das cubas e das bolhas, e é mais fácil de limpar. [Hipótese de montagem]
- **Ladrão** e **separação atmosférica**, como na tabela acima.

## A reposição automática atrapalha a leitura das balanças?

Pode atrapalhar, e o jeito de evitar é controlar a **velocidade** com que a água entra.

- Uma válvula de boia abre aos poucos quando o nível desce. Com evaporação lenta, ela tende a ficar num fio de água quase contínuo. [Fundamentado: princípio de funcionamento]
- Atrito, gordura ou calcário podem fazer a válvula abrir aos trancos. Um tranco que sobe o nível em 0,5 mm em poucos segundos mudaria a leitura em uns 75 g, e o detector poderia contar uma porção falsa. [Cálculo; o comportamento real da válvula é A validar]
- **Com o restritor de vazão, até um tranco vira subida lenta**, porque a água só entra até um limite.
  - Exemplo de dimensionamento: num banho-maria de 0,6 m² (valor de exemplo, não medido), para o nível subir no máximo 0,5 mm por minuto, a vazão precisa ficar abaixo de 0,3 litro por minuto.
  - Essa vazão ainda precisa repor o que evapora; a taxa de evaporação é desconhecida.
  - [Cálculo com área suposta; A validar]
- Conclusão: a boia com restritor **tende** a manter o empuxo estável o bastante para o detector. Isso é uma hipótese, e só um teste com a balança lendo durante horas confirma.

## Sensor eletrônico: redundância ou não?

Com a boia funcionando, o nível fica quase parado, e o maior risco passa a ser **falha**:

- **Boia travada fechada:** a água acaba, e a comida pode esfriar abaixo de 60 °C. É um risco de segurança alimentar.
- **Boia travada aberta:** a água transborda. O ladrão resolve.

Por isso, a recomendação é usar o sensor eletrônico **como alarme, não como correção**:

| Tipo de sensor | Para que serve aqui | Observação |
|---|---|---|
| **Chave de nível com boia (inox, contato magnético)** | alarme de nível baixo: liga ou desliga num ponto | simples, vai numa entrada digital do ESP32; conferir a temperatura máxima na ficha [A validar]. **É a opção recomendada.** |
| Eletrodos de condutividade, como em caldeiras | detectar se a água encosta num ponto | calcário e gordura podem atrapalhar [Hipótese] |
| Sensor de pressão com tubo de ar | nível contínuo, com a eletrônica fora da água quente | para corrigir o empuxo, precisaria medir décimos de milímetro (0,1 mm ≈ 15 g). É difícil para sensor barato [Hipótese; A validar] |
| Ultrassom | nível contínuo | vapor, condensação no sensor e a variação da velocidade do som com a temperatura atrapalham [Fundamentado em princípio]. **Não recomendado.** |

A **boia sozinha resolve a evaporação** [Hipótese], mas não avisa quando falha. A chave de nível baixo é barata e cobre a falha que importa, a falta de água.

Corrigir o empuxo com um sensor de nível contínuo exige uma resolução que provavelmente não cabe numa solução de baixo custo. Uma alternativa sem peça nova é comparar as cubas do mesmo banho-maria: o cliente se serve de uma cuba por vez, e a água muda todas ao mesmo tempo, na proporção do tamanho de cada uma. [Hipótese; A validar]

## Como encaixa na arquitetura atual

**Nada muda no essencial:** HX711, detector, MQTT e painel continuam iguais. É um sensor a mais, publicando no mesmo padrão de tópicos.

- **Hardware:** a chave de nível baixo vai numa entrada digital livre do mesmo ESP32 que lê as cubas daquele banho-maria. O ESP32 do Wokwi ainda tem pinos livres, como o GPIO 27.
- **Firmware** (proposta, **não implementada**): ler a chave com filtro de uns 10 segundos, para ondas e bolhas não dispararem o alarme. Publicar dois tópicos:
  - `…/banho/1/status`, retido, com `{"nivel":"ok"}` ou `{"nivel":"baixo"}`;
  - `…/banho/1/evento`, quando o estado muda.
- **Painel** (proposta, **não implementada**):
  - na aba **Agora**, um cartão crítico: "Banho-maria com pouca água — confira a boia antes que a comida esfrie";
  - na aba **Ao vivo**, uma linha com o nível ao lado da temperatura;
  - no **Resumo do dia**, quantas vezes o nível ficou baixo.
- **Banco:** os eventos do banho-maria entram na tabela de eventos, como um tipo novo.

## Se o restaurante não quiser investir: fica como está

- A tara é feita com a cuba vazia na água, no nível de trabalho, no começo do serviço.
- O detector já acompanha a evaporação lenta. As porções continuam certas, mas o total de comida na cuba se desvia uns 150 g a cada milímetro que evapora. A velocidade da evaporação é desconhecida. [Fundamentado: código e cálculo; taxa A validar]
- Regra de operação: completar a água devagar, ou só quando a cuba estiver fora, na troca. [Hipótese: depende da rotina da equipe]

## Limitações que ficam documentadas

- Nenhum teste físico foi feito. Os números deste documento são cálculos a partir da medida da cuba GN 1/1 e dos parâmetros do firmware.
- Precisa de obra hidráulica no balcão, o que depende da estrutura do restaurante e de aprovação. O custo precisa ser cotado.
- A folga de abertura da válvula (de quanto o nível desce antes de ela abrir) é desconhecida. Calcário e gordura podem travar a boia.
- Sensores baratos de nível contínuo provavelmente não têm resolução para corrigir o empuxo. Aqui, eles servem como alarme.
- Cubas de tamanhos diferentes (GN 1/1, 1/2, 1/3) têm sensibilidades diferentes ao nível da água.
- O simulador do protótipo não modela empuxo nem nível de água.

## Testes necessários antes de dizer que funciona

1. **As cubas encostam na água?** Visita ou foto do banho-maria do Bovinu's: tipo, profundidade da água, temperatura.
2. **Sensibilidade real:** uma cuba GN 1/1 sobre as células, no banho quente. Colocar volumes conhecidos de água, medir o nível com régua ou paquímetro e anotar os gramas por milímetro.
3. **Boia com restritor, quente:** 4 horas com a balança lendo e ninguém mexendo na cuba. Registrar o nível e a leitura. Rodar o detector do firmware nesses dados e contar os eventos falsos. A meta é zero.
4. **Evaporação e vazão:** medir quanto o banho perde por hora e acertar o restritor para repor isso sem passar do limite de subida do nível.
5. **Temperatura:** com a água nova entrando, conferir com o DS18B20 e com um termômetro na comida que ela continua acima de 60 °C.
6. **Falhas:** fechar a água e ver se o alarme de nível baixo dispara antes de faltar água. Testar o ladrão com a válvula aberta.
7. **Manutenção:** um mês de uso, inspecionando a boia toda semana (calcário, gordura), para definir a rotina de limpeza.
8. **Materiais:** conferir na ficha do fabricante a temperatura máxima da válvula, da boia e da chave de nível.

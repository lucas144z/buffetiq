# Soluções do BuffetIQ

O BuffetIQ é montado em partes. Cada parte resolve um pedaço do problema com um nível diferente de investimento, e o restaurante escolhe até onde quer ir.

> **Só o protótipo foi testado, e em simulação** (veja o [README](../README.md)). As partes marcadas como "só documentada" são propostas e não foram testadas. Os custos são estimativas de mercado e precisam de cotação.

| Parte | O que mede | Investimento | Situação | Onde está |
|---|---|---|---|---|
| **Balança em cada cuba** | porções, reposições, sobra e nível da cuba em tempo real; mix do prato por balanço de massa | R$ 1.500 a 3.000 para 6 a 8 cubas | no protótipo: simulada e no Wokwi | [README](../README.md) e [wokwi/README.md](../wokwi/README.md) |
| **Fila contada sem barreira** (câmeras ou sensores no teto) | espera na fila e desistências na porta | câmeras: software no mini PC; sensores: R$ 450 a 750 | no protótipo: simulada e no Wokwi | [README](../README.md) |
| **Pesagem na cozinha com botão** | quantas vezes cada prato foi reposto, quantos kg saíram e quanto voltou | R$ 1.400 a 2.300 com balança comercial e tablet | só documentada | [pesagem-na-cozinha.md](pesagem-na-cozinha.md) |

## Como as partes se combinam

- **Mais barato:** pesagem na cozinha + fila contada pelas câmeras que já existem. Não põe nenhum sensor no balcão quente.
- **O que o protótipo mostra:** balança em cada cuba + fila contada sem barreira. Tudo automático e em tempo real.

## Ponto em aberto: a água do banho-maria

Depende de como o banho-maria do Bovinu's aquece, e isso ainda precisa ser confirmado no restaurante:

- **A vapor:** as cubas não encostam na água, não há empuxo e não há nada a fazer.
- **Com água:** com o nível parado, o empuxo é constante e sai na calibração. Para o caso de o nível variar, há uma solução avaliada (boia de inox com restritor de vazão e chave de nível baixo) em [banho-maria-nivel-da-agua.md](banho-maria-nivel-da-agua.md).

Essa solução **não faz parte do escopo deste projeto**. Fica registrada para o restaurante decidir depois.

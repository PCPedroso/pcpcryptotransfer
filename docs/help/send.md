---
id: send
title: Enviar Stablecoin
sectionId: send
category: tela
access: carteira_conectada
summary: Como simular e enviar USDC ou USDT para contatos salvos com referência em R$, trava de cotação de 45s e execução direta na sua carteira.
lastUpdated: 2026-11-30
keywords:
  - enviar
  - transferencia
  - trava de cotacao
  - 45 segundos
  - carencia
  - contato
  - eth_call
---

# Enviar Stablecoin

## O que é e para que serve

A tela **Enviar Stablecoin** permite enviar `USDC` ou `USDT` diretamente da sua carteira Web3 para um contato previamente cadastrado, informando o valor desejado em **R$** ou na **quantidade de token**, com cálculo transparente da taxa de serviço em dólar e real antes da assinatura on-chain.

## O que é possível fazer aqui

- **Simular valores livremente (mesmo sem carteira)**: Alterne entre entrada em `R$` ou em token (`USDC`/`USDT`), teste redes e confira a conversão estimada pela cotação vigente.
- **Selecionar contato e token oficial**: Escolha um contato ativo (a rede é herdada do cadastro do contato) e selecione o token nativo disponível naquela rede.
- **Consultar saldo da rede selecionada**: Veja o saldo disponível do token escolhido e do ativo de gás nativo (`ETH` ou `POL`) antes de revisar, com alerta automático caso o gás esteja zerado.
- **Travar cotação por 45 segundos**: Ao clicar para revisar o envio, o servidor gera uma trava de cotação (`quoteLock`) válida por `45` segundos e executa uma simulação prévia (`eth_call` + estimativa de gás).
- **Assinar envio na carteira e registrar hash**: Você confirma a transação ERC-20 diretamente na sua carteira; após o envio, o hash é registrado e acompanhado pelo indexador até atingir as confirmações exigidas da rede.

## Regras, limites, taxas e prazos aplicáveis

- **Carência de contato novo**: Contatos recém-cadastrados permanecem em carência por **24 horas**, com limite máximo de **R$ 300,00** por operação até o término desse prazo.
- **Trava de cotação**: Válida por **45 segundos** (`QUOTE_LOCK_SECONDS = 45`). Se expirar antes da confirmação da intenção, é necessário gerar uma nova trava.
- **Taxa padrão de envio**: `0,50%` (`50 bps`), com piso de `US$ 0,05` (`50.000` micro-USD) e teto por operação de `US$ 5,00`, respeitando sempre o teto máximo absoluto de código de **2,00%** (`HARD_MAX_FEE_BPS = 200`). A taxa **não** é descontada do destinatário; ela é lançada na sua fatura de taxas.
- **Limites por nível**: Respeita os três eixos do seu nível atual (`por operação`, `janela móvel de 24h` e `janela móvel de 30 dias`).
- **Bloqueios automáticos**: Envios são bloqueados se o *circuit breaker* de cotação estiver ativo, se houver fatura vencida, se o teto de taxa pendente do nível tiver sido atingido, se houver taxa aberta além da idade máxima ou se o modo de manutenção (*kill-switch*) estiver ligado.
- **Padrão de atenção (fracionamento)**: Realizar `3` ou mais envios em 24h com valores entre `70%` e `100%` do limite por operação gera evento automático de atenção (`STRUCTURING_PATTERN`) para análise administrativa.

## Perguntas frequentes

**O destinatário recebe o valor descontado da taxa do aplicativo?**
Não. A transferência on-chain envia o valor integral ao contato selecionado. A taxa de serviço é registrada em sua fatura periódica na aba `Faturas e Taxas`.

**Por que não consigo enviar mais de R$ 300,00 para um contato que acabei de adicionar?**
Todo contato novo passa por uma janela de proteção de 24 horas limitada a R$ 300,00 para mitigar riscos de endereço errado ou engenharia social. Após 24h, o contato passa ao status ativo com os limites completos do seu nível.

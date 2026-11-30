---
id: invoices
title: Faturas e Taxas
sectionId: invoices
category: tela
access: carteira_conectada
summary: Acompanhe o extrato detalhado de taxas acumuladas, prazos de fechamento por nível, conciliação e quitação FIFO via carteira.
lastUpdated: 2026-11-30
keywords:
  - faturas
  - taxas
  - fifo
  - teto pendente
  - vencida
  - conciliacao
  - tesouraria
---

# Faturas e Taxas

## O que é e para que serve

A tela **Faturas e Taxas** centraliza a cobrança pós-paga das taxas de serviço da plataforma. Em vez de reter parte da stablecoin enviada ao destinatário em cada transferência, as taxas são registradas em dólar (`micro-USD`) e real no seu **extrato de taxas (`fee_entries`)**, agrupadas em **faturas periódicas** e quitadas diretamente para a tesouraria oficial.

## O que é possível fazer aqui

- **Acompanhar resumo do ciclo atual**: Veja o valor aberto/fechado a quitar, a contagem de dias em relação à idade máxima de taxa aberta e o consumo do teto de taxa pendente do seu nível.
- **Consultar faturas periódicas**: Acompanhe datas de início, fechamento, vencimento, valor total, valor já pago e status (`aberta`, `fechada`, `paga`, `vencida`).
- **Auditar extrato detalhado de taxas**: Veja cada lançamento vinculado a um envio (`send`) ou cobrança paga (`charge`), com valor base em R$, alíquota aplicada em `bps`, valor em `US$` e em `R$`.
- **Quitar fatura (parcial ou total)**: Clique para quitar, informe o valor em `R$`, escolha rede e token oficial, assine o `StepUpAction` (`pagar_fatura`) e envie a transação diretamente para o endereço de tesouraria da rede selecionada.

## Regras, limites, taxas e prazos aplicáveis

- **Parâmetros padrão de taxa e teto absoluto**:
  - Envio simples (`send`): `0,50%` (`50 bps`), piso `US$ 0,05`, teto `US$ 5,00`.
  - Cobrança recebida (`charge`): `1,00%` (`100 bps`), piso `US$ 0,05`, teto `US$ 10,00`.
  - **Teto absoluto no código**: Nenhuma política administrativa pode ultrapassar **2,00%** (`HARD_MAX_FEE_BPS = 200`).
- **Ciclos de fechamento, carência para pagamento, idade máxima e teto pendente por nível**:
  - `N0 Início`: fecha a cada `7` dias · `+3` dias para pagar · idade máxima de taxa `10` dias · teto pendente `R$ 25,00`.
  - `N1 Ativo`: fecha a cada `15` dias · `+5` dias para pagar · idade máxima de taxa `20` dias · teto pendente `R$ 100,00`.
  - `N2 Confiável`: fecha a cada `25` dias · `+5` dias para pagar · idade máxima de taxa `30` dias · teto pendente `R$ 400,00`.
  - `N3 Verificado`: fecha a cada `25` dias · `+5` dias para pagar · idade máxima de taxa `30` dias · teto pendente `R$ 1.500,00`.
  - `N4 Sob análise`: fecha a cada `25` dias · `+5` dias para pagar · idade máxima de taxa `30` dias · teto pendente `R$ 5.000,00`.
- **Abatimento FIFO**: Pagamentos registrados na fatura quitam os lançamentos em aberto do **mais antigo para o mais novo** (*First-In, First-Out*).
- **Bloqueios por inadimplência ou acúmulo**: Fatura `vencida`, taxa aberta acima da idade máxima do nível ou saldo pendente igual/acima do teto pendente bloqueiam novos envios e novas cobranças até a quitação.
- **Ciclo sem movimento**: Se uma fatura aberta encerrar o período com saldo `0`, ela é renovada automaticamente sem gerar cobrança vazia.

## Perguntas frequentes

**Preciso esperar a fatura fechar para pagar?**
Não. Você pode quitar parcialmente ou integralmente uma fatura ainda aberta a qualquer momento, inclusive para liberar o teto de taxa pendente ou cumprir o requisito de zero pendências para subir de nível.

**Por que minhas novas operações foram bloqueadas mesmo sem fatura vencida?**
Verifique se você atingiu o **teto de taxa pendente** do seu nível (por exemplo, `R$ 25,00` no `N0`) ou se possui alguma taxa aberta acima da **idade máxima** em dias. Quitar a fatura aberta libera as operações imediatamente.

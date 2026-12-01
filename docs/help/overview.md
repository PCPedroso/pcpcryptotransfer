---
id: overview
title: Visão Geral
sectionId: overview
category: tela
access: publico_logado
summary: Painel principal com resumo de saldos USDC/USDT por rede, cotação USD/BRL, fatura em aberto, limite 24h e atalhos rápidos.
lastUpdated: 2026-11-30
keywords:
  - visao geral
  - saldos
  - usdc
  - usdt
  - cotacao
  - atalhos
  - dashboard
---

# Visão Geral

## O que é e para que serve

A **Visão Geral** é a tela inicial após o login. Ela reúne em um único lugar seus saldos de stablecoins (`USDC` e `USDT`) nas redes oficiais suportadas, a cotação de referência `USD / BRL`, o resumo da fatura de taxas em aberto, seu limite disponível nas últimas 24 horas, cobranças pendentes e transferências recentes.

## O que é possível fazer aqui

- **Consultar saldos nativos por rede (com carteira conectada)**: Visualize o total consolidado de `USDC` e `USDT`, a estimativa aproximada em R$, o detalhamento por rede oficial (`Base`, `Polygon`, `Arbitrum` e `Optimism`) e o cartão **Saldo de Gás por Rede (ETH e POL)** com aviso quando o saldo de gás estiver zerado e botão **Atualizar saldos**.
- **Explorar em Modo visualização (sem carteira conectada)**: O painel exibe o cartão informativo de saldos orientando a conexão pelo topo, mantém visível a cotação `USD / BRL` em tempo real e oferece acesso direto às telas de **Faturas e regras**, **Limites**, **Cobranças** e **Ações Rápidas**.
- **Usar Ações Rápidas**: Atalhos diretos para **Enviar USDC ou USDT em R$**, **Cobrar usuário vinculado**, **Novo vínculo** e **Novo contato**.
- **Acompanhar alertas de bloqueio operacional**: Caso exista alguma restrição ativa (como fatura vencida, teto de taxa pendente ou conta congelada), um banner de alerta vermelho aparece no topo com atalho direto para **Ver Faturas**.

## Regras, limites, taxas e prazos aplicáveis

- **Apenas emissores oficiais**: Os saldos exibidos consideram somente contratos nativos/oficiais (`Circle` para USDC e `Tether/USDT0` para USDT). Tokens ponteados não são exibidos nem aceitos.
- **Redes sem emissor nativo**: Na rede `Base` aparece apenas `USDC` (USDT ponteado não é suportado); em `Polygon`, `Arbitrum` e `Optimism` ambos `USDC` e `USDT` nativos são suportados.
- **Cotação de referência**: A atualização ocorre a cada `60` segundos durante o pregão comercial (`Seg–Sex · 09h–18h BRT`). Se o *circuit breaker* estiver ativo, o indicador de cotação sinaliza o bloqueio.
- **Indicador de nível**: A cor do ícone de carteira na barra superior e na tela de limites reflete seu nível atual (`N0` a `N4`).

## Perguntas frequentes

**Por que aparece "Não suportado (sem emissor nativo)" em alguma rede dentro do cartão de saldo?**
Por segurança contra riscos de ponte, o sistema aceita exclusivamente contratos oficiais emitidos diretamente pela Circle ou Tether naquela rede.

**Por que os valores de fatura e limite 24h aparecem como "—" sem carteira conectada?**
Esses números pertencem a uma carteira específica. Assim que você conectar sua carteira pelo botão no topo da tela, eles passam a ser carregados automaticamente.

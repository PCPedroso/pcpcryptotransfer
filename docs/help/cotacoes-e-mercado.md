---
id: cotacoes-e-mercado
title: Sistema de Cotações, Circuit Breaker e Horário de Mercado
sectionId: null
category: regra
access: publico_logado
summary: Como a cotação USD/BRL é calculada por mediana multi-fonte, quando ocorre a atualização de 60s e como funciona a proteção por circuit breaker.
lastUpdated: 2026-11-30
keywords:
  - cotacao
  - usd brl
  - ptax
  - circuit breaker
  - horario de mercado
  - despeg
  - divergencia
  - trava 45s
---

# Sistema de Cotações, Circuit Breaker e Horário de Mercado

## O que é e para que serve

O módulo de **Cotações e Horário de Mercado** calcula a referência `USD / BRL`, `USDC / BRL` e `USDT / BRL` exibida na barra superior e usada nas simulações e travas de operação. Ele combina múltiplas fontes independentes por **mediana** para evitar distorções pontuais e aciona travas automáticas de segurança (*circuit breaker*) em cenários anômalos.

## O que é possível fazer aqui

- **Acompanhar o anel regressivo na barra superior**: Mostra o tempo restante até a próxima atualização automática e permite forçar uma atualização manual quando aplicável.
- **Visualizar status do mercado comercial**: Indica se o pregão comercial de câmbio (`Seg–Sex · 09h–18h BRT`) está ativo, em pré-abertura, fora do horário comercial ou em fim de semana, além do próximo horário de abertura.
- **Conferir integridade da cotação**: Na Visão Geral e nas telas operacionais, veja quantas fontes responderam, o percentual de divergência entre elas e eventual aviso de *circuit breaker*.

## Regras, limites, taxas e prazos aplicáveis

- **Fontes consultadas**: `AwesomeAPI`, `Coinbase Spot`, `ExchangeRate-API` e `CoinGecko (USDC & USDT)`, com referência informativa `BCB PTAX`.
- **Mínimo de fontes**: São necessárias pelo menos **2 fontes independentes** respondendo; caso contrário, o *circuit breaker* é ativado automaticamente.
- **Frequência e defasagem**:
  - Atualização automática a cada **60 segundos** (`QUOTE_REFRESH_SECONDS = 60`) durante o horário comercial (`Seg–Sex · 09h–18h BRT`).
  - Se a última cotação válida ficar defasada além de **180 segundos** (`QUOTE_STALE_SECONDS = 180`) com o mercado aberto, o *circuit breaker* bloqueia novas travas até nova leitura válida.
- **Divergência máxima**: Se a variação entre a menor e a maior fonte ultrapassar **1,0%** (`QUOTE_MAX_DIVERGENCE_PCT = 1.0`), novos envios e cobranças são pausados por segurança.
- **Banda de paridade (Despeg)**: `USDC` e `USDT` devem permanecer dentro da faixa **0,995 a 1,005 USD** (`PEG_MIN_USD = 0.995`, `PEG_MAX_USD = 1.005`). Fora dessa banda, o *circuit breaker* é acionado.
- **Trava de operação**: Ao revisar um envio ou pagamento de cobrança, a cotação obtida é travada por **45 segundos** (`QUOTE_LOCK_SECONDS = 45`).

## Perguntas frequentes

**Por que o contador de cotação fica parado fora do horário comercial ou no fim de semana?**
O ciclo automático de atualização em 60 segundos acompanha o pregão comercial `America/Sao_Paulo` (`Seg–Sex · 09h–18h BRT`). Fora dessa janela, o sistema preserva a última referência válida sem disparar alertas falsos de defasagem.

**A plataforma garante esse câmbio como uma corretora?**
Não. A cotação é uma **referência informativa** para precificação em R$ e cálculo da taxa; a transferência on-chain acontece diretamente em `USDC` ou `USDT` de carteira para carteira.

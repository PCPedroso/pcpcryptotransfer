---
id: history
title: Histórico
sectionId: history
category: tela
access: carteira_conectada
summary: Consulte em linha do tempo única todos os envios e cobranças, acesse comprovantes no explorer da rede e exporte CSV para apoio fiscal.
lastUpdated: 2026-11-30
keywords:
  - historico
  - csv
  - exportacao
  - apoio fiscal
  - explorer
  - comprovante
---

# Histórico

## O que é e para que serve

A tela **Histórico** consolida em ordem cronológica todas as suas transferências simples e cobranças (emitidas e recebidas), oferecendo filtros rápidos, link direto para o explorador público da blockchain (`Basescan`, `Polygonscan`, `Arbiscan`, etc.) e exportação em **CSV** para organização contábil e apoio fiscal.

## O que é possível fazer aqui

- **Filtrar movimentações**: Alterne entre **Tudo**, **Envios** e **Cobranças**.
- **Verificar status e link da transação**: Confira data/hora, tipo de operação, apelido do contato/contraparte, quantidade de token, equivalente em `R$`, status (`pendente`, `confirmada`, `falhou`, `paga`, `expirada`, `cancelada`, `divergente`) e o hash clicável para o explorador da rede.
- **Exportar CSV**: Com a carteira conectada, baixe um arquivo `.csv` contendo apenas os seus próprios registros e os apelidos privados definidos por você.

## Regras, limites, taxas e prazos aplicáveis

- **Privacidade estrita no CSV**: O arquivo exportado contém exclusivamente os seus lançamentos e os apelidos salvos por você — nunca expõe apelidos atribuídos por terceiros.
- **Requisito de carteira conectada**: Sem carteira conectada, a listagem não exibe dados privados e o botão **Exportar CSV** permanece desabilitado.
- **Rastreabilidade pública**: Toda transação confirmada possui `tx_hash` verificável em rede pública oficial.

## Perguntas frequentes

**O CSV exportado já calcula meu imposto devido?**
Não. O arquivo serve como **apoio fiscal** com datas, valores em R$ na trava da operação, tokens e hashes on-chain para facilitar a apuração com seu contador ou ferramenta fiscal.

**Posso exportar o histórico mesmo sem conectar a carteira?**
Não. Como o histórico e os apelidos descriptografados são vinculados à sessão autenticada da carteira (`SIWE`), é necessário conectá-la pelo botão no topo da tela.

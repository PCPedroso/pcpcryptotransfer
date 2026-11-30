---
id: charges
title: Cobranças
sectionId: charges
category: tela
access: carteira_conectada
summary: Emita cobranças em R$ fixo ou token fixo para usuários vinculados, gere QR Code/link e pague ou cancele cobranças pendentes.
lastUpdated: 2026-11-30
keywords:
  - cobranca
  - qr code
  - link de pagamento
  - fixed_brl
  - fixed_token
  - divergente
  - denunciar
---

# Cobranças

## O que é e para que serve

A tela **Cobranças** permite emitir solicitações de pagamento estruturadas para pessoas ou empresas com quem você já possui um **Vínculo Mútuo ativo**, além de consultar e pagar cobranças recebidas na mesma interface.

## O que é possível fazer aqui

- **Alternar entre Recebidas e Emitidas**: Acompanhe em abas separadas o que você tem a pagar e o que você cobrou.
- **Emitir nova cobrança**:
  - Escolha o vínculo ativo de destino;
  - Defina o modo de valor: **Valor fixo em R$** (`fixed_brl`, convertido no momento do pagamento) ou **Quantidade fixa de token** (`fixed_token` em `USDC` ou `USDT`);
  - Selecione as redes aceitas, a descrição sanitizada e o prazo de validade (em dias);
  - Compartilhe o link público ou o **QR Code** gerado automaticamente.
- **Pagar uma cobrança recebida**: Selecione a rede e o token aceitos, gere a intenção de pagamento com trava de cotação de `45s` e assine a transação ERC-20 na sua carteira. Na **primeira cobrança** em um vínculo, o sistema exige confirmação explícita de segurança.
- **Cancelar ou denunciar**: Quem emitiu pode cancelar cobranças ainda pendentes (sem transação enviada); quem recebeu pode registrar denúncia caso identifique cobrança abusiva ou suspeita.

## Regras, limites, taxas e prazos aplicáveis

- **Pré-requisito obrigatório**: Só é possível emitir cobranças para quem possui **Vínculo Mútuo ativo**.
- **Valor mínimo em R$**: Cobranças em `R$` fixo exigem mínimo de **R$ 5,00** (`MIN_CHARGE_BRL_CENTS = 500`).
- **Vínculo recente (< 48h)**: Nos primeiros **2 dias (48 horas)** após o aceite do vínculo (`LINK_NEW_HOURS = 48`), o limite máximo por cobrança fica reduzido a **50%** do limite por operação do nível do cobrador.
- **Cotas diárias de criação por nível (24h)**:
  - `N0 Início`: até `3` cobranças/dia
  - `N1 Ativo`: até `10` cobranças/dia
  - `N2 Confiável`: até `30` cobranças/dia
  - `N3 Verificado`: até `100` cobranças/dia
  - `N4 Sob análise`: até `200` cobranças/dia
- **Taxa padrão de cobrança**: `1,00%` (`100 bps`), com piso de `US$ 0,05` e teto de `US$ 10,00` (sempre limitado ao teto absoluto de `2,00%`), lançada na fatura de quem **emitiu** a cobrança quando ela é confirmada como paga.
- **Status possíveis**: `pendente`, `paga`, `expirada` (prazo vencido sem pagamento enviado), `cancelada` e `divergente` (quando a transação on-chain reverteu ou não correspondeu ao destinatário/valor exato).

## Perguntas frequentes

**Quem paga a taxa da plataforma em uma cobrança?**
A taxa de serviço da cobrança é lançada na fatura de taxas do **emissor (cobrador)** após a confirmação on-chain. O pagador envia o valor exato da cobrança mais o gás da rede.

**O que significa uma cobrança marcada como "divergente"?**
Significa que foi enviada uma transação cujo recibo na blockchain falhou, foi revertido ou transferiu valor/endereço diferente do combinado na intenção de pagamento.

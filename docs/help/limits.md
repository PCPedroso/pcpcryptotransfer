---
id: limits
title: Limites e Nível
sectionId: limits
category: tela
access: publico_logado
summary: Entenda os níveis N0 a N4, critérios de progressão automática, limites em 3 eixos (operação, 24h e 30d), cotas diárias e identificação visual.
lastUpdated: 2026-11-30
keywords:
  - limites
  - niveis
  - n0 n1 n2 n3 n4
  - promocao automatica
  - kyc
  - cotas diarias
---

# Limites e Nível

## O que é e para que serve

A tela **Limites e Nível** mostra seu nível operacional atual, o consumo em tempo real das janelas de envio e cobrança e a tabela completa de progressão de `N0` a `N4`. Como a plataforma é **não custodial**, esses limites controlam apenas o uso da interface do aplicativo, sem nunca restringir sua carteira na blockchain.

## O que é possível fazer aqui

- **Acompanhar seu consumo atual (com carteira conectada)**:
  - **Família Envios (3 eixos)**: Teto por operação, barra de uso na janela móvel de `24h` e barra de uso na janela móvel de `30 dias`.
  - **Família Cobranças e Vínculos**: Quantidade de cobranças criadas nas últimas `24h` e convites de vínculo criados nas últimas `24h` frente às cotas do nível.
- **Consultar tabela de progressão (`N0` a `N4`) (mesmo sem carteira conectada)**: Compare critérios de entrada, limites padrão de envio/cobrança, ciclos de fatura e o significado das cores do ícone da carteira.

## Regras, limites, taxas e prazos aplicáveis

- **Tabela padrão inicial de limites (Envio e Cobrança) e cotas diárias**:
  - **`N0 Início`** (Carteira nova, sem KYC): `R$ 300,00` por op · `R$ 500,00` em 24h · `R$ 2.000,00` em 30d · `3` cobranças/dia · `2` vínculos/dia · ciclo fatura `7d (+3d)`.
  - **`N1 Ativo`**: `R$ 1.000,00` por op · `R$ 2.500,00` em 24h · `R$ 10.000,00` em 30d · `10` cobranças/dia · `5` vínculos/dia · ciclo fatura `15d (+5d)`.
  - **`N2 Confiável`**: `R$ 5.000,00` por op · `R$ 10.000,00` em 24h · `R$ 40.000,00` em 30d · `30` cobranças/dia · `10` vínculos/dia · ciclo fatura `25d (+5d)`.
  - **`N3 Verificado`** (Verificação adicional opcional): `R$ 20.000,00` por op · `R$ 30.000,00` em 24h · `R$ 150.000,00` em 30d · `100` cobranças/dia · `30` vínculos/dia · ciclo fatura `25d (+5d)`.
  - **`N4 Sob análise`** (KYC/KYB completo sob análise manual — *Em breve*): `R$ 50.000,00` por op · `R$ 100.000,00` em 24h · `R$ 500.000,00` em 30d · `200` cobranças/dia · `50` vínculos/dia · ciclo fatura `25d (+5d)`.
- **Critérios cumulativos para promoção automática (avaliados após confirmação de operações)**:
  - **De `N0` para `N1 Ativo`**: Conta ativa + sem trava administrativa (`promotion_locked_until`) + **zero taxas pendentes** (`aberta`/`em_fatura`) + **zero denúncias confirmadas** + idade da conta **≥ 7 dias** + **≥ 3 transferências confirmadas** + **≥ 1 vínculo ativo**.
  - **De `N1` para `N2 Confiável`**: Mesmos pré-requisitos de saúde (conta ativa, sem trava, zero taxas pendentes, zero denúncias confirmadas) + idade da conta **≥ 30 dias** + volume confirmado **≥ R$ 5.000,00** + **≥ 3 vínculos ativos**.
- **Nota sobre contas de demonstração (Sandbox)**: Contas semeadas pelo modo Sandbox de administração podem iniciar em `N1` apenas para fins de demonstração e testes de interface; contas reais de produção sempre iniciam em `N0` e seguem rigorosamente todos os critérios acima.
- **Ajustes administrativos**: Administradores podem atualizar os valores de limite por nível e família com trilha de auditoria.

## Perguntas frequentes

**Por que já fiz 3 transferências e tenho 1 vínculo ativo, mas ainda não subi para N1?**
Verifique dois requisitos que costumam passar despercebidos: a conta precisa ter pelo menos **7 dias** desde a criação e não pode possuir **nenhuma taxa pendente em aberto** (`Faturas e Taxas` deve estar zerada para a promoção disparar).

**Por que vi uma conta Sandbox em N1 sem cumprir esses critérios?**
O ambiente Sandbox (disponível apenas para administradores em testes) cria contas demonstrativas pré-configuradas para simular cenários de uso sem esperar 7 dias. Em contas reais, a promoção automática `evaluateAndPromoteTier` valida 100% das regras.

---
id: admin
title: Administração
sectionId: admin
category: admin
access: admin
summary: Console restrito para gerenciar administradores, kill-switch, políticas de taxas e limites, congelamento de contas, eventos de risco e denúncias.
lastUpdated: 2026-11-30
keywords:
  - administracao
  - admin
  - kill switch
  - politicas de taxa
  - politicas de limite
  - congelamento
  - risco
  - auditoria
---

# Administração

## O que é e para que serve

A tela **Administração** é o console operacional restrito a administradores autenticados via Google. Ela concentra controles de governança, segurança sistêmica, conciliação contábil e moderação de incidentes, sempre com registro imutável na trilha de auditoria (`audit_logs`).

## O que é possível fazer aqui

- **Gerenciar administradores autorizados**: Consultar administradores vindos de variável de ambiente (`env`) e cadastrados em banco (`database`), além de adicionar ou remover e-mails administrativos (`admin_users`).
- **Acionar ou desativar o Kill-Switch**: Pausar emergencialmente novos envios e novas cobranças em toda a plataforma mediante justificativa obrigatória.
- **Ajustar políticas de taxas e limites**: Criar novas versões de política de taxa por tipo (`send` / `charge`) e rede, ou atualizar os limites em 3 eixos (`por operação`, `24h`, `30d`) por nível (`N0` a `N4`).
- **Congelar ou descongelar contas**: Restringir operacionalmente contas sob investigação com registro de motivo (`freeze_reason`).
- **Analisar eventos de risco e denúncias**: Decidir sobre alertas automáticos (`STRUCTURING_PATTERN`, tentativas duplicadas, etc.) e denúncias enviadas por usuários, além de auditar a conciliação `ledger x faturas`.

## Regras, limites, taxas e prazos aplicáveis

- **Acesso estritamente restrito**: A aba só é exibida e liberada quando o token Google autenticado pertence a um administrador autorizado (`requireAdmin`), independente da carteira conectada.
- **Trava absoluta de taxa no código**: Mesmo no console administrativo, é bloqueado definir taxa acima de **2,00%** (`HARD_MAX_FEE_BPS = 200`).
- **Auditoria obrigatória**: Toda alteração administrativa (adição/remoção de admin, kill-switch, políticas, congelamento e decisões de risco/denúncia) grava um registro em `audit_logs` com ator, estado anterior, estado posterior e justificativa.
- **Modo Sandbox**: Apenas sessões administrativas podem inicializar e operar contas demonstrativas Sandbox (`sandbox-a` / `sandbox-b`).

## Perguntas frequentes

**Um administrador precisa conectar carteira para abrir o painel Admin?**
Não para consultar o painel e gerenciar políticas via sessão Google administrativa; porém, fluxos de simulação Sandbox utilizam o modal de carteira apenas quando o admin opta por testar a experiência do usuário.

**É possível remover um administrador configurado por variável de ambiente?**
Não pela interface: administradores vindos de `env` são protegidos na origem (`removable: false`). Apenas administradores adicionados em banco (`database`) podem ser removidos pelo painel.

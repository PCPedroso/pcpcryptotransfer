---
id: links
title: Vínculos Mútuos
sectionId: links
category: tela
access: carteira_conectada
summary: Crie convites e firme vínculos bilaterais assinados via EIP-712 para habilitar emissão de cobranças recorrentes e confiança entre carteiras.
lastUpdated: 2026-11-30
keywords:
  - vinculos mutuos
  - convite
  - eip-712
  - revogar
  - bloquear
  - 48 horas
---

# Vínculos Mútuos

## O que é e para que serve

A tela **Vínculos Mútuos** estabelece uma relação bilateral consentida entre duas carteiras. Diferente de um simples contato unilateral na sua agenda, o vínculo exige que quem convida gere um token e quem recebe assine o aceite criptográfico **EIP-712** (`MutualLinkAccept`). Somente usuários com vínculo ativo podem emitir cobranças entre si.

## O que é possível fazer aqui

- **Gerar convite de vínculo**: Informe o nome pelo qual deseja se apresentar (`declaredName`), gere um token/link de convite (com QR Code e botão de cópia) e compartilhe com a outra parte.
- **Consultar e aceitar convite recebido**: Cole o link ou token do convite recebido, revise o endereço e nome declarado de quem convidou, escolha um apelido local e a rede padrão e assine `MutualLinkAccept` via EIP-712 na sua carteira.
- **Gerenciar vínculos ativos**: Visualize todos os vínculos firmados, identifique aqueles em janela inicial de `48h` e execute ações de **Revogar** (encerramento amigável) ou **Bloquear** (bloqueio definitivo por segurança).

## Regras, limites, taxas e prazos aplicáveis

- **Assinatura EIP-712 obrigatória**: O aceite do vínculo exige assinatura tipada (`MutualLinkAccept`) com `inviteId`, `partyA`, `partyB`, `nonce` e `expiresAt`, garantindo consentimento verificável sem custo de gás.
- **Janela inicial de 48 horas**: Todo vínculo recém-aceito opera por **48 horas** (`LINK_NEW_HOURS = 48`) com teto de **50%** do limite por operação para cobranças criadas entre as partes.
- **Cota diária de criação de convites (24h)**:
  - `N0 Início`: até `2` convites/dia
  - `N1 Ativo`: até `5` convites/dia
  - `N2 Confiável`: até `10` convites/dia
  - `N3 Verificado`: até `30` convites/dia
  - `N4 Sob análise`: até `50` convites/dia
- **Status possíveis**: `convite_pendente`, `ativo`, `recusado`, `revogado` e `bloqueado`.
- **Impacto na progressão de nível**: Manter vínculos ativos (`1+` para `N1` e `3+` para `N2`) faz parte dos critérios de evolução automática de nível.

## Perguntas frequentes

**Qual a diferença entre Contato e Vínculo Mútuo?**
O **Contato** é unilateral (apenas você salva um endereço para enviar stablecoins). O **Vínculo Mútuo** é bilateral e assinado pelas duas pontas via EIP-712, sendo obrigatório para emitir e receber cobranças formais.

**Se eu revogar um vínculo, minhas transações anteriores somem?**
Não. O histórico de cobranças e transferências já realizadas é preservado; apenas novas cobranças por aquele vínculo deixam de ser permitidas.

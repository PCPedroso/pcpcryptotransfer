---
id: contacts
title: Contatos
sectionId: contacts
category: tela
access: carteira_conectada
summary: Cadastre e gerencie endereços EVM de destinatários com triagem anti-poisoning, checagem de sanções, assinatura EIP-712 e carência de 24h.
lastUpdated: 2026-11-30
keywords:
  - contatos
  - address poisoning
  - carencia 24h
  - checksum
  - eip-712
  - sancoes
---

# Contatos

## O que é e para que serve

A tela **Contatos** funciona como uma agenda protegida de endereços de destino para envios simples. Antes de salvar ou editar um contato, o sistema executa validações automáticas de checksum EIP-55, lista de bloqueio/sanções e detecção de **address poisoning** (endereços visualmente parecidos nos primeiros e últimos caracteres).

## O que é possível fazer aqui

- **Visualizar agenda salva**: Consulte apelido, endereço completo/abreviado, rede associada, status (`em_carencia`, `ativo`, `bloqueado`) e data restante da carência.
- **Cadastrar novo contato**: Informe apelido, endereço `0x...` e rede (`Base`, `Polygon`, `Arbitrum`, `Optimism`, `BNB Chain` ou testnets em Sandbox), confira a triagem automática em tempo real, marque a confirmação multi-chain e assine `StepUpAction` (`adicionar_contato`) via EIP-712 na sua carteira.
- **Confirmar alerta de similaridade**: Caso o endereço digitado tenha os mesmos `4` caracteres iniciais (após `0x`) e `4` finais de outro contato já salvo, o sistema exige confirmação explícita antes de prosseguir.
- **Editar apelido ou remover contato**: Atualize ou exclua contatos da sua agenda (com sincronização segura).

## Regras, limites, taxas e prazos aplicáveis

- **Validação EIP-55 e bloqueio de sanções**: Endereços inválidos ou presentes na lista de triagem de sanções/bloqueio de emissor (`SANCTIONS_OR_ISSUER_BLOCKLIST`) são rejeitados automaticamente.
- **Proteção anti-address poisoning**: O servidor compara prefixo (`4` hex após `0x`) e sufixo (`4` hex finais) com seus contatos existentes e retorna alerta para evitar golpes de cópia de histórico on-chain.
- **Carência obrigatória de 24 horas**: Todo novo contato (ou alteração sensível de endereço) entra no status `em_carencia` por **24 horas** (`CONTACT_GRACE_HOURS = 24`), período em que envios para esse contato ficam limitados a **R$ 300,00** (`CONTACT_GRACE_MAX_BRL_CENTS = 30000`).
- **Segregação por rede**: Cada contato é vinculado a uma rede específica (`owner_user_id + address + network`), evitando envio acidental na rede errada.
- **Criptografia de apelidos**: Os apelidos definidos por você são armazenados criptografados no servidor e pertencem exclusivamente à sua conta.

## Perguntas frequentes

**Por que preciso assinar uma mensagem na carteira só para salvar um contato?**
A assinatura `StepUpAction` via EIP-712 garante que apenas você (com posse física da carteira) pode incluir ou alterar um endereço autorizado na sua agenda, protegendo contra alterações indevidas de sessão.

**Posso cadastrar o mesmo endereço 0x em mais de uma rede?**
Sim, como contatos distintos por rede, confirmando em cada cadastro que o destinatário recebe naquela rede específica.

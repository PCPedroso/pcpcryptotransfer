---
id: api-webhooks-e-eventos
title: Catálogo de API, Webhooks e Eventos de Sistema
sectionId: null
category: api
access: admin
summary: Referência completa dos endpoints REST (/api/v1/*), eventos do indexador on-chain, notificações in-app, eventos de risco e política de webhooks.
lastUpdated: 2026-11-30
keywords:
  - api
  - endpoints
  - webhooks
  - eventos
  - indexador
  - notificacoes
  - risk_events
  - audit_logs
---

# Catálogo de API, Webhooks e Eventos de Sistema

## O que é e para que serve

Este catálogo documenta todas as rotas HTTP expostas pelo servidor em `/api/v1/*`, os eventos gerados pelo indexador on-chain e pelo motor de risco, as notificações entregues ao usuário e o estado atual de webhooks/integrações externas. Ele serve como referência de contrato técnico para auditoria e manutenção.

## O que é possível fazer aqui

- Consultar todos os endpoints públicos, autenticados por carteira (`SIWE`) e administrativos (`Google Admin`).
- Rastrear quais eventos internos são gravados automaticamente em `notifications`, `risk_events` e `audit_logs`.
- Verificar como o indexador monitora confirmações ERC-20 on-chain e atualiza envios, cobranças e faturas.

## Regras, limites, taxas e prazos aplicáveis

- **Autenticação**: Rotas operacionais exigem token de sessão `SIWE` (`requireAuth`) combinado com identidade Google quando aplicável; rotas `/admin/*` exigem sessão Google de administrador autorizado (`requireAdmin`).
- **Rate limiting**: Rotas sensíveis de autenticação e convites aplicam limitação por janela (`rateLimit`).
- **Webhooks externos**: Atualmente o sistema **não** expõe webhooks de saída nem endpoints receptores de webhook de terceiros; toda conciliação on-chain ocorre via leitura direta de recibos RPC (`viem`) pelo loop do indexador a cada `2,5` segundos. Caso webhooks sejam adicionados futuramente, este catálogo deve ser atualizado obrigatoriamente.

## Catálogo de Endpoints HTTP

### Saúde, Redes, Políticas e Cotações
- `GET /api/v1/health` — Verifica saúde do servidor e banco SQLite.
- `GET /api/v1/networks` — Lista redes oficiais suportadas e contratos de tokens nativos (`USDC`/`USDT`).
- `GET /api/v1/policies/public` — Retorna políticas públicas vigentes de limites por nível e taxas.
- `GET /api/v1/quotes/current` — Retorna o snapshot atual de cotação `USD/BRL`, fontes, divergência e status do *circuit breaker*.

### Autenticação Google, SIWE e Gestão de Carteira
- `GET /api/v1/auth/google-session` — Verifica a sessão Firebase/Google autenticada e status de vínculo.
- `POST /api/v1/auth/nonce` — Emite desafio `nonce` e mensagem EIP-4361 (SIWE) para assinatura.
- `POST /api/v1/auth/verify` — Valida assinatura SIWE e emite token de sessão da carteira.
- `POST /api/v1/auth/restore-linked` — Restaura sessão vinculada previamente à conta Google.
- `POST /api/v1/auth/embedded/provision` — Provisiona (no primeiro acesso) ou reativa a Carteira Google integrada (`google-embedded`) e emite sessão autenticada.
- `POST /api/v1/auth/disconnect-wallet` — Encerra a conexão ativa da carteira mantendo ou ajustando estado de sessão.
- `DELETE /api/v1/auth/linked-wallet` — Remove o vínculo salvo da carteira na conta Google.
- `POST /api/v1/auth/sandbox-init` — Inicializa carteiras demonstrativas Sandbox (restrito a `requireAdmin`).
- `POST /api/v1/auth/logout` — Encerra a sessão no servidor.

### Perfil, Limites, Notificações e Carteiras
- `GET /api/v1/me` — Retorna perfil do usuário conectado, nível atual, status e resumo de conta.
- `GET /api/v1/limits` — Retorna consumo detalhado nos 3 eixos, cotas diárias e eventuais bloqueios.
- `GET /api/v1/notifications` — Lista as `30` notificações mais recentes do usuário.
- `POST /api/v1/notifications/read` — Marca notificações pendentes como lidas.
- `GET /api/v1/wallets` — Lista carteiras associadas ao usuário autenticado.
- `POST /api/v1/wallets` — Registra carteira adicional vinculada à conta.

### Carteira Google Integrada (`/wallet/embedded/*`)
- `GET /api/v1/wallet/embedded/status` — Consulta se existe Carteira Google embutida, endereço `0x...`, modo (`google_only` ou `google_plus_pin`), desbloqueio na sessão e última exportação.
- `POST /api/v1/wallet/embedded/unlock` — Valida o PIN criptográfico da Carteira Google e desbloqueia assinaturas/envios apenas na sessão corrente (`30 min`).
- `POST /api/v1/wallet/embedded/pin` — Ativa ou altera o PIN criptográfico opcional (re-cifrando a chave com `scrypt` + `AES-256-GCM`) mediante ciência explícita de irreversibilidade.
- `DELETE /api/v1/wallet/embedded/pin` — Remove o PIN atual (voltando ao modo `google_only` com desbloqueio automático via Google).
- `POST /api/v1/wallet/embedded/export` — Exporta temporariamente a chave privada (`0x`) em resposta `no-store`, exigindo PIN (quando ativo) e confirmação explícita de risco.
- `POST /api/v1/wallet/embedded/reset` — Descarta carteira travada após esquecimento de PIN e gera uma nova Carteira Google vazia mediante confirmação explícita da perda do endereço anterior.
- `POST /api/v1/wallet/embedded/sign-typed` — Assina dados estruturados EIP-712 (`StepUpAction` ou `MutualLinkAccept`) com a Carteira Google autenticada.
- `POST /api/v1/wallet/embedded/transfer-erc20` — Assina e transmite transferência oficial `ERC-20` (`USDC`/`USDT`) na rede configurada após checar saldo de token e gás nativo.

### Contatos e Sincronização
- `GET /api/v1/contacts` — Lista contatos do usuário com status de carência.
- `POST /api/v1/contacts/screen` — Executa triagem EIP-55, sanções e similaridade anti-poisoning antes de salvar.
- `POST /api/v1/contacts` — Cria contato após assinatura `StepUpAction` (EIP-712) e inicia carência de `24h`.
- `PATCH /api/v1/contacts/:id` — Atualiza contato salvo com validação de segurança.
- `DELETE /api/v1/contacts/:id` — Remove contato da agenda do usuário.
- `POST /api/v1/sync/restore` — Restaura contatos e registros sincronizados do usuário.

### Vínculos Mútuos
- `POST /api/v1/links/invites` — Gera token de convite de vínculo mútuo respeitando cota diária do nível.
- `GET /api/v1/links/invites/:token` — Consulta prévia pública de convite válido pelo token.
- `POST /api/v1/links/invites/:token/accept` — Aceita convite mediante assinatura EIP-712 (`MutualLinkAccept`).
- `GET /api/v1/links` — Lista vínculos mútuos do usuário.
- `POST /api/v1/links/:id/revoke` — Revoga um vínculo ativo.
- `POST /api/v1/links/:id/block` — Bloqueia definitivamente um vínculo.

### Trava de Cotação e Transferências Simples
- `POST /api/v1/quote-locks` — Gera trava de cotação de `45s` com cálculo de taxa em bps/micro-USD/centavos.
- `POST /api/v1/transfers/intent` — Valida limites, carência, saldo/gás via `eth_call` e registra intenção idempotente de envio.
- `POST /api/v1/transfers/:id/tx` — Registra o `tx_hash` assinado pelo usuário para acompanhamento do indexador.
- `GET /api/v1/transfers` — Lista transferências simples do usuário.

### Cobranças
- `POST /api/v1/charges` — Emite cobrança em `fixed_brl` ou `fixed_token` para vínculo ativo.
- `GET /api/v1/charges` — Lista cobranças emitidas e recebidas pelo usuário.
- `POST /api/v1/charges/:id/cancel` — Cancela cobrança pendente emitida pelo próprio usuário.
- `GET /api/v1/charges/public/:publicId` — Consulta detalhes de cobrança acessível ao pagador/cobrador autenticado.
- `POST /api/v1/charges/:id/pay-intent` — Gera trava de cotação e intenção de pagamento para uma cobrança.
- `POST /api/v1/charges/:id/tx` — Registra o `tx_hash` de pagamento da cobrança para confirmação on-chain.

### Taxas, Faturas, Denúncias e Exportação
- `GET /api/v1/fees/ledger` — Retorna extrato `fee_entries` e relatório de conciliação.
- `GET /api/v1/invoices` — Lista faturas periódicas e pagamentos registrados.
- `POST /api/v1/invoices/:id/payments` — Registra quitação parcial ou total de fatura via abatimento FIFO.
- `POST /api/v1/reports` — Registra denúncia contra usuário vinculado/cobrança.
- `GET /api/v1/export/csv` — Exporta histórico unificado em CSV contendo apenas dados e apelidos do próprio usuário.

### Administração (`requireAdmin`)
- `GET /api/v1/admin/status` — Informa se a sessão Google atual possui privilégio administrativo e sua origem (`env` ou `database`).
- `GET /api/v1/admin/session` — Valida sessão administrativa ativa.
- `GET /api/v1/admin/overview` — Retorna visão consolidada (kill-switch, conciliação, admins, usuários, taxas, eventos de risco, denúncias e auditoria).
- `POST /api/v1/admin/admins` — Autoriza novo e-mail administrativo em banco com log de auditoria.
- `DELETE /api/v1/admin/admins/:email` — Remove administrador cadastrado em banco (`database`).
- `POST /api/v1/admin/kill-switch` — Liga ou desliga o modo de manutenção global.
- `POST /api/v1/admin/policies/fee` — Publica nova versão de política de taxa (até o teto de `200 bps`).
- `POST /api/v1/admin/policies/limit` — Publica nova versão de política de limites por nível e família.
- `POST /api/v1/admin/users/:id/freeze` — Congela ou descongela conta de usuário.
- `POST /api/v1/admin/risk-events/:id/decide` — Registra decisão administrativa sobre evento de risco.
- `POST /api/v1/admin/reports/:id/decide` — Registra decisão administrativa sobre denúncia recebida.

## Eventos de Sistema, Risco e Notificações

- **Indexador On-Chain (`processConfirmationTick`)**:
  - Monitora recibos e evento `Transfer(address indexed from, address indexed to, uint256 value)` nos contratos oficiais até atingir `requiredConfirmations` da rede.
  - Em confirmação de envio ou pagamento de cobrança: grava lançamento idempotente em `fee_entries`, atualiza fatura aberta e dispara `evaluateAndPromoteTier`.
  - Marca cobranças vencidas sem hash como `expirada`, fecha faturas cujo período encerrou e marca como `vencida` após o prazo de pagamento.
- **Notificações In-App (`notifications`)**:
  - `tier_up`: Promoção automática de nível (`N1 Ativo` ou `N2 Confiável`).
  - `charge_paid`: Confirmação on-chain de recebimento de cobrança.
  - Avisos operacionais vinculados a cobranças e eventos relevantes da conta.
- **Eventos de Risco (`risk_events`) e Auditoria (`audit_logs`)**:
  - `STRUCTURING_PATTERN`: `3+` operações em 24h entre `70%` e `100%` do limite por operação.
  - Triagem de contatos sancionados/similares, tentativas duplicadas de pagamento de cobrança e denúncias.
  - Toda ação no console Admin grava trilha em `audit_logs`.

## Perguntas frequentes

**Existe algum webhook HTTP para receber notificações externas no ERP?**
Ainda não. Nesta versão todas as notificações ficam disponíveis na rota `GET /api/v1/notifications` e a conciliação on-chain é executada diretamente pelo indexador do servidor.

**Como garantir que um novo endpoint criado no servidor não fique sem documentação?**
A suíte automatizada (`npm run docs:check` e `npm test`) extrai todas as rotas de `server.ts` e falha automaticamente caso alguma rota não esteja listada neste catálogo.

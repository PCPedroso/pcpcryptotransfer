# Registro de Alterações (CHANGELOG)

Todas as alterações relevantes do **PCP Crypto Transfer** (mudanças em fluxos/telas/botões, alterações em limites/níveis/taxas/prazos/bloqueios e novos endpoints/webhooks/eventos) são registradas neste arquivo em ordem cronológica reversa, conforme `docs/DOCUMENTATION_GOVERNANCE.md`.

---

## [2026-11-30] - Governança Documental, Modo Visualização e Administração

### Novidades
- Instituída a regra obrigatória de documentação de alterações relevantes com base de guias por tela em `docs/help/` pronta para a futura Central de Ajuda, acompanhada de validador automático integrado aos testes (`npm run docs:check` e `npm test`). [`acesso-e-carteira`] [`overview`] [`api-webhooks-e-eventos`]
- Adicionado o e-mail `nexus.suite.core@gmail.com` à lista inicial de administradores autorizados (`seedDefaultPolicies` e console Admin). [`admin`]

### Fluxos e Interface
- Liberada a navegação completa por todas as abas no **Modo visualização** (sem carteira conectada), mantendo bloqueadas apenas ações que exigem assinatura ou dados privados da carteira, com aviso global destacado no topo da área principal. [`acesso-e-carteira`] [`overview`] [`send`] [`charges`] [`links`] [`contacts`] [`invoices`] [`limits`] [`history`]
- Centralizado o botão **Conectar** / gerenciamento da carteira exclusivamente na barra superior, removendo botões redundantes espalhados pelos cartões internos das telas. [`acesso-e-carteira`] [`overview`] [`send`] [`charges`] [`links`] [`contacts`] [`invoices`] [`history`]

### Regras, Limites e Taxas
- Documentados integralmente os critérios reais de promoção automática (`N0 -> N1` e `N1 -> N2`), diferenciando contas de produção do estado inicial semeado em contas demonstrativas Sandbox. [`limits`] [`admin`]

### Correções
- Alinhadas as regras de segurança do Firestore (`firestore.rules`), o blueprint (`firebase-blueprint.json`), o sincronizador cliente e `/api/v1/sync/restore` para aceitar e normalizar o status `confirmada` em transferências sincronizadas após confirmação on-chain. [`send`] [`history`] [`api-webhooks-e-eventos`]

---

## [2026-11-27] - Linha de Base MVP PCP Crypto Transfer

### Novidades
- Implementados login Google, autenticação não custodial SIWE (EIP-4361), autorizações tipadas EIP-712 (`MutualLinkAccept` e `StepUpAction`), envio direto ERC-20 multi-rede (`USDC`/`USDT` oficiais) e console administrativo. [`acesso-e-carteira`] [`send`] [`links`] [`contacts`] [`admin`]
- Implementados sistema de cobranças com QR Code/link, faturas pós-pagas com abatimento FIFO e exportação CSV de apoio fiscal. [`charges`] [`invoices`] [`history`]
- Adicionados modelos de aparência Claro/Escuro configuráveis e alternância rápida na barra superior. [`settings`]

### Regras, Limites e Taxas
- Configuradas cotações por mediana multi-fonte (`60s` no pregão `Seg–Sex · 09h–18h BRT`), trava de `45s`, *circuit breaker* (`> 1%` divergência, despeg fora de `0,995–1,005` USD, defasagem `> 180s`), carência de `24h` / `R$ 300,00` para novos contatos, limite reduzido de `50%` por `48h` em vínculos novos e teto absoluto de taxa de `2,00%` (`200 bps`). [`cotacoes-e-mercado`] [`send`] [`charges`] [`links`] [`contacts`] [`invoices`] [`limits`]

### API, Webhooks e Eventos
- Publicada a API `/api/v1/*`, indexador on-chain de confirmações (`viem`), motor de eventos de risco (`STRUCTURING_PATTERN`), notificações in-app e trilha de auditoria `audit_logs`. [`api-webhooks-e-eventos`]

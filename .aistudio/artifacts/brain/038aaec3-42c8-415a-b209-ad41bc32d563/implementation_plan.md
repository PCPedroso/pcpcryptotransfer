# Carteira Embutida via Login Google e Exportação Segura de Chave Privada

Análise de viabilidade e plano arquitetural para adicionar geração automática de carteira EVM vinculada à conta Google (custódia híbrida), integração transparente ao fluxo de envios/cobranças existente sem impactar MetaMask, Rabby, Coinbase Wallet ou Sandbox, e exportação temporária da chave `0x` protegida por PIN para importação na MetaMask.

### User Review & Critical Decisions

> [!IMPORTANT]
> **Viabilidade confirmada e decisões alinhadas**: A arquitetura atual (`viem` + Firebase Auth/Firestore + Express/SQLite com AES-256-GCM) já suporta 100% da implementação sem depender de provedores externos pagos de custódia MPC. Os três pontos abaixo consolidam as suas escolhas e destacam dois cuidados operacionais importantes antes de iniciarmos a execução.

- **Decisão Confirmada 1 — Proteção e Desbloqueio**: **Desbloqueio automático via login Google (custódia híbrida)**. A chave privada é gerada uma única vez e armazenada criptografada em repouso no servidor, desbloqueando automaticamente em qualquer dispositivo após autenticação Google verificada.
- **Decisão Confirmada 2 — Criação Automática**: **Provisionamento automático no primeiro acesso quando não houver carteira vinculada**. Usuários novos entram direto no painel com uma carteira pronta para receber e operar; usuários que já usam MetaMask, Rabby, Coinbase ou Sandbox mantêm seus vínculos atuais intactos.
- **Decisão Confirmada 3 — Exportação da Chave Privada**: **Exibição temporária da chave `0x` (30 segundos) protegida por PIN de Exportação**, acompanhada de instruções passo a passo para importação na MetaMask.
- **Atenção Operacional 1 — Persistência de `ENCRYPTION_KEY`**: Em implantações ou reinícios de servidor, a recuperação contínua das carteiras híbridas depende de manter uma `ENCRYPTION_KEY` fixa nas variáveis de ambiente/Secrets e preservar o banco de dados do servidor (ao contrário de chaves efêmeras de preview).
- **Atenção Operacional 2 — Transparência na Interface**: Os avisos atuais de "100% não custodial" serão diferenciados por tipo de carteira: carteiras externas continuam 100% não custodiais, enquanto a Carteira Google será apresentada de forma transparente como **custódia híbrida com saída livre para autocustódia** (exportação para MetaMask a qualquer momento).

---

### 1. Overview & Core Concept

- **What It Does**: Elimina a barreira de instalar uma extensão Web3 no navegador ao criar automaticamente uma carteira EVM padrão (compatível com Base, Polygon, Arbitrum, Optimism, BNB Chain e redes Testnet configuradas) assim que o usuário faz login com o Google pela primeira vez sem carteira prévia. Essa carteira funciona para autenticação SIWE, assinaturas EIP-712 (contatos, vínculos mútuos, quitação de faturas) e transferências `USDC`/`USDT`, além de oferecer um cofre de exportação da chave privada `0x` com PIN dedicada para migração para a MetaMask.
- **Target Audience / Persona**: Usuários finais brasileiros que entram com conta Google em desktop ou celular e desejam receber/enviar stablecoins imediatamente sem configurar extensões cripto, mantendo a liberdade de migrar para autocustódia total quando quiserem.
- **Key Value**: Reduz a fricção de entrada de minutos (instalar extensão + salvar seed) para segundos (login Google → carteira ativa), preservando compatibilidade total com todas as regras de negócio existentes (limites progressivos N0–N4, carência de 24h, anti-poisoning, cobranças mútuas e faturas FIFO).

---

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Primeiro Acesso com Google (Sem Carteira Prévia)**:
     - Usuário clica em **Entrar com Google** na tela de acesso.
     - O sistema detecta que não há carteira vinculada nem no servidor nem no Firestore e provisiona automaticamente a **Carteira Google (Integrada)**, autenticando a sessão e levando o usuário direto para a **Visão Geral** sem bloquear em modal de instalação de extensão.
     - Uma faixa discreta de boas-vindas (com opção de dispensar) exibe o endereço `0x...` criado, informa sobre a necessidade de gás nativo na rede escolhida para envios on-chain e oferece um atalho direto para **Definir PIN de Exportação**.
  2. **Alternância e Convivência com Carteiras Externas**:
     - No modal **Conectar Carteira**, acima ou ao lado das opções **MetaMask**, **Rabby Wallet**, **Coinbase Wallet** e **Modo Sandbox** (restrito a administradores), surge a opção dedicada **Carteira Google (Integrada)** mostrando o endereço vinculado ou permitindo reconectar/alternar sem apagar a carteira embutida do banco (evitando perda acidental de acesso a fundos recebidos).
  3. **Envio, Vínculos e Quitação sem Popups Externos**:
     - Quando a carteira ativa é a Carteira Google, ações de envio (`USDC`/`USDT`), criação de contato, aceite de vínculo e quitação de fatura exibem um diálogo claro de **Confirmação da Operação** dentro da própria aplicação (mostrando rede, taxa, valor e saldo de gás nativo disponível) antes de assinar e transmitir no servidor.
     - Se o saldo nativo da rede (`ETH`, `POL` ou `BNB`) for insuficiente para pagar a taxa de gás da blockchain, a interface bloqueia o envio antes da tentativa on-chain e orienta exatamente quanto e para qual endereço transferir gás.
  4. **Configuração de PIN e Exportação Temporária (`Configurações → Segurança da Carteira`)**:
     - O usuário acessa a seção **Segurança da Carteira** dentro de **Configurações** (ou via atalho no menu da conta na barra superior) e cria um **PIN de Exportação** (mínimo 6 caracteres, com confirmação).
     - Ao clicar em **Exportar chave privada**, abre-se um modal em duas etapas:
       - *Etapa 1 — Verificação*: Entrada do PIN de Exportação + caixa de confirmação explícita de risco ("Qualquer pessoa com esta chave `0x` controla os fundos").
       - *Etapa 2 — Exibição Temporária*: A chave `0x` fica oculta por padrão com um contador regressivo circular/numérico de **30 segundos** (`tabular-nums`), botão **Revelar / Ocultar**, botão **Copiar chave 0x** e botão **Limpar e fechar**. Ao zerar o contador ou fechar o modal, a chave é apagada imediatamente da memória da página. Logo abaixo, um guia enxuto em 3 passos ensina como importar na MetaMask (`Contas → Adicionar conta → Importar conta → Chave privada`).

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Utilitária financeira sóbria e limpa, respeitando integralmente o sistema dual claro/escuro e os 6 presets configurados (`Alabastro Neutro`, `Mineral Azul`, `Esmeralda Suave`, `Ardósia Profunda`, `Grafite Puro`, `Oceano Noturno`) via tokens CSS semânticos (`--app-bg`, `--app-surface`, `--app-surface-alt`, `--app-border`, `--app-text`, `--app-text-muted`, `--app-accent`, `--app-accent-fg`).
  - *Typography & Hierarchy*: Mantém `Plus Jakarta Sans` para títulos, `DM Sans` para texto corrido e `JetBrains Mono` com `.tabular-nums` para endereços `0x`, chave exportada, contadores de tempo e saldos.
  - *Component Styling & Layout*: Cartões de elevação única (`border border-[var(--app-border)] bg-[var(--app-surface)]`), separação por espaçamento e divisores finos (sem cartões aninhados, sem barras laterais coloridas grossas, sem cápsulas decorativas para metadados estáticos — usando separadores tipográficos `·` como `Carteira Google · Base`). Controles principais com alvos mínimos de toque (`min-h-[40px]` desktop / `min-h-[44px]` mobile) e rótulos em linha única.
- **Interactive Feedback & Motion**:
  - Estados claros de provisionamento ("Preparando sua carteira Google..."), confirmação de assinatura/transmissão on-chain, bloqueio amigável em caso de tentativas incorretas de PIN, aviso visual de contagem regressiva durante os 30s de exposição da chave e feedback instantâneo ao copiar.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Arquitetura Criptográfica Própria (`viem` + AES-256-GCM) vs. Provedores Terceiros (Privy / Web3Auth)**
  - *Chosen Approach*: Geração local/backend nativa com `viem/accounts` + criptografia autenticada `AES-256-GCM` vinculada ao servidor e autenticação Firebase já existente.
  - *Why*: Zero novas dependências pesadas, zero chaves de SDK externas ou cobranças por usuário ativo, latência previsível e controle total sobre o vínculo `google_uid ↔ carteira` no banco existente.
  - *Alternatives Considered*: Integrar SDKs externos de Embedded Wallets/MPC (ex.: Web3Auth, Privy), descartado por exigir credenciais adicionais de terceiros, fluxos paralelos de login e duplicação da sessão Google já validada pelo Firebase.

- **Decision 2 — Assinatura e Transmissão no Backend (Sem Enviar a Chave Privada no Uso Diário)**
  - *Chosen Approach*: No modo automático com login Google, a chave privada **não trafega pela rede** ao fazer login, cadastrar contatos, aceitar vínculos ou enviar stablecoins — apenas quando o usuário solicita explicitamente a **exportação com PIN**. Todas as assinaturas diárias (SIWE, EIP-712 e ERC-20 `transfer`) ocorrem em memória no servidor mediante token Google verificado + sessão ativa.
  - *Why*: Reduz drasticamente a superfície de exposição no navegador contra extensões maliciosas ou inspeção de armazenamento local, mantendo a experiência automática solicitada.
  - *Alternatives Considered*: Enviar a chave descriptografada para o navegador a cada login para assinar no cliente, descartado por expor o segredo em memória/rede durante toda a sessão mesmo quando o usuário só está consultando extratos ou cotações.

- **Decision 3 — Preservação de Dados ao Alternar Provedores**
  - *Chosen Approach*: Armazenar a carteira embutida em tabela própria vinculada permanentemente ao `google_uid`, separada do vínculo ativo da sessão (`google_wallet_links`). Desvincular ou conectar a MetaMask apenas troca a carteira ativa sem apagar a carteira embutida.
  - *Why*: Garante que o usuário possa voltar à sua Carteira Google original a qualquer momento ou exportar sua chave `0x` mesmo após ter conectado uma MetaMask.
  - *Alternatives Considered*: Apagar o registro da carteira embutida ao clicar em "Desvincular", descartado por risco irreversível de perda de fundos.

- **Decision 4 — PIN Dedicado para Exportação vs. Apenas Reautenticação Google**
  - *Chosen Approach*: Exigir PIN definido pelo usuário (armazenado via `scrypt` com salt aleatório e trava após tentativas inválidas) + verificação da sessão Google antes de revelar a chave `0x` por 30 segundos.
  - *Why*: Como o desbloqueio cotidiano é automático via Google, o PIN impede que qualquer pessoa com acesso momentâneo a um computador desbloqueado exporte a chave privada em segundos.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    CLIENTE REACT (Navegador + Firebase Auth)            │
│                                                                         │
│  ┌──────────────────┐   ┌────────────────────┐   ┌───────────────────┐  │
│  │ Login Google     │   │ Gerenciador de     │   │ Segurança &       │  │
│  │ (Firebase Auth)  │──►│ Carteira Ativa     │   │ Exportação (PIN)  │  │
│  └────────┬─────────┘   │ - Google Embutida  │   └─────────┬─────────┘  │
│           │             │ - MetaMask / Rabby │             │            │
│           │             │ - Coinbase / Sbox  │             │            │
│           │             └─────────┬──────────┘             │            │
└───────────┼───────────────────────┼────────────────────────┼────────────┘
            │ X-Firebase-Token      │ Bearer SIWE            │ POST + PIN
            ▼                       ▼                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  API EXPRESS (Verificação Google + SIWE)                │
│                                                                         │
│  ┌──────────────────┐   ┌────────────────────┐   ┌───────────────────┐  │
│  │ Provisionamento  │   │ Assinador Híbrido  │   │ Serviço de Cofre  │  │
│  │ Automático (1º   │──►│ - SIWE & EIP-712   │   │ - Verifica PIN    │  │
│  │ acesso s/ wallet)│   │ - ERC-20 via RPC   │   │   (scrypt + lock) │  │
│  └────────┬─────────┘   └─────────┬──────────┘   │ - Decifra 0x p/   │  │
│           │                       │              │   exportação 30s  │  │
│           ▼                       ▼              └─────────┬─────────┘  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Banco SQLite (embedded_wallets + google_wallet_links + audit_logs)│  │
│  │ Chave privada cifrada em repouso (AES-256-GCM + context binding)  │  │
│  └────────────────────────────────┬──────────────────────────────────┘  │
└───────────────────────────────────┼─────────────────────────────────────┘
                                    │
         ┌──────────────────────────┴──────────────────────────┐
         ▼                                                     ▼
┌───────────────────────────────────┐   ┌─────────────────────────────────┐
│ Firestore (Metadados Não Secretos)│   │ Redes EVM via RPC (Base,        │
│ users/{uid}/private/wallet        │   │ Polygon, Arbitrum, Optimism,    │
│ providerKind: "google-embedded"   │   │ BNB Chain + Testnets)           │
└───────────────────────────────────┘   └─────────────────────────────────┘
```

- **Data Model & State**:
  - **Cofre da Carteira Embutida (`embedded_wallets` no servidor)**:
    - `google_uid` (chave primária vinculada à conta Google verificada), `user_id` (referência ao perfil no aplicativo), `address` (endereço EVM em checksum EIP-55), `private_key_enc` (cifra `AES-256-GCM` autenticada com contexto adicional vinculado ao `google_uid`), `export_pin_hash` e `export_pin_salt` (`scrypt`, inicialmente nulos até o usuário definir o PIN), `pin_failed_attempts`, `pin_locked_until`, `last_exported_at`, `created_at` e `updated_at`.
  - **Catálogo de Provedores (`WalletProviderKind` + Blueprint/Rules do Firestore)**:
    - Inclusão do identificador `'google-embedded'` no tipo compartilhado de provedores, no `firebase-blueprint.json` e nas regras de validação do Firestore (`firestore.rules` + revalidação ESLint + deploy de regras), garantindo que apenas metadados não sensíveis (`address`, `providerKind`, `providerLabel`, `chainId`) sejam sincronizados na nuvem.
  - **Políticas & Salvaguardas de Segurança**:
    - *Segredo em Repouso e Memória*: Chaves privadas são criptografadas com `AES-256-GCM` vinculado ao `google_uid` (AAD) utilizando `ENCRYPTION_KEY`, com cabeçalhos `Cache-Control: no-store` na resposta de exportação e limpeza imediata da string `0x` no estado React após expiração ou fechamento do modal.
    - *Validação Estrita e Proteção contra Força Bruta*: Todas as rotas de provisionamento, assinatura e exportação exigem token Google verificado (`requireGoogleAuth`), validam entradas com esquemas tipados, limitam tentativas de PIN com bloqueio temporário progressivo e registram eventos (`EMBEDDED_WALLET_CREATED`, `EMBEDDED_PIN_SET`, `EMBEDDED_KEY_EXPORTED`, `EMBEDDED_PIN_LOCKED`) na trilha de auditoria imutável sem nunca gravar o segredo nem o PIN em logs.
    - *Isolamento de Regras do Firestore*: A chave privada jamais é gravada no Firestore nem em `localStorage`/`sessionStorage`; apenas metadados públicos da carteira vinculada respeitam as regras estritas por proprietário no Firestore.

- **Interactive Component & State Mapping**:
  - **Ciclo de Autenticação Google (`App`)**: Após `onAuthStateChanged` e `/api/v1/auth/google-session`:
    1. Tenta restaurar sessão SIWE existente ou vínculo salvo (`/auth/restore-linked`).
    2. Se não houver vínculo salvo no servidor nem no Firestore (primeiro acesso do usuário), invoca o provisionamento automático (`POST /api/v1/auth/embedded/provision`), recebe `token`, `user`, `wallet` e `hasExportPin`, persiste os metadados no Firestore e inicializa o workspace conectado.
  - **Modal Conectar Carteira**: Exibe o cartão dedicado **Carteira Google (Integrada)** quando disponível ou permite reativá-la após usar MetaMask/Rabby/Coinbase, sem perder os vínculos das demais carteiras.
  - **Fluxos de Assinatura e Transferência (`Contatos`, `Vínculos`, `Enviar`, `Cobranças`, `Faturas`)**:
    - Para `providerKind !== 'google-embedded'`, preserva 100% os fluxos atuais via `window.ethereum` ou Sandbox.
    - Para `providerKind === 'google-embedded'`, os helpers de assinatura e envio delegam para endpoints autenticados do servidor (`/api/v1/wallet/embedded/sign-typed`, `/api/v1/wallet/embedded/transfer-erc20`), exibindo diálogo interno de confirmação com resumo completo da operação e checagem prévia de gás nativo (`nativeBalanceWei > 0`).
  - **Painel de Segurança e Exportação (`Configurações`)**:
    - Bloco **Segurança da Carteira Google** exibindo endereço `0x`, status do PIN de Exportação (`Definido` ou `Não configurado`), formulário para criar/alterar PIN (exigindo o PIN atual caso já exista) e botão **Exportar chave privada** que abre o modal de verificação + exibição temporária de 30s com guia para MetaMask.

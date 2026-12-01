# Carteira Embutida via Login Google e Exportação Segura de Chave Privada

Análise de viabilidade e plano arquitetural atualizado para adicionar geração automática de carteira EVM vinculada à conta Google, convivência transparente com carteiras externas (MetaMask, Rabby, Coinbase Wallet e Sandbox), proteção opcional por PIN criptográfico com ciência explícita de riscos e exportação temporária da chave `0x` para autocustódia.

### User Review & Critical Decisions

> [!IMPORTANT]
> **Viabilidade confirmada e ajustes incorporados**: A arquitetura atual (`viem` + Firebase Auth/Firestore + Express/SQLite com `AES-256-GCM` e `scrypt`) suporta integralmente tanto o modo automático via Google quanto a camada criptográfica opcional por PIN, sem provedores externos pagos. Os pontos abaixo consolidam as suas ponderações.

- **Decisão Atualizada 1 — Proteção por PIN Opcional (Escolha do Usuário)**:
  - **Sem PIN (Modo Praticidade — Padrão Inicial)**: A carteira desbloqueia automaticamente após login Google verificado (cifrada em repouso com a chave do servidor vinculada ao `google_uid`). Permite operar e exportar a chave `0x` mediante confirmação de risco na sessão Google.
  - **Com PIN Opcional (Modo Segurança Máxima — "Com grandes poderes, vêm grandes responsabilidades")**: Ao ativar o PIN, a chave privada passa a ser protegida criptograficamente por uma chave derivada do próprio PIN (`scrypt` + cifra autenticada), passando a exigir o PIN para desbloquear a assinatura na sessão e para exportar a chave `0x`.
  - **Consequência Irreversível Real**: Se o usuário ativar o PIN e o perder ou esquecer, **mesmo conseguindo fazer login normalmente com a conta Google na aplicação, não será possível descriptografar a carteira, enviar valores ou exportar a chave `0x` — os ativos daquele endereço não poderão ser recuperados.**
- **Decisão Atualizada 2 — Posicionamento: Carteira de Passagem (Não é Banco / Sem Rendimentos)**:
  - A aplicação deixará explícito desde o primeiro acesso, na Visão Geral e em Configurações que **o PCP Crypto Transfer não é um banco, não gera rendimentos e não é indicado para guardar saldo parado**. A Carteira Google existe para eliminar a fricção de entrada em envios e cobranças pontuais, incentivando a transferência de reservas para autocustódia externa (MetaMask, Rabby ou carteira física).
- **Decisão Confirmada 3 — Criação Automática e Convivência**: Provisionamento automático no primeiro acesso quando não houver carteira vinculada; usuários existentes com MetaMask, Rabby, Coinbase ou Sandbox mantêm seus vínculos intactos.
- **Decisão Confirmada 4 — Exportação Temporária (`0x` por 30s)**: Exibição temporária da chave privada `0x` por 30 segundos com guia passo a passo de importação na MetaMask.
- **Atenção Operacional — Persistência de `ENCRYPTION_KEY`**: A continuidade do acesso (especialmente no modo sem PIN e na camada de envelope com PIN) exige manter `ENCRYPTION_KEY` fixa nas variáveis de ambiente/Secrets e preservar o armazenamento do servidor entre reinícios.

---

### 1. Overview & Core Concept

- **What It Does**: Cria automaticamente uma carteira EVM padrão (compatível com Base, Polygon, Arbitrum, Optimism, BNB Chain e Testnets) no primeiro login Google quando o usuário não possui carteira conectada. A carteira opera em todas as telas existentes (SIWE, EIP-712 para contatos/vínculos/faturas e transferências `USDC`/`USDT`), permite que o usuário escolha livremente entre manter a conveniência do desbloqueio apenas via Google ou ativar um **PIN Criptográfico Opcional**, e disponibiliza exportação temporária da chave `0x` para migração fácil para a MetaMask.
- **Target Audience / Persona**: Usuários brasileiros que entram com conta Google e precisam enviar ou receber stablecoins imediatamente sem instalar extensões Web3, mas com clareza total de que se trata de uma carteira operacional de passagem — não de uma conta bancária ou cofre de longo prazo.
- **Key Value**: Reduz a fricção de onboarding para segundos sem sacrificar a autonomia do usuário: quem quer agilidade opera direto pelo Google; quem quer blindagem extra ativa o PIN assumindo total responsabilidade por sua guarda; e todos podem migrar para autocustódia pura a qualquer momento.

---

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Primeiro Acesso com Google (Sem Carteira Prévia)**:
     - Usuário entra com **Entrar com Google**. Sem carteira vinculada no servidor ou no Firestore, o sistema provisiona a **Carteira Google (Integrada)** em modo padrão (sem PIN) e leva o usuário direto para a **Visão Geral**.
     - Uma faixa informativa inicial (dispensável pelo usuário) apresenta:
       - O endereço `0x...` criado e a necessidade de gás nativo da rede para realizar envios;
       - Aviso transparente de uso responsável: *"Esta plataforma não é um banco e não gera rendimentos. Use esta carteira apenas para movimentações pontuais e evite manter ativos guardados aqui."*;
       - Atalho direto para **Configurar proteção por PIN ou exportar para MetaMask**.
  2. **Escolha Consciente de Proteção por PIN (`Configurações → Segurança da Carteira`)**:
     - Um bloco comparativo claro exibe lado a lado os **benefícios e malefícios de cada escolha** antes que o usuário decida:
       - **Opção A — Sem PIN (Desbloqueio Automático via Google)**:
         - *Benefícios*: Acesso imediato em qualquer dispositivo via Google; sem risco de perda permanente por esquecimento de senha extra.
         - *Malefícios*: Qualquer pessoa com acesso ao seu navegador/dispositivo desbloqueado ou à sua conta Google poderá movimentar ativos e exportar a chave `0x`.
       - **Opção B — Com PIN Criptográfico Opcional (Proteção Extra)**:
         - *Benefícios*: A chave privada só é descriptografada com o PIN na sua sessão; mesmo com seu login Google aberto ou dispositivo desbloqueado, terceiros não conseguem operar após nova sessão nem exportar a chave `0x`.
         - *Malefícios ("Com grandes poderes, vêm grandes responsabilidades")*: **Não existe recuperação de PIN** por e-mail, suporte ou novo login Google. Se você perder ou esquecer o PIN, mesmo entrando na aplicação com sua conta Google, **seus ativos nesta carteira não poderão ser recuperados**.
     - Para ativar o PIN, o usuário digita o PIN (mínimo 6 caracteres), confirma, marca uma caixa de ciência obrigatória confirmando que entendeu a impossibilidade de recuperação, e salva. (Enquanto lembrar o PIN atual, também poderá desativar ou alterar o PIN nas configurações).
  3. **Desbloqueio da Sessão Quando o PIN Estiver Ativo**:
     - Ao fazer login em um novo dispositivo ou após expiração da sessão em memória, caso o usuário tenha optado pelo PIN, o aplicativo exibe um diálogo limpo **Desbloquear Carteira Google com PIN** antes de liberar assinaturas ou transferências (permitindo ainda navegar/consultar extratos ou trocar para MetaMask).
     - Mantém bloqueio temporário progressivo após tentativas incorretas para evitar força bruta, além de alerta informativo caso o usuário clique em "Esqueci meu PIN" explicando de forma honesta que não há recuperação e que só é possível abandonar o endereço atual e gerar uma nova carteira vazia caso deseje continuar sem o PIN antigo.
  4. **Envio, Vínculos, Faturas e Avisos de Saldo**:
     - Quando a Carteira Google está ativa, operações de envio, cadastro de contato, aceite de vínculo e quitação mostram confirmação interna detalhando rede, taxa, valor e gás nativo disponível.
     - Na **Visão Geral** e no fluxo de **Enviar**, uma nota discreta lembra que a plataforma não é banco nem remunera saldo, sugerindo transferir excedentes para uma carteira externa própria (MetaMask/Rabby/hardware wallet).
  5. **Exportação Temporária da Chave `0x` (30 segundos) + Guia MetaMask**:
     - Ao clicar em **Exportar chave privada**:
       - *Se o PIN estiver ativado*: exige digitação do PIN + caixa de confirmação de risco.
       - *Se o PIN estiver desativado*: exibe aviso explícito informando que a exportação não possui PIN adicional + caixa de confirmação de risco.
     - Após confirmar, abre a visualização temporária com a chave `0x` oculta por padrão, contador regressivo de **30 segundos** (`tabular-nums`), botões **Revelar / Ocultar**, **Copiar chave 0x** e **Limpar e fechar** (apagando a chave da memória ao fechar ou expirar), junto ao guia em 3 passos para importação na MetaMask.
  6. **Alternância e Convivência com Carteiras Externas**:
     - O modal **Conectar Carteira** preserva intactos MetaMask, Rabby, Coinbase e Sandbox (admin) e inclui a opção **Carteira Google (Integrada)**, permitindo alternar de carteira ativa sem apagar a carteira embutida do banco.

- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Interface financeira sóbria e transparente, preservando integralmente os 6 presets (`Alabastro Neutro`, `Mineral Azul`, `Esmeralda Suave`, `Ardósia Profunda`, `Grafite Puro`, `Oceano Noturno`) e tokens CSS existentes (`--app-bg`, `--app-surface`, `--app-surface-alt`, `--app-border`, `--app-text`, `--app-text-muted`, `--app-accent`, `--app-accent-fg`).
  - *Typography & Hierarchy*: `Plus Jakarta Sans` para títulos, `DM Sans` para explicações e comparativos de risco, `JetBrains Mono` com `.tabular-nums` para endereços `0x`, chave exportada e contador regressivo de 30s.
  - *Component Styling & Layout*: Cartões de superfície única com divisores finos (`border-[var(--app-border)]`), sem cartões aninhados desnecessários, sem pílulas decorativas para metadados estáticos (usando separador tipográfico `·`) e controles táteis confortáveis (`min-h-[40px]` desktop / `min-h-[44px]` mobile).
- **Interactive Feedback & Motion**:
  - Estados objetivos durante provisionamento inicial, desbloqueio com PIN, contagem regressiva de 30s na exportação, feedback visual ao copiar a chave e bloqueio preventivo quando faltar gás nativo para envios.

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Cifragem Real por PIN quando Ativado (Garantia Técnica da Irrecuperabilidade)**
  - *Chosen Approach*: No modo **Sem PIN**, a chave privada é cifrada com `AES-256-GCM` usando apenas a `ENCRYPTION_KEY` do servidor + AAD (`google_uid`). Quando o usuário **ativa o PIN**, a chave privada é re-cifrada em envelope usando uma chave derivada do **PIN** (`scrypt` com salt aleatório único por usuário) combinada com a chave do servidor, sem armazenar o PIN em texto claro nem em hash reversível. Ao desbloquear a sessão com o PIN, a chave fica apenas em cache volátil de sessão autenticada com TTL curto no servidor (ou é solicitada novamente em nova sessão/reinício).
  - *Why*: Garante honestidade criptográfica absoluta: a advertência de que "sem o PIN, mesmo logando com o Google os ativos não podem ser recuperados" passa a ser um fato técnico real, e não apenas um aviso visual.
  - *Alternatives Considered*: Apenas validar um hash de PIN na hora de exportar enquanto o servidor ainda conseguiria assinar transações sem o PIN. Descartado porque contradiria a premissa de que a perda do PIN impede a recuperação dos ativos mesmo com acesso ao login Google.

- **Decision 2 — Padrão Inicial Sem PIN + Opt-In Consciente para PIN**
  - *Chosen Approach*: A carteira nasce sem PIN no primeiro acesso para preservar o onboarding sem atrito, mas apresenta de forma imediata e clara em **Configurações → Segurança da Carteira** (e no atalho de boas-vindas) os prós e contras de ativar o PIN opcional e de não deixar saldo parado na plataforma.
  - *Why*: Evita perda acidental de acesso por usuários iniciantes que ainda não entendem responsabilidade criptográfica, enquanto oferece proteção forte com ciência explícita para quem escolher ativar o PIN.
  - *Alternatives Considered*: Tornar o PIN obrigatório já no primeiro login, descartado conforme solicitação para respeitar a escolha do usuário e destacar os riscos de ambas as opções.

- **Decision 3 — Arquitetura Nativa (`viem` + `AES-256-GCM`) & Preservação ao Trocar Provedor**
  - *Chosen Approach*: Implementação 100% nativa sobre a stack existente (`viem/accounts` + SQLite criptografado + Firebase Auth/Firestore apenas para metadados não secretos), preservando a carteira embutida mesmo se o usuário conectar MetaMask/Rabby temporariamente.
  - *Why*: Zero dependência de provedores externos pagos, compatibilidade total com as regras de negócio atuais e impossibilidade de perda da carteira embutida ao testar outras carteiras.

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**:

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    CLIENTE REACT (Navegador + Firebase Auth)            │
│                                                                         │
│  ┌──────────────────┐   ┌────────────────────┐   ┌───────────────────┐  │
│  │ Login Google     │   │ Gerenciador de     │   │ Segurança & PIN   │  │
│  │ (Firebase Auth)  │──►│ Carteira Ativa     │   │ - Prós & Contras  │  │
│  └────────┬─────────┘   │ - Google Embutida  │   │ - Ativar/Desativar│  │
│           │             │ - MetaMask / Rabby │   │ - Exportar 0x 30s │  │
│           │             │ - Coinbase / Sbox  │   └─────────┬─────────┘  │
│           │             └─────────┬──────────┘             │            │
└───────────┼───────────────────────┼────────────────────────┼────────────┘
            │ X-Firebase-Token      │ Bearer SIWE            │ POST + PIN (se ativo)
            ▼                       ▼                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                  API EXPRESS (Verificação Google + SIWE)                │
│                                                                         │
│  ┌──────────────────┐   ┌────────────────────┐   ┌───────────────────┐  │
│  │ Provisionamento  │   │ Assinador Híbrido  │   │ Cofre & KDF       │  │
│  │ 1º Acesso        │──►│ - SIWE & EIP-712   │   │ - Modo Sem PIN    │  │
│  │ (Modo Padrão)    │   │ - ERC-20 via RPC   │   │ - Modo PIN (scrypt│  │
│  └────────┬─────────┘   │ - Cache sessão TTL │   │   + AES-256-GCM)  │  │
│           │             └─────────┬──────────┘   └─────────┬─────────┘  │
│           ▼                       ▼                        ▼            │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Banco SQLite (embedded_wallets + google_wallet_links + audit_logs)│  │
│  │ encryption_mode: 'google_only' | 'google_plus_pin'                │  │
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
    - `google_uid` (PK), `user_id`, `address` (EIP-55), `encryption_mode` (`'google_only'` | `'google_plus_pin'`), `private_key_enc` (cifra `AES-256-GCM` com AAD vinculada ao `google_uid`; quando `encryption_mode === 'google_plus_pin'`, a chave de cifragem é derivada via `scrypt(pin, pin_salt)` combinada à `ENCRYPTION_KEY`), `pin_salt` (aleatório, nulo se sem PIN), `pin_verifier_hash` (para validar tentativas sem expor a chave derivada), `pin_failed_attempts`, `pin_locked_until`, `last_exported_at`, `created_at`, `updated_at`.
  - **Cache Volátil de Desbloqueio (Apenas em Memória do Servidor para `google_plus_pin`)**:
    - Mantém a chave de carteira desbloqueada vinculada ao `session_token` com expiração automática por inatividade e limpeza imediata ao desconectar/fazer logout, nunca gravada em disco nem enviada ao cliente durante operações cotidianas.
  - **Metadados no Firestore e Regras de Segurança**:
    - Inclusão de `'google-embedded'` no tipo `WalletProviderKind`, no `firebase-blueprint.json` e em `firestore.rules` (com validação ESLint e deploy via `DeployRules`), garantindo que **nenhuma chave privada, PIN ou salt seja persistido no Firestore**.
  - **Auditoria & Salvaguardas**:
    - Cabeçalho `Cache-Control: no-store` na exportação, limpeza imediata da chave `0x` no estado React ao zerar os 30s ou fechar o modal, bloqueio progressivo contra tentativas de PIN e registro em trilha de auditoria (`EMBEDDED_WALLET_CREATED`, `EMBEDDED_PIN_ENABLED`, `EMBEDDED_PIN_DISABLED`, `EMBEDDED_KEY_EXPORTED`, `EMBEDDED_WALLET_RESET`).

- **Interactive Component & State Mapping**:
  - **Ciclo Google (`App`)**: No login Google sem carteira prévia, provisiona automaticamente no modo `'google_only'`, emite SIWE e exibe o banner de boas-vindas com o aviso de "carteira de passagem / não é banco" e atalho para configurar PIN opcional. Se o usuário já tiver carteira embutida com `'google_plus_pin'` ativo e iniciar nova sessão, solicita o PIN para liberar operações de assinatura/envio (ou permite alternar para MetaMask/Rabby).
  - **Modal Conectar Carteira**: Exibe a **Carteira Google (Integrada)** junto às carteiras de extensão e Sandbox (admin), com descrição clara de custódia híbrida + saída livre para autocustódia.
  - **Painel Segurança da Carteira (`Configurações`)**:
    - Mostra o endereço `0x`, o modo atual (`Desbloqueio automático via Google` ou `Protegida por PIN criptográfico`), o quadro comparativo de **benefícios e malefícios de ambas as escolhas** e o lembrete de que a plataforma não é banco nem gera rendimentos.
    - Controles funcionais para **Ativar PIN** (com checkbox de ciência de irrecuperabilidade), **Alterar/Desativar PIN** (mediante PIN atual), **Exportar chave privada** (modal 30s + guia MetaMask) e fluxo seguro de **Substituir carteira esquecida** (exigindo dupla confirmação explícita de perda dos ativos do endereço anterior caso o usuário tenha esquecido o PIN).

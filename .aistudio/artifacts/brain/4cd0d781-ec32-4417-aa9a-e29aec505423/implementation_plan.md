# Carteira Embarcada Google, Exportação de Chave e Modo Prática Isolado

Este plano detalha a arquitetura para gerar automaticamente uma carteira EVM integrada ao login Google com proteção não custodial por PIN na nuvem, permitir a exportação segura da chave privada para carteiras como a MetaMask, manter extensões Web3 externas como alternativa de conexão e oferecer um Modo Prática isolado para adaptação dos usuários antes de operarem com ativos reais.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Decisões confirmadas para o desenho da solução:**
> 1. **Proteção e portabilidade da chave privada**: Geração 100% no navegador e criptografia client-side com PIN ou senha do usuário (WebCrypto PBKDF2 + AES-256-GCM) antes do envio do cofre cifrado para a nuvem vinculada à conta Google.
> 2. **Posicionamento de carteiras externas**: A carteira embarcada Google assume o papel de fluxo principal de entrada, mantendo MetaMask, Rabby e Coinbase Wallet totalmente funcionais como opções secundárias no mesmo motor de autenticação.
> 3. **Ambiente de adaptação para usuários comuns**: Criação de um **Modo Prática isolado por usuário**, separado do Sandbox administrativo atual e sem qualquer impacto sobre saldos, limites, faturas ou progressão de níveis (`N0` a `N4`) em produção.
> 4. **Momento da criação**: Disparo automático no primeiro acesso após o login Google quando o usuário ainda não possuir carteira vinculada nem cofre salvo.

> [!WARNING]
> **Realidade operacional de gás nativo em produção:** Uma carteira embarcada recém-criada nasce com saldo zero. Embora o usuário consiga autenticar sessões (SIWE), aceitar vínculos mútuos (EIP-712) e receber tokens imediatamente, qualquer envio real de USDC ou USDT em rede mainnet exigirá uma pequena fração da moeda nativa de gás (ETH na Base/Arbitrum/Optimism, POL na Polygon ou BNB na BNB Chain) no endereço gerado. A interface destacará esse requisito com endereço copiável e QR Code antes da primeira transferência real.

---

## 1. Overview & Core Concept

### Análise de Viabilidade e Estratégia de Produto

1. **Viabilidade Técnica da Carteira Embarcada Google**: Totalmente viável sobre a base existente sem quebrar a autenticação SIWE (EIP-4361), assinaturas EIP-712, indexador on-chain, sistema de faturas ou regras de risco. A carteira embarcada implementa exatamente a mesma interface interna de assinatura que hoje atende MetaMask e Sandbox, permitindo que todo o restante da plataforma trate o endereço resultante de forma idêntica a qualquer carteira EVM padrão.
2. **Por que manter MetaMask, Rabby e Coinbase Wallet como opção**:
   - **Onboarding sem barreiras vs. soberania avançada**: A carteira embarcada elimina o maior gargalo de entrada para novos usuários (instalar extensão, guardar 12 palavras antes mesmo de conhecer o app). Contudo, usuários cripto-nativos já possuem saldos, histórico e carteiras de hardware conectados à MetaMask ou Rabby.
   - **Jornada natural de graduação**: Como o sistema permite exportar a chave privada da carteira Google para importação na MetaMask, manter suporte a extensões externas garante continuidade para o usuário que começar na carteira embarcada e decidir migrar para gestão externa no futuro.
3. **Por que criar um Modo Prática isolado em vez de liberar o Sandbox atual**:
   - O Sandbox administrativo existente (`Maria Silva` e `João Costa`) utiliza dois endereços determinísticos fixos e compartilhados para testes integrados de QA e conciliação entre duas pontas. Liberá-lo para usuários finais faria com que todos compartilhassem os mesmos contatos, transferências, cobranças e limites.
   - Um **Modo Prática isolado por conta** entrega um espaço individual de treinamento (com saldo virtual simulado de USDC/USDT e opção de exploração das telas de Envio, Cobranças, Vínculos e Faturas) que preserva integralmente a integridade dos dados de produção, das faturas de taxa e do motor de promoção automática `N0` a `N4`.

### Público-Alvo e Benefício Principal

- **Novos usuários sem extensão Web3**: Entram com Google, definem um PIN em segundos e já dispõem de endereço EVM próprio, pronto para praticar sem risco ou receber ativos reais.
- **Usuários Web3 experientes**: Conectam MetaMask, Rabby ou Coinbase normalmente pelo botão secundário, sem necessidade de criar outra carteira.

---

## 2. User Experience & Visual Design

### Fluxos Principais do Usuário

```
[Login Google verificado]
        │
        ├── Já tem cofre embarcado? ──► [Solicita PIN de desbloqueio] ──► [SIWE automático + Sessão ativa]
        │                                    (ou "Conectar outra carteira")
        │
        ├── Já tem carteira externa vinculada? ──► [Fluxo atual de reconexão MetaMask/Rabby]
        │
        └── Primeiro acesso (sem carteira)
                  │
                  ▼
        [Assistente automático: Criar Carteira Google]
           ├─► Passo 1: Definir PIN (6+ caracteres) + confirmar ciência de backup
           ├─► Passo 2: Geração local do par de chaves + cofre cifrado + SIWE automático
           ├─► Opção discreta no rodapé: "Prefiro conectar MetaMask / Rabby / Coinbase"
           └─► Ao concluir: Escolha direta entre "Explorar no Modo Prática" ou "Usar Modo Real"
```

1. **Desbloqueio e Continuidade entre Dispositivos**:
   - Ao acessar em outro navegador ou dispositivo com a mesma conta Google, o app detecta o cofre cifrado na nuvem e exibe apenas um diálogo limpo pedindo o PIN de desbloqueio.
   - A chave descriptografada permanece somente na memória volátil da sessão atual (nunca gravada em texto claro no armazenamento local do navegador) e é limpa automaticamente ao desconectar a sessão, bloquear manualmente a carteira ou expirar o tempo de inatividade.
2. **Fluxo de Exportação Segura da Chave Privada (Backup / Migração para MetaMask)**:
   - Disponível no modal da carteira conectada e em uma nova seção dedicada de **Segurança e Carteira** na tela de **Configurações**.
   - Exige uma cerimônia em 3 etapas:
     1. Aviso explícito de risco irreversível (quem detém a chave controla os fundos; jamais compartilhar).
     2. Reautenticação com o PIN da carteira embarcada.
     3. Exibição mascarada por padrão, botão "Revelar por 30s" com contagem regressiva, botão de cópia com limpeza automática e guia passo a passo de 3 linhas para importar na MetaMask ("Adicionar conta ou carteira de hardware > Importar conta > Colar chave privada").
3. **Alternância entre Modo Prática e Modo Real**:
   - Controle segmentado claro dentro da área de contexto da conta (abaixo da barra superior ou no painel inicial e modal de carteira), com duas opções explícitas: **Modo Prática (Simulação)** e **Modo Real (Mainnet)**.
   - Quando em **Modo Prática**, uma faixa discreta e inequívoca na área de conteúdo sinaliza que os saldos, envios e faturas são simulados para aprendizado, disponibiliza um botão "Recarregar saldo fictício de prática" e oculta ou bloqueia ações irreversíveis em mainnet.

### Identidade Visual e Padrões de Interface

- **Alinhamento ao Design System Atual**: Aproveita integralmente os tokens semânticos vigentes (`--app-bg`, `--app-surface`, `--app-surface-alt`, `--app-border`, `--app-text`, `--app-text-muted`, `--app-accent`, `--app-accent-fg`), preservando compatibilidade total com os 6 modelos de tema Claro e Escuro.
- **Tipografia e Precisão Numérica**: Títulos em `Plus Jakarta Sans`, textos e formulários em `DM Sans`, e endereços EVM, hashes, contagens regressivas e chaves reveladas em `JetBrains Mono` com `tabular-nums`.
- **Restrições Estruturais**:
  - Manter o contrato limpo da barra superior (título da seção à esquerda, cotação e tema/ações à direita), evitando acúmulo de badges ou switches extras dentro do cabeçalho.
  - Zero caixas em estilo pill estático para status; estados como "Carteira Google", "MetaMask" ou "Modo Prática" aparecem como texto tipográfico limpo separado por `·` ou em controles segmentados funcionais.
  - Superfícies planas de elevação única com bordas de `1px`, sem cards aninhados nem bordas laterais espessas coloridas.
  - Feedback visual imediato em formulários de PIN (validação de força mínima, bloqueio temporário client-side após tentativas inválidas, estados de carregamento e toasts de conclusão em até 200ms).

---

## 3. Key Product Decisions & Trade-Offs

- **Cifra Zero-Knowledge com PIN vs. Custódia Transparente no Servidor**
  - *Abordagem escolhida*: Derivação de chave via **PBKDF2-HMAC-SHA256** (com alta contagem de iterações + salt aleatório de 16 bytes) alimentando **AES-256-GCM** no navegador para cifrar a chave privada antes de salvá-la no Firestore.
  - *Por que*: Preserva a promessa central da plataforma de arquitetura **não custodial** — nem o banco SQLite, nem o servidor Express, nem o administrador da plataforma conseguem ler ou movimentar fundos do usuário sem o PIN dele.
  - *Trade-off assumido*: Se o usuário esquecer o PIN e não tiver exportado a chave privada previamente, a carteira não pode ser recuperada pela equipe de suporte. Por isso o fluxo incentiva a exportação/backup após a criação e permite excluir/substituir a carteira vinculada apenas mediante confirmação explícita de risco.
  - *Alternativa descartada*: Cifrar a chave com segredo gerenciado no backend sem PIN (tornaria a plataforma custodiante de fato e exigiria proteção regulatória/KMS equivalente a custódia centralizada).

- **Posicionamento de Carteiras Externas (Embedded Principal + Externas Opcionais)**
  - *Abordagem escolhida*: No primeiro login Google sem carteira, abrir automaticamente a criação guiada da Carteira Google com link discreto para alternar para MetaMask, Rabby ou Coinbase; no modal completo de carteira, exibir a Carteira Google no bloco principal e a grade das carteiras externas logo abaixo.
  - *Por que*: Reduz drasticamente o abandono no primeiro acesso enquanto mantém 100% da flexibilidade para usuários Web3 avançados e cenários de migração pós-exportação.

- **Isolamento Total do Modo Prática vs. Produção**
  - *Abordagem escolhida*: Separar os dados e operações de prática por usuário em uma partição lógica independente (`environment = 'practice'` ou espaço dedicado no servidor/cliente), distinta tanto da produção real (`environment = 'production'`) quanto do Sandbox administrativo (`Maria`/`João`).
  - *Por que*: O usuário pode testar envio, criação de contato, aceitação de vínculo, emissão/pagamento de cobrança e geração de fatura sem gastar um centavo em gás, sem alterar sua cota diária real, sem gerar faturas reais pendentes e sem distorcer sua elegibilidade para promoção `N1`/`N2`.
  - *Alternativa descartada*: Liberar as contas compartilhadas `sandbox-a` e `sandbox-b` para todos os usuários (causaria colisão de dados entre usuários simultâneos e vazamento de histórico de testes).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Arquitetura e Fluxo de Componentes

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             Camada Cliente                              │
│                                                                         │
│  ┌──────────────────────┐   ┌──────────────────────┐   ┌─────────────┐  │
│  │  Autenticação Google │──►│  Motor de Cofre Web3 │──►│ Signer EVM  │  │
│  │   (Firebase Auth)    │   │ (PBKDF2 + AES-GCM)   │   │  (Viem Acc) │  │
│  └──────────────────────┘   └──────────┬───────────┘   └──────┬──────┘  │
│                                        │                      │         │
│  ┌──────────────────────┐   ┌──────────▼───────────┐   ┌──────▼──────┐  │
│  │  Assistente Criação /│   │  Provedor Unificado  │◄──┤  Extensões  │  │
│  │  Exportação Chave PK │   │ (Embedded / Externa) │   │ (MetaMask…) │  │
│  └──────────────────────┘   └──────────┬───────────┘   └─────────────┘  │
└────────────────────────────────────────┼────────────────────────────────┘
                                         │
             ┌───────────────────────────┴───────────────────────────┐
             ▼                                                       ▼
┌─────────────────────────────┐                        ┌─────────────────────────────┐
│      Firestore (Nuvem)      │                        │   Backend Express + SQLite  │
│                             │                        │                             │
│ • Perfil Privado Google     │                        │ • Sessões SIWE & Vínculos   │
│ • Carteira Vinculada        │                        │ • Motor Risco/Limites/Taxas │
│ • Cofre Cifrado (Vault)     │                        │ • Partição Modo Prática     │
│   [somente ciphertext+salt] │                        │   isolada por googleUid     │
│ • Contatos & Transferências │                        │ • Sandbox Admin (inalterado)│
└─────────────────────────────┘                        └─────────────────────────────┘
```

### Modelo de Dados e Estado

1. **Cofre Cifrado na Nuvem (`EmbeddedWalletVault` no Firestore em caminho privado do dono)**:
   - Campos: `ownerUid`, `address`, `cryptoVersion` (`"pbkdf2-aes256gcm-v1"`), `kdfIterations`, `saltB64`, `ivB64`, `ciphertextB64`, `exportConfirmedAt` (opcional/vazio até primeiro backup), `createdAt`, `updatedAt`.
   - **Regras de Segurança Firestore e Blueprint**: Atualização do blueprint de dados e das regras de segurança para incluir o documento privado `/users/{userId}/private/embedded_wallet` restrito estritamente ao proprietário autenticado (`isOwner(userId)`), com validação rígida de chaves permitidas, tamanho máximo dos campos Base64/checksum e imutabilidade do `address` e `ownerUid` após criação, além de ampliar `providerKind` em `LinkedWallet` para aceitar `'embedded'`.
2. **Provedor Unificado de Carteira (`WalletProviderKind`)**:
   - Extensão do tipo existente com `'embedded'`.
   - Estado em memória na sessão React para armazenar a instância de conta assinante desbloqueada apenas enquanto a aba estiver ativa ou dentro do timeout de bloqueio automático (ex.: 15 minutos sem uso, configurável em Configurações), evitando persistência da chave aberta em disco.
   - As funções de assinatura (`signMessageWithWallet`, `signTypedDataWithWallet`) e execução on-chain (`executeDirectErc20Transfer`) passam a utilizar a conta local `viem` conectada ao RPC público da rede selecionada quando `providerKind === 'embedded'`, com estimativa prévia de gás nativo e erro amigável quando o saldo nativo for insuficiente para pagar o gás da transação.
3. **Partição do Modo Prática Isolado (`practice` vs. `production`)**:
   - **Modo Produção**: Mantém 100% do comportamento atual no SQLite e Firestore (contatos, vínculos, transferências reais, faturas reais e limites reais `N0–N4`).
   - **Modo Prática**: Opera com um contexto isolado por `googleUid` (prefixo ou tabela/estado separado para saldos fictícios em USDC/USDT, contatos de treino, simulações de envio, emissão/pagamento de cobrança simulada e prévia de fatura), sem gravar nos registros de produção, sem acionar o indexador de blockchain real e sem interferir nas regras de promoção ou bloqueio da conta real.
   - **Sandbox Administrativo**: Permanece inalterado e restrito a contas Google administrativas autorizadas.

### Salvaguardas de Segurança Incorporadas

- **Chave privada nunca trafega para o servidor**: Toda geração de entropia (`crypto.getRandomValues` / `viem`), derivação de chave por PIN (`PBKDF2` com >= 310.000 iterações), cifragem, assinatura SIWE/EIP-712, assinatura de transações ERC-20 e exportação acontecem exclusivamente no navegador do usuário.
- **Proteção contra acesso indevido na sessão e exportação**:
  - A chave descriptografada fica apenas em referência de memória fechada na camada de carteira, jamais em `localStorage`, `sessionStorage`, logs ou estado serializável da UI.
  - A visualização da chave privada para exportação exige redigitação do PIN e confirmação de ciência, com mascaramento inicial, temporizador automático de ocultação (30 segundos) e opção de bloqueio imediato do cofre.
  - Limite progressivo de tentativas incorretas de PIN no desbloqueio/exportação para dificultar força bruta local.
- **Validação de esquema no servidor e Firestore**: Todas as rotas de vínculo, restauração de sessão e alternância de ambiente validam estritamente os identificadores, endereços EIP-55 e permissões de propriedade no servidor e nas regras do Firestore.

### Mapeamento Interativo de Fluxos e Componentes

1. **Modal de Ativação e Conexão**:
   - *Carteira Google ainda inexistente*: Exibe passo guiado "Criar sua Carteira Google" com criação e confirmação de PIN (mínimo 6 caracteres, indicador visual de força), caixa de ciência sobre responsabilidade pelo PIN/backup e botão primário "Criar e conectar carteira". Logo abaixo, ação discreta "Conectar MetaMask ou carteira externa" que alterna para a grade de carteiras de navegador.
   - *Cofre já existente, porém bloqueado*: Exibe o endereço resumido da Carteira Google do usuário e solicita apenas o PIN para desbloquear e autenticar a sessão SIWE em seguida; inclui opção "Trocar para carteira externa".
2. **Barra de Contexto e Indicador de Carteira / Ambiente**:
   - Exibe estado claro da conexão atual (`Carteira Google · 0x...` ou `MetaMask · 0x...`), botão de acesso rápido ao gerenciador de carteira (bloquear, exportar chave, trocar carteira) e seletor limpo entre **Modo Prática** e **Modo Real**.
3. **Configurações — Segurança da Carteira Embarcada**:
   - Bloco dedicado para: status do backup ("Backup recomendado" / "Exportado em..."), alteração de PIN (exige PIN atual + novo PIN, re-cifra o mesmo segredo no cliente e atualiza o cofre no Firestore), bloqueio manual da carteira e botão **Exportar chave privada para MetaMask** (abre o modal de exportação em 3 etapas).
4. **Fluxo de Envio & Visão Geral com Carteira Embarcada**:
   - Na **Visão Geral** e no **Enviar**: quando o usuário estiver com a Carteira Google no **Modo Real** e sem saldo nativo de gás na rede selecionada, exibir instrução objetiva para depositar tokens e uma pequena fração do token nativo (`ETH`, `POL` ou `BNB`) no endereço da carteira, com botão de copiar endereço.
   - No **Modo Prática**: saldos simulados já pré-carregados (com botão de resetar/reabastecer saldo fictício) e todas as etapas completas de simulação funcionando sem dependência de gás nem gravação em produção.

### Alinhamento com Testes e Governança Documental

- Atualização da suíte de testes unitários cobrindo: cifragem/decifragem AES-GCM com PIN válido e rejeição com PIN errado, assinatura SIWE/EIP-712 via conta embarcada, validação das regras Firestore com `eslint` para o novo documento `/users/{userId}/private/embedded_wallet`, isolamento de dados entre Modo Prática e Modo Real, e renderização dos fluxos de criação, desbloqueio e exportação.
- Atualização obrigatória dos guias da Central de Ajuda (acesso e carteira, visão geral, configurações e segurança) e registro no `CHANGELOG.md`, validados via verificação documental automatizada.

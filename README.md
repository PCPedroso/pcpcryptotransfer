<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# PCP Crypto Transfer

Aplicação não custodial de envio e cobrança de stablecoins (USDC / USDT) em redes L2 com referência em R$, assinatura SIWE (EIP-4361), autorizações EIP-712 e controle de faturas.

## Regra Obrigatória de Testes Unitários

Toda alteração, novo recurso ou evento da aplicação **deve** estar coberto por testes unitários e/ou de integração antes de qualquer entrega:

1. **Executar os testes:** `npm test` (roda com SQLite isolado em memória `:memory:` sem alterar dados locais).
2. **Verificar cobertura:** `npm run test:coverage`.
3. **Validar tipagem e build:** `npm run lint` e `npm run build`.
4. **Cobertura esperada por camada:**
   - `shared/`: formatação, aritmética de precisão BigInt e catálogo de redes/tokens.
   - `server/`: SIWE, EIP-712, Firebase/Google auth, cotações, travas, limites, risco/anti-poisoning, indexador, conciliação e rotas HTTP.
   - `src/lib/` e `src/components/`: cliente HTTP/tokens em memória, tema, carteira/sandbox e regras de exibição/autorização na UI.

## Regra Obrigatória de Documentação de Alterações Relevantes

Toda alteração que impacte a experiência do usuário, as regras do sistema ou os contratos de integração **deve** ser documentada antes da entrega para manter a precisão da futura **Central de Ajuda**:

1. **Quando atualizar obrigatoriamente:**
   - Mudanças em fluxos, telas ou botões visíveis ao usuário;
   - Alterações em limites, níveis (`N0`–`N4`), taxas, prazos ou motivos de bloqueio;
   - Novos endpoints (`/api/v1/*`), webhooks ou eventos de sistema.
2. **Onde atualizar:**
   - Guia da tela ou módulo afetado em `docs/help/*.md` (mantendo frontmatter e as 4 seções padrão);
   - Registro cronológico em [`CHANGELOG.md`](CHANGELOG.md) referenciando o `id` do guia (`[\`id\`]`).
3. **Validação automatizada:**
   - Execute `npm run docs:check` (também verificada automaticamente em `npm test`) para garantir 100% de cobertura das telas, rotas de API, parâmetros críticos e integridade do `CHANGELOG.md`.
   - Consulte as regras completas e o modelo de guia em [`docs/DOCUMENTATION_GOVERNANCE.md`](docs/DOCUMENTATION_GOVERNANCE.md).

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Run the unit test suite:
   `npm test`
3. Run the app:
   `npm run dev`

## Ambiente Firebase Isolado por Desenvolvedor (`.env`)

Por padrão, o projeto lê `firebase-applet-config.json`. Para trabalhar em previews remotos (como AI Studio) ou com um projeto Firebase próprio sem sobrescrever o arquivo versionado no Git:

1. Crie um arquivo `.env` na raiz (ignorado pelo `.gitignore`) copiando `.env.example`.
2. Preencha as variáveis `VITE_FIREBASE_*` do seu projeto Firebase de desenvolvimento (mantendo `firebase-applet-config.json` intacto).
3. No Firebase Console do seu projeto de dev, habilite o provedor **Google**, autorize os domínios de preview (`ais-dev-*` / `ais-pre-*`) e publique as regras de `firestore.rules`.

Consulte o passo a passo completo e troubleshooting em [`docs/FIREBASE_DEV_SETUP.md`](docs/FIREBASE_DEV_SETUP.md).

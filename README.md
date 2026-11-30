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

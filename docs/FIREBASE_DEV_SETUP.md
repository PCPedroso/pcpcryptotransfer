# Guia Rápido: Configurar Firebase e Ambiente de Dev (Multi-desenvolvedor)

Use este roteiro sempre que importar/clonar o **PCP Crypto Transfer** em um novo workspace do AI Studio ou na máquina de outro desenvolvedor. Assim você evita o erro `auth/unauthorized-domain` e não sobrescreve o `firebase-applet-config.json` compartilhado no Git.

---

## Por que o erro acontece?

1. O repositório traz um `firebase-applet-config.json` padrão compartilhado.
2. Cada importação no AI Studio gera subdomínios próprios (`ais-dev-<id>.us-west1.run.app` e `ais-pre-<id>.us-west1.run.app`).
3. O **Firebase Authentication** bloqueia login Google (`auth/unauthorized-domain`) se o domínio exato de acesso não estiver cadastrado em **Authorized domains** (wildcards como `*.run.app` não são aceitos).
4. **Exceção:** rodando localmente em `http://localhost:3000`, `localhost` já vem autorizado por padrão.

---

## Passo a passo (leva ~3 minutos)

### 1. Criar ou escolher um projeto Firebase de desenvolvimento
No [Firebase Console](https://console.firebase.google.com/):
1. Use um projeto Firebase seu (ou crie um exclusivo para dev, ex.: `pcp-crypto-dev`).
2. Crie um **Web App** (`</>`) em **Project settings → General → Your apps** e copie `projectId`, `apiKey`, `authDomain` e `appId`.
3. Crie o banco **Cloud Firestore** (padrão `(default)`).

### 2. Habilitar o Login Google
No Firebase Console do seu projeto de dev:
1. Acesse **Authentication → Sign-in method**.
2. Ative o provedor **Google**, selecione o e-mail de suporte e salve.

### 3. Autorizar os domínios do preview (AI Studio / Staging)
No Firebase Console do seu projeto de dev:
1. Acesse **Authentication → Settings → Authorized domains → Add domain**.
2. Adicione os dois hosts do seu workspace do AI Studio (sem `https://` e sem barra no final):
   - `ais-dev-<seu-hash>.us-west1.run.app`
   - `ais-pre-<seu-hash>.us-west1.run.app`

### 4. Aplicar as regras de segurança do Firestore
No Firebase Console do seu projeto de dev:
1. Acesse **Firestore Database → Rules**.
2. Cole o conteúdo de `firestore.rules` da raiz deste repositório e clique em **Publish**.

### 5. Configurar o `.env` local (sem commitar)
Copie `.env.example` para `.env` e preencha apenas as variáveis do seu projeto Firebase:

```env
ADMIN_PASSCODE=dev-admin-2026

VITE_FIREBASE_PROJECT_ID=seu-projeto-dev
VITE_FIREBASE_API_KEY=sua-api-key-web
VITE_FIREBASE_AUTH_DOMAIN=seu-projeto-dev.firebaseapp.com
VITE_FIREBASE_APP_ID=1:000000000000:web:xxxxxxxxxxxx
VITE_FIREBASE_FIRESTORE_DATABASE_ID=(default)
```

> **Padrões automáticos:** `SQLITE_DB_PATH` (`data/lastro.db`), `ENCRYPTION_KEY`, `SESSION_SECRET` e os `RPC_*_URL` públicos já têm padrão automático no código — só preencha no `.env` se precisar sobrescrever. O backend também usa automaticamente `VITE_FIREBASE_PROJECT_ID` para validar os tokens Google.

### 6. Reiniciar e validar
```bash
npm install
npm test
npm run lint
npm run dev
```

---

## Troubleshooting Rápido

| Sintoma | Causa provável | Solução |
|---|---|---|
| `Este domínio ainda não está autorizado no projeto Firebase para login Google.` | Falta cadastrar a URL `ais-dev-...` / `ais-pre-...` no Firebase Auth | Passo 3 (Authorized domains) |
| `Sessão Google inválida` (`401 GOOGLE_AUTH_INVALID`) | Servidor não recarregou o `.env` após alteração | Reinicie o servidor de desenvolvimento |
| `Missing or insufficient permissions` no Firestore | `firestore.rules` não publicadas no projeto dev ou `databaseId` errado | Passo 4 + confira `VITE_FIREBASE_FIRESTORE_DATABASE_ID` |
| `Blocked request. This host (...) is not allowed` | Vite bloqueando host de proxy externo | Já configurado em `vite.config.ts` (`allowedHosts: true`) |

import { useState } from 'react';
import { AlertTriangle, LockKeyhole, Moon, ShieldCheck, Sun, Wallet } from 'lucide-react';
import { signInWithGooglePopup } from '../lib/firebase.ts';

interface Props {
  activeMode: 'light' | 'dark';
  onToggleTheme: () => void;
}

function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'O popup de login com o Google foi fechado antes da conclusão. Tente novamente.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login do Google. Permita popups para este site e tente novamente.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este domínio ainda não está autorizado no projeto Firebase para login Google.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Não foi possível concluir a autenticação com sua conta Google.';
}

export function GoogleLoginGate({ activeMode, onToggleTheme }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setError(formatGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] flex flex-col transition-colors">
      <header className="flex h-16 items-center justify-between border-b border-[var(--app-border)] bg-[var(--app-surface)] px-4 sm:px-8">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-lg font-bold tracking-tight text-[var(--app-text)]">
            PCP Crypto Transfer
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)]"
        >
          {activeMode === 'light' ? (
            <>
              <Moon className="h-3.5 w-3.5 text-[var(--app-text-muted)]" />
              <span>Modo Escuro</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span>Modo Claro</span>
            </>
          )}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-xl rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--app-accent-fg)]">
              <LockKeyhole className="h-3.5 w-3.5" />
              Acesso protegido por conta Google
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--app-text)] text-balance">
              Entre no PCP Crypto Transfer
            </h1>
            <p className="text-sm text-[var(--app-text-muted)] leading-relaxed">
              Antes de acessar cotações, contatos, cobranças e envios de stablecoins em R$, faça login com sua conta Google verificada.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 border-y border-[var(--app-border)] py-5 text-xs text-[var(--app-text-muted)]">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--app-text)]">
                <ShieldCheck className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
                Autenticação Google
              </div>
              <p>Sessão verificada pelo servidor antes de liberar qualquer recurso da plataforma.</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--app-text)]">
                <Wallet className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
                100% não custodial
              </div>
              <p>Após o login Google, conecte sua carteira Web3 ou use o Modo Sandbox.</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--app-text)]">
                <LockKeyhole className="h-4 w-4 text-[var(--app-accent-fg)] shrink-0" />
                Privacidade
              </div>
              <p>Nunca acessamos suas chaves privadas ou seed phrases.</p>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="flex w-full items-center justify-center gap-3 rounded-xl bg-[var(--app-accent)] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[var(--app-accent-hover)] disabled:opacity-60"
            >
              <svg className="h-5 w-5 shrink-0 bg-white rounded-full p-0.5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>{loading ? 'Autenticando com Google...' : 'Entrar com Google'}</span>
            </button>

            <p className="text-center text-[11px] text-[var(--app-text-muted)]">
              PCP Crypto Transfer · Autenticação Google via Firebase Authentication
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

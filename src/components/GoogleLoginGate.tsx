import { useState } from 'react';
import { AlertTriangle, EyeOff, KeyRound, LockOpen, Moon, Sun, Wallet } from 'lucide-react';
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
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--app-text)] flex flex-col justify-between px-4 py-6 sm:px-8 sm:py-8 transition-colors">
      <header className="max-w-lg w-full mx-auto flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--app-accent)] flex items-center justify-center text-white shrink-0">
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-[var(--app-text)] truncate">
            PCP Crypto Transfer
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Alternar tema claro ou escuro"
          className="inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] px-3 text-xs font-medium text-[var(--app-text)] hover:bg-[var(--app-surface-alt)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {activeMode === 'light' ? (
            <>
              <Moon className="h-4 w-4 text-[var(--app-text-muted)]" />
              <span className="hidden sm:inline">Modo Escuro</span>
            </>
          ) : (
            <>
              <Sun className="h-4 w-4 text-amber-400" />
              <span className="hidden sm:inline">Modo Claro</span>
            </>
          )}
        </button>
      </header>

      <main className="max-w-lg w-full mx-auto my-6">
        <section
          aria-labelledby="login-heading"
          className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 sm:p-8 flex flex-col gap-6"
        >
          <header className="flex flex-col gap-2">
            <h1
              id="login-heading"
              className="font-display text-2xl sm:text-[28px] font-bold tracking-tight leading-tight text-[var(--app-text)] text-balance"
            >
              Acesso à plataforma
            </h1>
            <p className="text-sm text-[var(--app-text-muted)] leading-relaxed text-pretty">
              Transferências e cobranças em USDC e USDT referenciadas em Reais (R$), com controle total na sua carteira.
            </p>
          </header>

          <div className="flex flex-col gap-3">
            <div className="p-3.5 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] flex items-start gap-3">
              <KeyRound className="h-5 w-5 text-[var(--app-accent-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-medium text-[var(--app-text)]">Autenticação Google</h2>
                <p className="text-xs text-[var(--app-text-muted)] leading-relaxed">
                  Sessão protegida pelo servidor para vínculos, contatos e faturas de taxas.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] flex items-start gap-3">
              <LockOpen className="h-5 w-5 text-[var(--app-accent-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-medium text-[var(--app-text)]">100% não custodial</h2>
                <p className="text-xs text-[var(--app-text-muted)] leading-relaxed">
                  Seus fundos nunca passam pela plataforma; toda assinatura ocorre na sua carteira.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[var(--app-surface-alt)] border border-[var(--app-border)] flex items-start gap-3">
              <EyeOff className="h-5 w-5 text-[var(--app-accent-fg)] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-sm font-medium text-[var(--app-text)]">Privacidade</h2>
                <p className="text-xs text-[var(--app-text-muted)] leading-relaxed">
                  Nenhuma chave privada ou seed phrase é solicitada ou armazenada.
                </p>
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full inline-flex items-center justify-center gap-3 min-h-[48px] rounded-lg bg-[var(--app-accent)] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[var(--app-accent-hover)] disabled:opacity-60 cursor-pointer"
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
        </section>
      </main>

      <footer className="max-w-lg w-full mx-auto text-center">
        <p className="text-[11px] text-[var(--app-text-muted)]">
          Não custodial · Rede pública rastreável · Autenticação OAuth + SIWE (EIP-4361)
        </p>
      </footer>
    </div>
  );
}

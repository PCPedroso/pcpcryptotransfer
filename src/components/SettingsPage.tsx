import { Check, Moon, Sun } from 'lucide-react';
import type { EmbeddedWalletStatus } from '../../shared/types.ts';
import {
  DARK_PRESETS,
  LIGHT_PRESETS,
  type DarkPresetId,
  type LightPresetId,
  type ThemeMode,
  type ThemePreferences,
} from '../lib/theme.ts';
import {
  EmbeddedWalletSecurityPanel,
  type ResetEmbeddedResult,
} from './EmbeddedWalletSecurityPanel.tsx';

interface Props {
  preferences: ThemePreferences;
  onUpdatePreferences: (next: ThemePreferences) => void;
  embeddedStatus?: EmbeddedWalletStatus | null;
  walletAddress?: string | null;
  onRefreshEmbeddedStatus?: () => Promise<void>;
  onResetEmbeddedWallet?: (res: ResetEmbeddedResult) => Promise<void> | void;
  onProvisionEmbeddedWallet?: () => Promise<void>;
}

export function SettingsPage({
  preferences,
  onUpdatePreferences,
  embeddedStatus = null,
  walletAddress = null,
  onRefreshEmbeddedStatus,
  onResetEmbeddedWallet,
  onProvisionEmbeddedWallet,
}: Props) {
  function selectLightDefault(id: LightPresetId) {
    onUpdatePreferences({
      ...preferences,
      defaultLightPreset: id,
      activeMode: 'light',
    });
  }

  function selectDarkDefault(id: DarkPresetId) {
    onUpdatePreferences({
      ...preferences,
      defaultDarkPreset: id,
      activeMode: 'dark',
    });
  }

  function selectDefaultStartupMode(mode: ThemeMode) {
    onUpdatePreferences({
      ...preferences,
      defaultMode: mode,
      activeMode: mode,
    });
  }

  return (
    <div className="space-y-5">
      {onRefreshEmbeddedStatus && (
        <EmbeddedWalletSecurityPanel
          embeddedStatus={embeddedStatus}
          walletAddress={walletAddress}
          onRefreshStatus={onRefreshEmbeddedStatus}
          onResetWalletDone={onResetEmbeddedWallet}
          onProvisionWallet={onProvisionEmbeddedWallet}
        />
      )}

      <section className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Aparência e Modelos de Tema</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Escolha um modelo padrão para o modo claro e um modelo padrão para o modo escuro. O botão na barra superior alterna rapidamente entre essas duas escolhas.
            </p>
          </div>

          <div className="flex flex-col gap-1.5 w-full sm:w-auto shrink-0">
            <span className="text-xs font-medium text-[var(--app-text-muted)] sm:text-right">
              Padrão inicial ao abrir
            </span>
            <div
              role="group"
              aria-label="Padrão inicial ao abrir"
              className="grid grid-cols-2 items-center gap-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-alt)] p-1 w-full sm:w-auto"
            >
              <button
                type="button"
                aria-pressed={preferences.defaultMode === 'light'}
                onClick={() => selectDefaultStartupMode('light')}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] rounded-md px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  preferences.defaultMode === 'light'
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5 shrink-0" />
                Claro
              </button>
              <button
                type="button"
                aria-pressed={preferences.defaultMode === 'dark'}
                onClick={() => selectDefaultStartupMode('dark')}
                className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] rounded-md px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  preferences.defaultMode === 'dark'
                    ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                    : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5 shrink-0" />
                Escuro
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Painel: Modelos de Modo Claro */}
      <section
        aria-labelledby="light-presets-heading"
        className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-3 border-b border-[var(--app-border)] pb-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-500">
            <Sun className="h-4 w-4" />
          </div>
          <div>
            <h3 id="light-presets-heading" className="text-sm font-semibold text-[var(--app-text)]">
              Modelos de Modo Claro
            </h3>
            <p className="text-xs text-[var(--app-text-muted)]">
              Defina o seu padrão claro para uso diurno
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {LIGHT_PRESETS.map((preset) => {
            const selected = preferences.defaultLightPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectLightDefault(preset.id as LightPresetId)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[var(--app-accent)] ring-1 ring-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                    : 'border-[var(--app-border)] bg-[var(--app-surface-alt)] hover:border-[var(--app-text-muted)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--app-text)]">{preset.name}</span>
                    {selected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--app-accent-fg)] shrink-0">
                        <Check className="h-3.5 w-3.5" />
                        Padrão claro
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--app-text-muted)]">{preset.description}</p>
                </div>

                {/* Miniatura de paleta */}
                <div
                  className="mt-4 flex items-center gap-2 rounded-lg border border-slate-200 p-2.5"
                  style={{ backgroundColor: preset.previewBg }}
                >
                  <div
                    className="h-6 flex-1 rounded border border-slate-200"
                    style={{ backgroundColor: preset.previewSurface }}
                  />
                  <div
                    className="h-6 w-12 rounded"
                    style={{ backgroundColor: preset.previewAccent }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Painel: Modelos de Modo Escuro */}
      <section
        aria-labelledby="dark-presets-heading"
        className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-4 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-3 border-b border-[var(--app-border)] pb-3.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-500/25 bg-sky-500/10 text-sky-400">
            <Moon className="h-4 w-4" />
          </div>
          <div>
            <h3 id="dark-presets-heading" className="text-sm font-semibold text-[var(--app-text)]">
              Modelos de Modo Escuro
            </h3>
            <p className="text-xs text-[var(--app-text-muted)]">
              Defina o seu padrão escuro para uso noturno
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {DARK_PRESETS.map((preset) => {
            const selected = preferences.defaultDarkPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectDarkDefault(preset.id as DarkPresetId)}
                className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all cursor-pointer ${
                  selected
                    ? 'border-[var(--app-accent)] ring-1 ring-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                    : 'border-[var(--app-border)] bg-[var(--app-surface-alt)] hover:border-[var(--app-text-muted)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[var(--app-text)]">{preset.name}</span>
                    {selected && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--app-accent-fg)] shrink-0">
                        <Check className="h-3.5 w-3.5" />
                        Padrão escuro
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--app-text-muted)]">{preset.description}</p>
                </div>

                {/* Miniatura de paleta */}
                <div
                  className="mt-4 flex items-center gap-2 rounded-lg border border-slate-700 p-2.5"
                  style={{ backgroundColor: preset.previewBg }}
                >
                  <div
                    className="h-6 flex-1 rounded border border-slate-700"
                    style={{ backgroundColor: preset.previewSurface }}
                  />
                  <div
                    className="h-6 w-12 rounded"
                    style={{ backgroundColor: preset.previewAccent }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

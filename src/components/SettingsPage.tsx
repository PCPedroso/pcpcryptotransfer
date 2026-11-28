import { Check, Moon, Sun } from 'lucide-react';
import {
  DARK_PRESETS,
  LIGHT_PRESETS,
  type DarkPresetId,
  type LightPresetId,
  type ThemeMode,
  type ThemePreferences,
} from '../lib/theme.ts';

interface Props {
  preferences: ThemePreferences;
  onUpdatePreferences: (next: ThemePreferences) => void;
}

export function SettingsPage({ preferences, onUpdatePreferences }: Props) {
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
    <div className="space-y-6">
      <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-6 space-y-4">
        <div className="flex flex-col justify-between gap-4 border-b border-[var(--app-border)] pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-[var(--app-text)]">Aparência e Modelos de Tema</h2>
            <p className="mt-1 text-xs text-[var(--app-text-muted)]">
              Escolha um modelo padrão para o modo claro e um modelo padrão para o modo escuro. O botão na barra superior alterna rapidamente entre essas duas escolhas.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--app-surface-alt)] p-1 shrink-0">
            <button
              type="button"
              onClick={() => selectDefaultStartupMode('light')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                preferences.defaultMode === 'light'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Padrão inicial: Claro
            </button>
            <button
              type="button"
              onClick={() => selectDefaultStartupMode('dark')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                preferences.defaultMode === 'dark'
                  ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-xs'
                  : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Padrão inicial: Escuro
            </button>
          </div>
        </div>

        {/* Modelos de Modo Claro */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--app-text)]">
            <Sun className="h-4 w-4 text-amber-500" />
            <span>Modelos de Modo Claro (defina o seu padrão claro)</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {LIGHT_PRESETS.map((preset) => {
              const selected = preferences.defaultLightPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => selectLightDefault(preset.id as LightPresetId)}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? 'border-[var(--app-accent)] ring-1 ring-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-text-muted)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--app-text)]">{preset.name}</span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--app-accent-fg)]">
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
        </div>

        {/* Modelos de Modo Escuro */}
        <div className="space-y-3 pt-4 border-t border-[var(--app-border)]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--app-text)]">
            <Moon className="h-4 w-4 text-sky-400" />
            <span>Modelos de Modo Escuro (defina o seu padrão escuro)</span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {DARK_PRESETS.map((preset) => {
              const selected = preferences.defaultDarkPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => selectDarkDefault(preset.id as DarkPresetId)}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? 'border-[var(--app-accent)] ring-1 ring-[var(--app-accent)] bg-[var(--app-accent-soft)]'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)] hover:border-[var(--app-text-muted)]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--app-text)]">{preset.name}</span>
                      {selected && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--app-accent-fg)]">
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
        </div>
      </div>
    </div>
  );
}

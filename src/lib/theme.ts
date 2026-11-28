export type ThemeMode = 'light' | 'dark';

export type LightPresetId = 'light-alabaster' | 'light-mineral' | 'light-emerald';
export type DarkPresetId = 'dark-slate' | 'dark-graphite' | 'dark-ocean';
export type ThemePresetId = LightPresetId | DarkPresetId;

export interface ThemePresetMeta {
  id: ThemePresetId;
  mode: ThemeMode;
  name: string;
  description: string;
  previewBg: string;
  previewSurface: string;
  previewAccent: string;
}

export const LIGHT_PRESETS: ThemePresetMeta[] = [
  {
    id: 'light-alabaster',
    mode: 'light',
    name: 'Alabastro Neutro',
    description: 'Fundo claro suave com contraste nítido e destaque petróleo.',
    previewBg: '#f8fafc',
    previewSurface: '#ffffff',
    previewAccent: '#0f766e',
  },
  {
    id: 'light-mineral',
    mode: 'light',
    name: 'Papel Mineral',
    description: 'Cinza frio corporativo com destaque azul institucional.',
    previewBg: '#f1f5f9',
    previewSurface: '#ffffff',
    previewAccent: '#1d4ed8',
  },
  {
    id: 'light-emerald',
    mode: 'light',
    name: 'Fintech Verde',
    description: 'Superfícies claras levemente minerais com verde esmeralda.',
    previewBg: '#f4f9f7',
    previewSurface: '#ffffff',
    previewAccent: '#047857',
  },
];

export const DARK_PRESETS: ThemePresetMeta[] = [
  {
    id: 'dark-slate',
    mode: 'dark',
    name: 'Ardósia Noturna',
    description: 'Azul-ardósia profundo com alto conforto visual e destaque teal.',
    previewBg: '#0b1120',
    previewSurface: '#111827',
    previewAccent: '#0d9488',
  },
  {
    id: 'dark-graphite',
    mode: 'dark',
    name: 'Grafite Puro',
    description: 'Preto neutro minimalista com bordas sutis e acento esmeralda.',
    previewBg: '#09090b',
    previewSurface: '#141417',
    previewAccent: '#059669',
  },
  {
    id: 'dark-ocean',
    mode: 'dark',
    name: 'Abissal Marinho',
    description: 'Marinho escuro de baixa fadiga com contraste ciano.',
    previewBg: '#060d1a',
    previewSurface: '#0d182b',
    previewAccent: '#0891b2',
  },
];

export interface ThemePreferences {
  activeMode: ThemeMode;
  defaultMode: ThemeMode;
  defaultLightPreset: LightPresetId;
  defaultDarkPreset: DarkPresetId;
}

const STORAGE_KEY = 'lastro_theme_preferences_v1';

const DEFAULT_PREFS: ThemePreferences = {
  activeMode: 'light',
  defaultMode: 'light',
  defaultLightPreset: 'light-alabaster',
  defaultDarkPreset: 'dark-slate',
};

export function loadThemePreferences(): ThemePreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    const defaultLightPreset = LIGHT_PRESETS.some((p) => p.id === parsed.defaultLightPreset)
      ? (parsed.defaultLightPreset as LightPresetId)
      : DEFAULT_PREFS.defaultLightPreset;
    const defaultDarkPreset = DARK_PRESETS.some((p) => p.id === parsed.defaultDarkPreset)
      ? (parsed.defaultDarkPreset as DarkPresetId)
      : DEFAULT_PREFS.defaultDarkPreset;
    const defaultMode: ThemeMode = parsed.defaultMode === 'dark' ? 'dark' : 'light';
    const activeMode: ThemeMode = parsed.activeMode === 'dark' || parsed.activeMode === 'light'
      ? parsed.activeMode
      : defaultMode;

    return {
      activeMode,
      defaultMode,
      defaultLightPreset,
      defaultDarkPreset,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveThemePreferences(prefs: ThemePreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage restrictions
  }
}

export function applyThemeToDocument(prefs: ThemePreferences): void {
  const root = document.documentElement;
  const presetId =
    prefs.activeMode === 'dark' ? prefs.defaultDarkPreset : prefs.defaultLightPreset;

  root.setAttribute('data-theme', presetId);
  if (prefs.activeMode === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

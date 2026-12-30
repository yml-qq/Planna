export type PaletteId =
  | 'default'
  | 'slate'
  | 'red'
  | 'orange'
  | 'amber'
  | 'lime'
  | 'green'
  | 'teal'
  | 'sky'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink'

export interface ShadcnTokens {
  background: string
  foreground: string
  card: string
  cardForeground: string
  popover: string
  popoverForeground: string
  primary: string
  primaryForeground: string
  secondary: string
  secondaryForeground: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  destructive: string
  border: string
  input: string
  ring: string
  sidebar: string
  sidebarForeground: string
  sidebarPrimary: string
  sidebarPrimaryForeground: string
  sidebarAccent: string
  sidebarAccentForeground: string
  sidebarBorder: string
  sidebarRing: string
}

export interface ThemePalette {
  id: PaletteId
  name: string
  /** Clears inline tokens and restores the app's original light/dark CSS themes. */
  legacy?: boolean
  light: ShadcnTokens
  dark: ShadcnTokens
}

type ColorScale = Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950, string>

/** Original Planna light/dark palette, kept as the default choice. */
const DEFAULT_PALETTE: ThemePalette = {
  id: 'default',
  name: '默认',
  legacy: true,
  light: {
    background: '#ffffff',
    foreground: '#18181b',
    card: '#ffffff',
    cardForeground: '#18181b',
    popover: '#ffffff',
    popoverForeground: '#18181b',
    primary: '#d63b3f',
    primaryForeground: '#ffffff',
    secondary: '#fafafa',
    secondaryForeground: '#18181b',
    muted: '#f7f7f8',
    mutedForeground: '#71717a',
    accent: '#fdeeee',
    accentForeground: '#d63b3f',
    destructive: '#c03136',
    border: 'rgba(24, 24, 27, 0.08)',
    input: 'rgba(24, 24, 27, 0.16)',
    ring: '#d63b3f',
    sidebar: '#f6f6f7',
    sidebarForeground: '#18181b',
    sidebarPrimary: '#d63b3f',
    sidebarPrimaryForeground: '#ffffff',
    sidebarAccent: '#fafafa',
    sidebarAccentForeground: '#18181b',
    sidebarBorder: 'rgba(24, 24, 27, 0.08)',
    sidebarRing: '#d63b3f'
  },
  dark: {
    background: '#131316',
    foreground: '#f4f4f5',
    card: '#19191d',
    cardForeground: '#f4f4f5',
    popover: '#19191d',
    popoverForeground: '#f4f4f5',
    primary: '#ff6363',
    primaryForeground: '#1b1113',
    secondary: '#19191d',
    secondaryForeground: '#f4f4f5',
    muted: '#0f0f11',
    mutedForeground: '#9a9aa5',
    accent: 'rgba(255, 99, 99, 0.12)',
    accentForeground: '#ff8b8f',
    destructive: '#ff8b8f',
    border: 'rgba(255, 255, 255, 0.08)',
    input: 'rgba(255, 255, 255, 0.16)',
    ring: '#ff6363',
    sidebar: '#0e0e10',
    sidebarForeground: '#f4f4f5',
    sidebarPrimary: '#ff6363',
    sidebarPrimaryForeground: '#1b1113',
    sidebarAccent: 'rgba(255, 255, 255, 0.06)',
    sidebarAccentForeground: '#f4f4f5',
    sidebarBorder: 'rgba(255, 255, 255, 0.08)',
    sidebarRing: '#ff6363'
  }
}

/** Tailwind color families from https://shadcn-vue.com/colors. */
const FAMILIES: Record<Exclude<PaletteId, 'default'>, { name: string; scale: ColorScale }> = {
  slate: {
    name: 'Slate',
    scale: {
      50: '#f8fafc',
      100: '#f1f5f9',
      200: '#e2e8f0',
      300: '#cbd5e1',
      400: '#94a3b8',
      500: '#64748b',
      600: '#475569',
      700: '#334155',
      800: '#1e293b',
      900: '#0f172a',
      950: '#020617'
    }
  },
  red: {
    name: 'Red',
    scale: {
      50: '#fef2f2',
      100: '#fee2e2',
      200: '#fecaca',
      300: '#fca5a5',
      400: '#f87171',
      500: '#ef4444',
      600: '#dc2626',
      700: '#b91c1c',
      800: '#991b1b',
      900: '#7f1d1d',
      950: '#450a0a'
    }
  },
  orange: {
    name: 'Orange',
    scale: {
      50: '#fff7ed',
      100: '#ffedd5',
      200: '#fed7aa',
      300: '#fdba74',
      400: '#fb923c',
      500: '#f97316',
      600: '#ea580c',
      700: '#c2410c',
      800: '#9a3412',
      900: '#7c2d12',
      950: '#431407'
    }
  },
  amber: {
    name: 'Amber',
    scale: {
      50: '#fffbeb',
      100: '#fef3c7',
      200: '#fde68a',
      300: '#fcd34d',
      400: '#fbbf24',
      500: '#f59e0b',
      600: '#d97706',
      700: '#b45309',
      800: '#92400e',
      900: '#78350f',
      950: '#451a03'
    }
  },
  lime: {
    name: 'Lime',
    scale: {
      50: '#f7fee7',
      100: '#ecfccb',
      200: '#d9f99d',
      300: '#bef264',
      400: '#a3e635',
      500: '#84cc16',
      600: '#65a30d',
      700: '#4d7c0f',
      800: '#3f6212',
      900: '#365314',
      950: '#1a2e05'
    }
  },
  green: {
    name: 'Green',
    scale: {
      50: '#f0fdf4',
      100: '#dcfce7',
      200: '#bbf7d0',
      300: '#86efac',
      400: '#4ade80',
      500: '#22c55e',
      600: '#16a34a',
      700: '#15803d',
      800: '#166534',
      900: '#14532d',
      950: '#052e16'
    }
  },
  teal: {
    name: 'Teal',
    scale: {
      50: '#f0fdfa',
      100: '#ccfbf1',
      200: '#99f6e4',
      300: '#5eead4',
      400: '#2dd4bf',
      500: '#14b8a6',
      600: '#0d9488',
      700: '#0f766e',
      800: '#115e59',
      900: '#134e4a',
      950: '#042f2e'
    }
  },
  sky: {
    name: 'Sky',
    scale: {
      50: '#f0f9ff',
      100: '#e0f2fe',
      200: '#bae6fd',
      300: '#7dd3fc',
      400: '#38bdf8',
      500: '#0ea5e9',
      600: '#0284c7',
      700: '#0369a1',
      800: '#075985',
      900: '#0c4a6e',
      950: '#082f49'
    }
  },
  blue: {
    name: 'Blue',
    scale: {
      50: '#eff6ff',
      100: '#dbeafe',
      200: '#bfdbfe',
      300: '#93c5fd',
      400: '#60a5fa',
      500: '#3b82f6',
      600: '#2563eb',
      700: '#1d4ed8',
      800: '#1e40af',
      900: '#1e3a8a',
      950: '#172554'
    }
  },
  indigo: {
    name: 'Indigo',
    scale: {
      50: '#eef2ff',
      100: '#e0e7ff',
      200: '#c7d2fe',
      300: '#a5b4fc',
      400: '#818cf8',
      500: '#6366f1',
      600: '#4f46e5',
      700: '#4338ca',
      800: '#3730a3',
      900: '#312e81',
      950: '#1e1b4b'
    }
  },
  purple: {
    name: 'Purple',
    scale: {
      50: '#faf5ff',
      100: '#f3e8ff',
      200: '#e9d5ff',
      300: '#d8b4fe',
      400: '#c084fc',
      500: '#a855f7',
      600: '#9333ea',
      700: '#7e22ce',
      800: '#6b21a8',
      900: '#581c87',
      950: '#3b0764'
    }
  },
  pink: {
    name: 'Pink',
    scale: {
      50: '#fdf2f8',
      100: '#fce7f3',
      200: '#fbcfe8',
      300: '#f9a8d4',
      400: '#f472b6',
      500: '#ec4899',
      600: '#db2777',
      700: '#be185d',
      800: '#9d174d',
      900: '#831843',
      950: '#500724'
    }
  }
}

function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '')
  if (value.length !== 6) return 0
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
}

/** White or the family's 950 shade, whichever contrasts better. */
function readableOn(background: string, dark: string): string {
  const luminance = relativeLuminance(background)
  const white = 1.05 / (luminance + 0.05)
  const darkContrast = (luminance + 0.05) / (relativeLuminance(dark) + 0.05)
  return white >= darkContrast ? '#ffffff' : dark
}

function makePalette(id: Exclude<PaletteId, 'default'>): ThemePalette {
  const family = FAMILIES[id]
  const scale = family.scale
  return {
    id,
    name: family.name,
    light: {
      background: scale[50],
      foreground: scale[950],
      card: '#ffffff',
      cardForeground: scale[950],
      popover: '#ffffff',
      popoverForeground: scale[950],
      primary: scale[600],
      primaryForeground: readableOn(scale[600], scale[950]),
      secondary: scale[100],
      secondaryForeground: scale[950],
      muted: scale[100],
      mutedForeground: `color-mix(in srgb, ${scale[950]} 58%, ${scale[50]})`,
      accent: scale[100],
      accentForeground: scale[950],
      destructive: '#dc2626',
      border: scale[200],
      input: scale[200],
      ring: scale[500],
      sidebar: scale[100],
      sidebarForeground: scale[950],
      sidebarPrimary: scale[600],
      sidebarPrimaryForeground: readableOn(scale[600], scale[950]),
      sidebarAccent: scale[200],
      sidebarAccentForeground: scale[950],
      sidebarBorder: scale[200],
      sidebarRing: scale[500]
    },
    dark: {
      background: scale[950],
      foreground: scale[50],
      card: scale[900],
      cardForeground: scale[50],
      popover: scale[900],
      popoverForeground: scale[50],
      primary: scale[400],
      primaryForeground: readableOn(scale[400], scale[950]),
      secondary: scale[900],
      secondaryForeground: scale[50],
      muted: scale[900],
      mutedForeground: `color-mix(in srgb, ${scale[50]} 58%, ${scale[950]})`,
      accent: scale[900],
      accentForeground: scale[50],
      destructive: '#f87171',
      border: `color-mix(in srgb, ${scale[400]} 22%, transparent)`,
      input: `color-mix(in srgb, ${scale[400]} 30%, transparent)`,
      ring: scale[500],
      sidebar: scale[900],
      sidebarForeground: scale[50],
      sidebarPrimary: scale[400],
      sidebarPrimaryForeground: readableOn(scale[400], scale[950]),
      sidebarAccent: scale[800],
      sidebarAccentForeground: scale[50],
      sidebarBorder: `color-mix(in srgb, ${scale[400]} 22%, transparent)`,
      sidebarRing: scale[500]
    }
  }
}

export const THEME_PALETTES: readonly ThemePalette[] = [
  DEFAULT_PALETTE,
  ...(Object.keys(FAMILIES) as Array<Exclude<PaletteId, 'default'>>).map(makePalette)
]

const PALETTE_IDS = new Set(THEME_PALETTES.map((palette) => palette.id))

export function normalizePalette(raw: string | null): PaletteId {
  return raw !== null && PALETTE_IDS.has(raw as PaletteId) ? (raw as PaletteId) : 'default'
}


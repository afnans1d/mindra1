import type { ColorThemeId } from '../types/user';

export interface ThemeUiRole {
  fill: string;
  fg: string;
  textLight: string;
  textDark: string;
  softLight: string;
  softDark: string;
}

export interface ThemeNavColor {
  bg: string;
  fg: string;
  shadow: string;
}

export interface ThemeModeTokens {
  canvas: string;
  surface: string;
  surfaceSubtle: string;
  surfaceHover: string;
  borderHairline: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  glassBg: string;
  glassBgElevated: string;
  glassBgSubtle: string;
  glassSticky: string;
  glassBorder: string;
  inputBg: string;
  inputBorder: string;
  segmentTrackBg: string;
  accent: string;
  accentSoft: string;
  gradientCss: string;
  negativeGradientCss: string;
  gradientFg: string;
  textGradient: string;
  aura1: string;
  aura2: string;
  aura3: string;
  nameColor: string;
  quoteBg: string;
  quoteBorder: string;
  quoteText: string;
}

export interface ThemePaletteDefinition {
  id: ColorThemeId;
  nameAr: string;
  poeticSubtitle: string;
  swatches: string[];
  stops: [string, string, string];
  gradientCss: string;
  gradientFg: string;
  accentLight: string;
  accentDark: string;
  swatchLight: string;
  swatchDark: string;
  light: ThemeModeTokens;
  dark: ThemeModeTokens;
  uiRoles: [ThemeUiRole, ThemeUiRole, ThemeUiRole];
  navColors: {
    dashboard: ThemeNavColor;
    stats: ThemeNavColor;
    journal: ThemeNavColor;
    habits: ThemeNavColor;
    settings: ThemeNavColor;
  };
}

export const DEFAULT_COLOR_THEME: ColorThemeId = 'sky_mist';

const LIGHT_FOUNDATION = {
  canvas: '#F2F2F7',
  surface: '#FFFFFF',
  surfaceSubtle: '#F5F5F7',
  surfaceHover: '#EBEBEF',
  borderHairline: 'rgba(0, 0, 0, 0.065)',
  borderStrong: 'rgba(0, 0, 0, 0.14)',
  textPrimary: '#000000',
  textSecondary: '#3C3C43',
  textMuted: '#8E8E93',
  glassBg: '#FFFFFF',
  glassBgElevated: 'rgba(255, 255, 255, 0.78)',
  glassBgSubtle: '#F5F5F7',
  glassSticky: 'rgba(255, 255, 255, 0.98)',
  glassBorder: 'rgba(0, 0, 0, 0.07)',
  inputBg: '#FFFFFF',
  inputBorder: 'rgba(0, 0, 0, 0.10)',
  segmentTrackBg: 'rgba(118, 118, 128, 0.12)',
  aura1: 'transparent',
  aura2: 'transparent',
  aura3: 'transparent',
};

const DARK_FOUNDATION = {
  canvas: '#000000',
  surface: '#141416',
  surfaceSubtle: '#1C1C1E',
  surfaceHover: '#2C2C2E',
  borderHairline: 'rgba(255, 255, 255, 0.09)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  textPrimary: '#FFFFFF',
  textSecondary: '#C7C7CC',
  textMuted: '#8E8E93',
  glassBg: '#141416',
  glassBgElevated: 'rgba(28, 28, 30, 0.78)',
  glassBgSubtle: '#1C1C1E',
  glassSticky: 'rgba(20, 20, 22, 0.98)',
  glassBorder: 'rgba(255, 255, 255, 0.09)',
  inputBg: '#1C1C1E',
  inputBorder: 'rgba(255, 255, 255, 0.12)',
  segmentTrackBg: 'rgba(118, 118, 128, 0.24)',
  aura1: 'transparent',
  aura2: 'transparent',
  aura3: 'transparent',
};

const MONOCHROME_PALETTE: ThemePaletteDefinition = {
  id: 'sky_mist',
  nameAr: 'أسود وأبيض',
  poeticSubtitle: '',
  swatches: ['#000000', '#3C3C43', '#E5E5EA'],
  stops: ['#000000', '#1C1C1E', '#3A3A3C'],
  gradientCss: '#000000',
  gradientFg: '#FFFFFF',
  accentLight: '#000000',
  accentDark: '#FFFFFF',
  swatchLight: '#000000',
  swatchDark: '#FFFFFF',
  light: {
    ...LIGHT_FOUNDATION,
    accent: '#000000',
    accentSoft: 'rgba(0, 0, 0, 0.08)',
    gradientCss: '#000000',
    negativeGradientCss: '#000000',
    gradientFg: '#FFFFFF',
    textGradient: '#000000',
    nameColor: '#000000',
    quoteBg: '#000000',
    quoteBorder: 'rgba(0, 0, 0, 0.10)',
    quoteText: '#FFFFFF',
  },
  dark: {
    ...DARK_FOUNDATION,
    accent: '#FFFFFF',
    accentSoft: 'rgba(255, 255, 255, 0.14)',
    gradientCss: '#FFFFFF',
    negativeGradientCss: '#FFFFFF',
    gradientFg: '#000000',
    textGradient: '#FFFFFF',
    nameColor: '#FFFFFF',
    quoteBg: '#FFFFFF',
    quoteBorder: 'rgba(255, 255, 255, 0.14)',
    quoteText: '#000000',
  },
  uiRoles: [
    {
      fill: '#111114',
      fg: '#FFFFFF',
      textLight: '#111114',
      textDark: '#FFFFFF',
      softLight: 'rgba(17, 17, 20, 0.08)',
      softDark: 'rgba(255, 255, 255, 0.14)',
    },
    {
      fill: '#27272A',
      fg: '#FFFFFF',
      textLight: '#18181B',
      textDark: '#FAFAFC',
      softLight: 'rgba(17, 17, 20, 0.08)',
      softDark: 'rgba(255, 255, 255, 0.14)',
    },
    {
      fill: '#18181B',
      fg: '#FFFFFF',
      textLight: '#111114',
      textDark: '#FFFFFF',
      softLight: 'rgba(17, 17, 20, 0.08)',
      softDark: 'rgba(255, 255, 255, 0.14)',
    },
  ],
  navColors: {
    dashboard: { bg: 'transparent', fg: '#111114', shadow: 'none' },
    stats: { bg: 'transparent', fg: '#111114', shadow: 'none' },
    journal: { bg: 'transparent', fg: '#111114', shadow: 'none' },
    habits: { bg: 'transparent', fg: '#111114', shadow: 'none' },
    settings: { bg: 'transparent', fg: '#111114', shadow: 'none' },
  },
};

export const THEME_PALETTES: ThemePaletteDefinition[] = [MONOCHROME_PALETTE];

export const VALID_COLOR_THEME_IDS: ColorThemeId[] = [
  'sky_mist',
  'dawn_rose',
  'velvet_nectar',
  'sunset_amber',
  'meadow_dew',
  'sunlit_citrus',
];

export function isValidColorThemeId(value: unknown): value is ColorThemeId {
  return typeof value === 'string' && (VALID_COLOR_THEME_IDS as string[]).includes(value);
}

export function getThemePalette(_id?: ColorThemeId | null): ThemePaletteDefinition {
  return MONOCHROME_PALETTE;
}

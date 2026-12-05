import type { HabitColor } from '../types/habit';

export interface PastelColorToken {
  key: HabitColor;
  labelAr: string;
  bgVar: string;
  fgVar: string;
  borderVar: string;
  bgHex: string;
  swatchHex: string;
  gradientStops: [string, string, string];
  contrastTextHex: string;
  accessibleTextLightHex: string;
  accessibleTextDarkHex: string;
  quoteBgLight: string;
  quoteTextLight: string;
  quoteBgDark: string;
  quoteTextDark: string;
}

/**
 * Refined, eye-friendly Apple iOS pastel + vivid palette for habits, quotes,
 * per-habit rings, and progress bars (all 8 HabitColor keys preserved).
 */
export const PASTEL_PALETTE: Record<HabitColor, PastelColorToken> = {
  lavender: {
    key: 'lavender',
    labelAr: 'لافندر',
    bgVar: 'var(--pastel-lavender-bg)',
    fgVar: 'var(--pastel-lavender-fg)',
    borderVar: 'var(--pastel-lavender-border)',
    bgHex: '#EDE4FF',
    swatchHex: '#A78BFA',
    gradientStops: ['#DDD6FE', '#A78BFA', '#8B5CF6'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#6346B8',
    accessibleTextDarkHex: '#DDD6FE',
    quoteBgLight: '#EDE4FF',
    quoteTextLight: '#4F3596',
    quoteBgDark: '#EDE4FF',
    quoteTextDark: '#4F3596',
  },
  mistyBlue: {
    key: 'mistyBlue',
    labelAr: 'أزرق سماوي',
    bgVar: 'var(--pastel-mistyBlue-bg)',
    fgVar: 'var(--pastel-mistyBlue-fg)',
    borderVar: 'var(--pastel-mistyBlue-border)',
    bgHex: '#D8F1FF',
    swatchHex: '#38BDF8',
    gradientStops: ['#BAE6FD', '#76DDFF', '#0EA5E9'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#0B709E',
    accessibleTextDarkHex: '#BAE6FD',
    quoteBgLight: '#D8F1FF',
    quoteTextLight: '#0B5D85',
    quoteBgDark: '#D8F1FF',
    quoteTextDark: '#0B5D85',
  },
  sage: {
    key: 'sage',
    labelAr: 'أخضر نعناعي',
    bgVar: 'var(--pastel-sage-bg)',
    fgVar: 'var(--pastel-sage-fg)',
    borderVar: 'var(--pastel-sage-border)',
    bgHex: '#D8F5E7',
    swatchHex: '#34C086',
    gradientStops: ['#A7F3D0', '#34D399', '#10B981'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#18754E',
    accessibleTextDarkHex: '#A7F3D0',
    quoteBgLight: '#D8F5E7',
    quoteTextLight: '#166444',
    quoteBgDark: '#D8F5E7',
    quoteTextDark: '#166444',
  },
  amber: {
    key: 'amber',
    labelAr: 'مشمشي دافئ',
    bgVar: 'var(--pastel-amber-bg)',
    fgVar: 'var(--pastel-amber-fg)',
    borderVar: 'var(--pastel-amber-border)',
    bgHex: '#FFEBD2',
    swatchHex: '#F5A64B',
    gradientStops: ['#FDE68A', '#FBBF6A', '#F59E0B'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#A86212',
    accessibleTextDarkHex: '#FDE0B6',
    quoteBgLight: '#FFEBD2',
    quoteTextLight: '#8C4F0B',
    quoteBgDark: '#FFEBD2',
    quoteTextDark: '#8C4F0B',
  },
  honey: {
    key: 'honey',
    labelAr: 'أصفر هادئ',
    bgVar: 'var(--pastel-honey-bg)',
    fgVar: 'var(--pastel-honey-fg)',
    borderVar: 'var(--pastel-honey-border)',
    bgHex: '#FFF6CE',
    swatchHex: '#F0C438',
    gradientStops: ['#FEF3C7', '#FDE047', '#EAB308'],
    contrastTextHex: '#4A3A00',
    accessibleTextLightHex: '#8C6C00',
    accessibleTextDarkHex: '#FDE68A',
    quoteBgLight: '#FFF6CE',
    quoteTextLight: '#6E5400',
    quoteBgDark: '#FFF6CE',
    quoteTextDark: '#6E5400',
  },
  peach: {
    key: 'peach',
    labelAr: 'خوخي',
    bgVar: 'var(--pastel-peach-bg)',
    fgVar: 'var(--pastel-peach-fg)',
    borderVar: 'var(--pastel-peach-border)',
    bgHex: '#FFE5DA',
    swatchHex: '#F29A76',
    gradientStops: ['#FFE2D6', '#FFB4A0', '#EC7F58'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#B05232',
    accessibleTextDarkHex: '#FFD0BE',
    quoteBgLight: '#FFE5DA',
    quoteTextLight: '#8E3E22',
    quoteBgDark: '#FFE5DA',
    quoteTextDark: '#8E3E22',
  },
  coral: {
    key: 'coral',
    labelAr: 'مرجاني',
    bgVar: 'var(--pastel-coral-bg)',
    fgVar: 'var(--pastel-coral-fg)',
    borderVar: 'var(--pastel-coral-border)',
    bgHex: '#FFE2E6',
    swatchHex: '#F26D7D',
    gradientStops: ['#FFDAE1', '#FDA4AF', '#FB7185'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#B83949',
    accessibleTextDarkHex: '#FECDD3',
    quoteBgLight: '#FFE2E6',
    quoteTextLight: '#962837',
    quoteBgDark: '#FFE2E6',
    quoteTextDark: '#962837',
  },
  rose: {
    key: 'rose',
    labelAr: 'وردي ناعم',
    bgVar: 'var(--pastel-rose-bg)',
    fgVar: 'var(--pastel-rose-fg)',
    borderVar: 'var(--pastel-rose-border)',
    bgHex: '#FCE4F0',
    swatchHex: '#EC6D9E',
    gradientStops: ['#FCE7F3', '#F9A8D4', '#EC6D9E'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#AE3668',
    accessibleTextDarkHex: '#FBCFE8',
    quoteBgLight: '#FCE4F0',
    quoteTextLight: '#8F2954',
    quoteBgDark: '#FCE4F0',
    quoteTextDark: '#8F2954',
  },
};

export const PASTEL_COLOR_LIST: PastelColorToken[] = Object.values(PASTEL_PALETTE);

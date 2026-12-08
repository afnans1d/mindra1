import type { HabitColor } from '../types/habit';

export interface PastelColorToken {
  key: HabitColor;
  labelAr: string;
  bgVar: string;
  fgVar: string;
  borderVar: string;
  bgHex: string;
  swatchHex: string;
  /** High-contrast crisp stroke color when drawn thinly on white backgrounds */
  strokeHex: string;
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
 * Fresh, vibrant Spring Color Palette across MINDRA
 * Exact hex swatches: #FFB4A0, #EEFF7C, #D1BFF3, #FFFCCB, #BCDF45,
 * #76DDFF, #FFF653, #FA757A, #B4E3E9, #B4B600, #FFDAE1, #F86C0D.
 */
export const PASTEL_PALETTE: Record<HabitColor, PastelColorToken> = {
  lavender: {
    key: 'lavender',
    labelAr: 'لافندر ربيعي',
    bgVar: 'var(--pastel-lavender-bg)',
    fgVar: 'var(--pastel-lavender-fg)',
    borderVar: 'var(--pastel-lavender-border)',
    bgHex: '#EFE8FC',
    swatchHex: '#D1BFF3',
    strokeHex: '#B69BE9',
    gradientStops: ['#ECE3FB', '#D1BFF3', '#B69BE9'],
    contrastTextHex: '#3A2468',
    accessibleTextLightHex: '#593D94',
    accessibleTextDarkHex: '#D1BFF3',
    quoteBgLight: '#ECE3FB',
    quoteTextLight: '#3D286B',
    quoteBgDark: '#D1BFF3',
    quoteTextDark: '#3D286B',
  },
  mistyBlue: {
    key: 'mistyBlue',
    labelAr: 'سماوي مشرق',
    bgVar: 'var(--pastel-mistyBlue-bg)',
    fgVar: 'var(--pastel-mistyBlue-fg)',
    borderVar: 'var(--pastel-mistyBlue-border)',
    bgHex: '#DFF6FF',
    swatchHex: '#76DDFF',
    strokeHex: '#42CEF9',
    gradientStops: ['#B4E3E9', '#76DDFF', '#42CEF9'],
    contrastTextHex: '#063B52',
    accessibleTextLightHex: '#0A6F91',
    accessibleTextDarkHex: '#76DDFF',
    quoteBgLight: '#B4E3E9',
    quoteTextLight: '#064B63',
    quoteBgDark: '#B4E3E9',
    quoteTextDark: '#064B63',
  },
  sage: {
    key: 'sage',
    labelAr: 'أخضر ربيعي',
    bgVar: 'var(--pastel-sage-bg)',
    fgVar: 'var(--pastel-sage-fg)',
    borderVar: 'var(--pastel-sage-border)',
    bgHex: '#EEFF7C',
    swatchHex: '#BCDF45',
    strokeHex: '#A7CC29',
    gradientStops: ['#EEFF7C', '#BCDF45', '#B4B600'],
    contrastTextHex: '#2B3B04',
    accessibleTextLightHex: '#526800',
    accessibleTextDarkHex: '#EEFF7C',
    quoteBgLight: '#EEFF7C',
    quoteTextLight: '#3C4D00',
    quoteBgDark: '#EEFF7C',
    quoteTextDark: '#3C4D00',
  },
  amber: {
    key: 'amber',
    labelAr: 'برتقالي مشرق',
    bgVar: 'var(--pastel-amber-bg)',
    fgVar: 'var(--pastel-amber-fg)',
    borderVar: 'var(--pastel-amber-border)',
    bgHex: '#FFE0CC',
    swatchHex: '#F86C0D',
    strokeHex: '#F86C0D',
    gradientStops: ['#FFB4A0', '#F86C0D', '#E05A00'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#C25000',
    accessibleTextDarkHex: '#FFB4A0',
    quoteBgLight: '#FFE0CC',
    quoteTextLight: '#7A3100',
    quoteBgDark: '#FFB4A0',
    quoteTextDark: '#5E2311',
  },
  honey: {
    key: 'honey',
    labelAr: 'أصفر شمسي',
    bgVar: 'var(--pastel-honey-bg)',
    fgVar: 'var(--pastel-honey-fg)',
    borderVar: 'var(--pastel-honey-border)',
    bgHex: '#FFFCCB',
    swatchHex: '#FFF653',
    strokeHex: '#E8DA00',
    gradientStops: ['#FFFCCB', '#FFF653', '#E8DA00'],
    contrastTextHex: '#4A4300',
    accessibleTextLightHex: '#7A7100',
    accessibleTextDarkHex: '#FFFCCB',
    quoteBgLight: '#FFFCCB',
    quoteTextLight: '#665D00',
    quoteBgDark: '#FFFCCB',
    quoteTextDark: '#665D00',
  },
  peach: {
    key: 'peach',
    labelAr: 'خوخي دافئ',
    bgVar: 'var(--pastel-peach-bg)',
    fgVar: 'var(--pastel-peach-fg)',
    borderVar: 'var(--pastel-peach-border)',
    bgHex: '#FFE7DF',
    swatchHex: '#FFB4A0',
    strokeHex: '#F7987E',
    gradientStops: ['#FFDAE1', '#FFB4A0', '#F7987E'],
    contrastTextHex: '#5B2214',
    accessibleTextLightHex: '#B24B30',
    accessibleTextDarkHex: '#FFB4A0',
    quoteBgLight: '#FFE7DF',
    quoteTextLight: '#5B2214',
    quoteBgDark: '#FFB4A0',
    quoteTextDark: '#5B2214',
  },
  coral: {
    key: 'coral',
    labelAr: 'مرجاني مشرق',
    bgVar: 'var(--pastel-coral-bg)',
    fgVar: 'var(--pastel-coral-fg)',
    borderVar: 'var(--pastel-coral-border)',
    bgHex: '#FFDAE1',
    swatchHex: '#FA757A',
    strokeHex: '#FA757A',
    gradientStops: ['#FFDAE1', '#FA757A', '#EE555B'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#C73940',
    accessibleTextDarkHex: '#FFDAE1',
    quoteBgLight: '#FFDAE1',
    quoteTextLight: '#9C2730',
    quoteBgDark: '#FFDAE1',
    quoteTextDark: '#9C2730',
  },
  rose: {
    key: 'rose',
    labelAr: 'زيتوني ربيعي',
    bgVar: 'var(--pastel-rose-bg)',
    fgVar: 'var(--pastel-rose-fg)',
    borderVar: 'var(--pastel-rose-border)',
    bgHex: '#F3F5B8',
    swatchHex: '#B4B600',
    strokeHex: '#B4B600',
    gradientStops: ['#EEFF7C', '#B4B600', '#969800'],
    contrastTextHex: '#FFFFFF',
    accessibleTextLightHex: '#6F7000',
    accessibleTextDarkHex: '#EEFF7C',
    quoteBgLight: '#F3F5B8',
    quoteTextLight: '#5E5F00',
    quoteBgDark: '#F3F5B8',
    quoteTextDark: '#5E5F00',
  },
};

export const PASTEL_COLOR_LIST: PastelColorToken[] = Object.values(PASTEL_PALETTE);

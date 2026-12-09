import type { CalendarDisplayMode } from './hijriCalendar';

export type CalendarNoteStyle = 'plain' | 'highlight' | 'ruled' | 'circle';

export interface CalendarStroke {
  id: string;
  tool: 'highlighter' | 'pen';
  color: string;
  width: number; // SVG strokeWidth in a 100x100 viewBox
  opacity: number;
  points: Array<[number, number]>; // normalized 0..1 coordinates
}

export interface CalendarStickerItem {
  id: string;
  emoji: string;
  key?: string; // backward compatibility with older saved stickers
  size: number; // sticker scale in px (12..44, default 20) inside zoomed canvas
  x?: number; // normalized 0..1 center X
  y?: number; // normalized 0..1 center Y
}

export interface CalendarDayPlan {
  text: string;
  fontSize?: number; // controlled by user (6..22, default 8)
  noteStyle?: CalendarNoteStyle; // kept optional for backward compat
  noteColor?: string;
  boxTint?: string; // single unified Spring swatch hex
  badgeColor?: string; // legacy optional field
  stickers: CalendarStickerItem[];
  strokes: CalendarStroke[];
  updatedAt: number;
}

export interface CalendarTodoItem {
  id: string;
  text: string;
  done: boolean;
  highlightColor?: string;
}

export interface CalendarMonthMeta {
  todos: CalendarTodoItem[];
  memo: string;
}

export interface CalendarPlannerStore {
  mode: CalendarDisplayMode;
  days: Record<string, CalendarDayPlan>;
  months: Record<string, CalendarMonthMeta>;
}

export interface SpringSwatch {
  hex: string;
  labelAr: string;
  labelEn: string;
  /** Soft background tint for light mode calendar box */
  boxBgLight: string;
  /** Soft background tint for dark mode calendar box */
  boxBgDark: string;
  /** Tonal badge pill behind the day number in light mode */
  badgeBgLight: string;
  /** Rich harmonious darker shade for the day number & secondary accents in light mode */
  dayInkLight: string;
  /** Crisp harmonious luminous shade for the day number in dark mode */
  dayInkDark: string;
  /** Subtle harmonious body text tint in light mode */
  textInkLight: string;
}

/**
 * Spring color palette with automatic harmonious day-number & box tint pairings.
 */
export const SPRING_SWATCHES: SpringSwatch[] = [
  {
    hex: '#FFF653',
    labelAr: 'أصفر ليموني',
    labelEn: 'Sunny Lemon',
    boxBgLight: '#FFFCE0',
    boxBgDark: 'rgba(255, 246, 83, 0.16)',
    badgeBgLight: '#FFF29C',
    dayInkLight: '#826400',
    dayInkDark: '#FFF67A',
    textInkLight: '#4A3A00',
  },
  {
    hex: '#76DDFF',
    labelAr: 'أزرق سماوي',
    labelEn: 'Sky Blue',
    boxBgLight: '#E8F8FF',
    boxBgDark: 'rgba(118, 221, 255, 0.16)',
    badgeBgLight: '#C5EEFF',
    dayInkLight: '#045E82',
    dayInkDark: '#8CE3FF',
    textInkLight: '#083C52',
  },
  {
    hex: '#BCDF45',
    labelAr: 'أخضر ربيعي',
    labelEn: 'Spring Lime',
    boxBgLight: '#F3FAE0',
    boxBgDark: 'rgba(188, 223, 69, 0.16)',
    badgeBgLight: '#DDF0A3',
    dayInkLight: '#435C05',
    dayInkDark: '#D2F069',
    textInkLight: '#2A3A04',
  },
  {
    hex: '#D1BFF3',
    labelAr: 'لافندر ناعم',
    labelEn: 'Soft Lavender',
    boxBgLight: '#F4F0FC',
    boxBgDark: 'rgba(209, 191, 243, 0.17)',
    badgeBgLight: '#E2D6FA',
    dayInkLight: '#4E318C',
    dayInkDark: '#DFD2FA',
    textInkLight: '#311E59',
  },
  {
    hex: '#FFB4A0',
    labelAr: 'خوخي دافئ',
    labelEn: 'Warm Peach',
    boxBgLight: '#FFF0EC',
    boxBgDark: 'rgba(255, 180, 160, 0.16)',
    badgeBgLight: '#FFD6CB',
    dayInkLight: '#91341D',
    dayInkDark: '#FFC5B5',
    textInkLight: '#592012',
  },
  {
    hex: '#FFDAE1',
    labelAr: 'وردي ناعم',
    labelEn: 'Blush Petal',
    boxBgLight: '#FFF2F5',
    boxBgDark: 'rgba(255, 218, 225, 0.16)',
    badgeBgLight: '#FFDCE3',
    dayInkLight: '#962843',
    dayInkDark: '#FFD0DA',
    textInkLight: '#5E182A',
  },
  {
    hex: '#B4E3E9',
    labelAr: 'نعناعي بارد',
    labelEn: 'Ice Mint',
    boxBgLight: '#EBF8FA',
    boxBgDark: 'rgba(180, 227, 233, 0.16)',
    badgeBgLight: '#CBEBF0',
    dayInkLight: '#17606B',
    dayInkDark: '#BDE9EF',
    textInkLight: '#0F3E45',
  },
  {
    hex: '#EEFF7C',
    labelAr: 'كريمي ليموني',
    labelEn: 'Lime Cream',
    boxBgLight: '#F9FFE3',
    boxBgDark: 'rgba(238, 255, 124, 0.15)',
    badgeBgLight: '#EBFB9E',
    dayInkLight: '#5A6900',
    dayInkDark: '#EEFF8C',
    textInkLight: '#394200',
  },
  {
    hex: '#FA757A',
    labelAr: 'مرجاني',
    labelEn: 'Coral Pink',
    boxBgLight: '#FFECEE',
    boxBgDark: 'rgba(250, 117, 122, 0.17)',
    badgeBgLight: '#FFD0D3',
    dayInkLight: '#9C1F26',
    dayInkDark: '#FF9A9E',
    textInkLight: '#611317',
  },
  {
    hex: '#FFFCCB',
    labelAr: 'كريمي هادئ',
    labelEn: 'Butter Cream',
    boxBgLight: '#FFFEF0',
    boxBgDark: 'rgba(255, 252, 203, 0.14)',
    badgeBgLight: '#FAF2B4',
    dayInkLight: '#7D6A14',
    dayInkDark: '#FFF8B8',
    textInkLight: '#4A3E0A',
  },
  {
    hex: '#F86C0D',
    labelAr: 'برتقالي مشرق',
    labelEn: 'Tangerine',
    boxBgLight: '#FFF2E8',
    boxBgDark: 'rgba(248, 108, 13, 0.17)',
    badgeBgLight: '#FFD9BD',
    dayInkLight: '#9C3E00',
    dayInkDark: '#FFA05C',
    textInkLight: '#5E2500',
  },
];

export const SPRING_SWATCH_MAP: Record<string, SpringSwatch> = Object.fromEntries(
  SPRING_SWATCHES.map((s) => [s.hex.toUpperCase(), s])
);

export function getSwatchHarmony(hex?: string): SpringSwatch | null {
  if (!hex) return null;
  return SPRING_SWATCH_MAP[hex.toUpperCase()] ?? null;
}

const LEGACY_STICKER_EMOJI: Record<string, string> = {
  coffee: '☕',
  sparkle: '✨',
  star: '⭐',
  heart: '🩷',
  flower: '🌸',
  sun: '☀️',
  moon: '🌙',
  leaf: '🌿',
  book: '📖',
  music: '🎵',
  cake: '🎂',
  plane: '✈️',
  camera: '📷',
  gift: '🎁',
  pin: '📌',
  ribbon: '🎀',
  party: '🎉',
  target: '🎯',
  tea: '🍵',
  cloud: '☁️',
  paw: '🐾',
  bulb: '💡',
  film: '🎬',
  bag: '🛍️',
};

export function resolveStickerEmoji(item: CalendarStickerItem): string {
  if (item.emoji) return item.emoji;
  if (item.key && LEGACY_STICKER_EMOJI[item.key]) return LEGACY_STICKER_EMOJI[item.key];
  return '✨';
}

export const DEFAULT_FONT_SIZE = 8;
export const MIN_FONT_SIZE = 6;
export const MAX_FONT_SIZE = 22;

export const DEFAULT_STICKER_SIZE = 22;
export const MIN_STICKER_SIZE = 12;
export const MAX_STICKER_SIZE = 52;
export const MAX_STICKERS_PER_DAY = 12;

/** Single delicate fixed stroke sizes tuned specifically for compact calendar boxes */
export const FIXED_HIGHLIGHTER_WIDTH = 4.2;
export const FIXED_PEN_WIDTH = 1.15;

export const DEFAULT_BADGE_COLOR = '#76DDFF';

/** Neat non-overlapping fallback positions for newly stamped stickers inside a box */
const DEFAULT_STICKER_SLOTS: Array<[number, number]> = [
  [0.82, 0.78],
  [0.62, 0.78],
  [0.2, 0.78],
  [0.42, 0.78],
  [0.82, 0.45],
  [0.18, 0.45],
  [0.5, 0.25],
  [0.75, 0.28],
  [0.25, 0.28],
  [0.5, 0.62],
  [0.72, 0.6],
  [0.28, 0.6],
];

export function getNextStickerSlot(existingCount: number): [number, number] {
  return DEFAULT_STICKER_SLOTS[existingCount % DEFAULT_STICKER_SLOTS.length];
}

export function createEmptyDayPlan(): CalendarDayPlan {
  return {
    text: '',
    fontSize: DEFAULT_FONT_SIZE,
    stickers: [],
    strokes: [],
    updatedAt: Date.now(),
  };
}

export function hasDayPlanContent(plan?: CalendarDayPlan | null): boolean {
  if (!plan) return false;
  return Boolean(
    plan.text.trim().length > 0 ||
      plan.boxTint ||
      plan.badgeColor ||
      plan.stickers.length > 0 ||
      plan.strokes.length > 0
  );
}

export function createEmptyMonthMeta(): CalendarMonthMeta {
  return {
    todos: [],
    memo: '',
  };
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getStorageKey(uid?: string | null): string {
  return `mindra:calendar_planner:${uid || 'guest'}:v1`;
}

function normalizeSticker(raw: Partial<CalendarStickerItem>, idx: number): CalendarStickerItem {
  const slot = getNextStickerSlot(idx);
  const emoji =
    raw.emoji || (raw.key ? LEGACY_STICKER_EMOJI[raw.key] : undefined) || '✨';
  return {
    id: raw.id || createId('st'),
    emoji,
    key: raw.key,
    size:
      typeof raw.size === 'number' && Number.isFinite(raw.size)
        ? Math.min(MAX_STICKER_SIZE, Math.max(MIN_STICKER_SIZE, raw.size))
        : DEFAULT_STICKER_SIZE,
    x: typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : slot[0],
    y: typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : slot[1],
  };
}

export function loadCalendarPlannerStore(uid?: string | null): CalendarPlannerStore {
  const fallback: CalendarPlannerStore = {
    mode: 'both',
    days: {},
    months: {},
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CalendarPlannerStore>;
    const mode: CalendarDisplayMode =
      parsed.mode === 'gregorian' || parsed.mode === 'hijri' || parsed.mode === 'both'
        ? parsed.mode
        : 'both';
    const normalizedDays: Record<string, CalendarDayPlan> = {};
    if (parsed.days && typeof parsed.days === 'object') {
      for (const [dk, plan] of Object.entries(parsed.days)) {
        if (!plan || typeof plan !== 'object') continue;
        const p = plan as Partial<CalendarDayPlan>;
        normalizedDays[dk] = {
          text: typeof p.text === 'string' ? p.text : '',
          fontSize:
            typeof p.fontSize === 'number' && Number.isFinite(p.fontSize)
              ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, p.fontSize))
              : DEFAULT_FONT_SIZE,
          boxTint: p.boxTint || p.badgeColor || undefined,
          stickers: Array.isArray(p.stickers)
            ? p.stickers.map((s, i) => normalizeSticker(s, i))
            : [],
          strokes: Array.isArray(p.strokes) ? p.strokes : [],
          updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
        };
      }
    }
    return {
      mode,
      days: normalizedDays,
      months: parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
    };
  } catch {
    return fallback;
  }
}

export function saveCalendarPlannerStore(
  uid: string | null | undefined,
  store: CalendarPlannerStore
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(store));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function clearCalendarPlannerStore(uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getStorageKey(uid));
  } catch {
    // Ignore storage errors.
  }
}

export function clearAllCalendarPlannerStores(): void {
  if (typeof window === 'undefined') return;
  try {
    const prefix = 'mindra:calendar_planner:';
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Downsamples dense pointer samples in normalized 0..1 coordinates to keep strokes smooth and compact.
 */
export function appendNormalizedPoint(
  points: Array<[number, number]>,
  nx: number,
  ny: number,
  minDistance = 0.014
): Array<[number, number]> {
  const clampedX = Math.round(Math.min(1, Math.max(0, nx)) * 1000) / 1000;
  const clampedY = Math.round(Math.min(1, Math.max(0, ny)) * 1000) / 1000;
  if (points.length === 0) return [[clampedX, clampedY]];
  const last = points[points.length - 1];
  const dx = clampedX - last[0];
  const dy = clampedY - last[1];
  if (dx * dx + dy * dy < minDistance * minDistance) return points;
  return [...points, [clampedX, clampedY]];
}

/**
 * Converts normalized 0..1 stroke points into a smooth quadratic SVG path on a 100x100 viewBox.
 */
export function strokeToSvgPath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    const px = (x * 100).toFixed(2);
    const py = (y * 100).toFixed(2);
    return `M ${px} ${py} L ${px} ${py}`;
  }
  const startX = (points[0][0] * 100).toFixed(2);
  const startY = (points[0][1] * 100).toFixed(2);
  let d = `M ${startX} ${startY}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const cx = points[i][0] * 100;
    const cy = points[i][1] * 100;
    const mx = ((points[i][0] + points[i + 1][0]) * 50).toFixed(2);
    const my = ((points[i][1] + points[i + 1][1]) * 50).toFixed(2);
    d += ` Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${mx} ${my}`;
  }
  const last = points[points.length - 1];
  d += ` L ${(last[0] * 100).toFixed(2)} ${(last[1] * 100).toFixed(2)}`;
  return d;
}

/**
 * Converts a 6-digit hex color to an rgba string for crisp translucent highlights.
 */
export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

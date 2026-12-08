import type { LocaleCode, WeekStartDay } from '../types/user';
import {
  addDays,
  formatArabicMonthYear,
  getDayOfWeek,
  getMonthDateKeys,
  parseDateKey,
  toLocalDateKey,
} from './dateUtils';

export type CalendarDisplayMode = 'gregorian' | 'hijri' | 'both';

export interface HijriDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..30
  monthNameAr: string;
  monthNameEn: string;
}

export interface CalendarGridCell {
  dateKey: string | null;
  gregorianDay: number | null;
  hijri: HijriDateParts | null;
  isToday: boolean;
}

export interface CalendarMonthGrid {
  storageKey: string;
  primaryTitle: string;
  secondaryTitle: string | null;
  cells: CalendarGridCell[];
  dayKeys: string[];
  hijriYear: number;
  hijriMonth: number;
  gregorianMonthKey: string;
}

export const HIJRI_MONTHS_AR = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

export const HIJRI_MONTHS_EN = [
  'Muharram',
  'Safar',
  'Rabi I',
  'Rabi II',
  'Jumada I',
  'Jumada II',
  'Rajab',
  'Shaban',
  'Ramadan',
  'Shawwal',
  'Dhu al-Qadah',
  'Dhu al-Hijjah',
];

const GREGORIAN_MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

const GREGORIAN_MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[^\d]/g, '');
}

let cachedFormatter: Intl.DateTimeFormat | null | undefined;

function getHijriFormatter(): Intl.DateTimeFormat | null {
  if (cachedFormatter !== undefined) return cachedFormatter;
  const locales = [
    'en-u-ca-islamic-umalqura-nu-latn',
    'ar-SA-u-ca-islamic-umalqura-nu-latn',
    'en-u-ca-islamic-civil-nu-latn',
    'en-u-ca-islamic-nu-latn',
  ];
  for (const loc of locales) {
    try {
      const fmt = new Intl.DateTimeFormat(loc, {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      });
      const resolved = fmt.resolvedOptions().calendar ?? '';
      if (resolved.startsWith('islamic')) {
        cachedFormatter = fmt;
        return fmt;
      }
    } catch {
      // Try next fallback calendar identifier.
    }
  }
  cachedFormatter = null;
  return null;
}

/**
 * Fallback arithmetic Kuwaiti/tabular Islamic conversion if Intl Islamic calendar is unavailable.
 */
function fallbackGregorianToHijri(date: Date): { year: number; month: number; day: number } {
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  let jd =
    Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4) +
    Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12) -
    Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) +
    d -
    32075;
  jd = jd - 1948440 + 10632;
  const n = Math.floor((jd - 1) / 10631);
  jd = jd - 10631 * n + 354;
  const j =
    Math.floor((10985 - jd) / 5316) * Math.floor((50 * jd) / 17719) +
    Math.floor(jd / 5670) * Math.floor((43 * jd) / 15238);
  jd =
    jd -
    Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) -
    Math.floor(j / 16) * Math.floor((15238 * j) / 43) +
    29;
  const month = Math.floor((24 * jd) / 709);
  const day = jd - Math.floor((709 * month) / 24);
  const year = 30 * n + j - 30;
  return {
    year,
    month: Math.min(12, Math.max(1, month)),
    day: Math.min(30, Math.max(1, day)),
  };
}

const hijriCache = new Map<string, HijriDateParts>();

export function getHijriParts(dateKey: string): HijriDateParts {
  const existing = hijriCache.get(dateKey);
  if (existing) return existing;

  const date = parseDateKey(dateKey);
  const fmt = getHijriFormatter();
  let year = 1446;
  let month = 1;
  let day = 1;

  if (fmt) {
    const parts = fmt.formatToParts(date);
    const yStr = normalizeDigits(parts.find((p) => p.type === 'year')?.value ?? '');
    const mStr = normalizeDigits(parts.find((p) => p.type === 'month')?.value ?? '');
    const dStr = normalizeDigits(parts.find((p) => p.type === 'day')?.value ?? '');
    const parsedY = Number(yStr);
    const parsedM = Number(mStr);
    const parsedD = Number(dStr);
    if (parsedY > 0 && parsedM >= 1 && parsedM <= 12 && parsedD >= 1 && parsedD <= 30) {
      year = parsedY;
      month = parsedM;
      day = parsedD;
    } else {
      const fb = fallbackGregorianToHijri(date);
      year = fb.year;
      month = fb.month;
      day = fb.day;
    }
  } else {
    const fb = fallbackGregorianToHijri(date);
    year = fb.year;
    month = fb.month;
    day = fb.day;
  }

  const result: HijriDateParts = {
    year,
    month,
    day,
    monthNameAr: HIJRI_MONTHS_AR[month - 1] ?? '',
    monthNameEn: HIJRI_MONTHS_EN[month - 1] ?? '',
  };
  hijriCache.set(dateKey, result);
  return result;
}

export function formatHijriFullDate(dateKey: string, locale: LocaleCode = 'ar'): string {
  const h = getHijriParts(dateKey);
  if (locale === 'en') {
    return `${h.day} ${h.monthNameEn} ${h.year} AH`;
  }
  return `${h.day} ${h.monthNameAr} ${h.year} هـ`;
}

export function formatHijriMonthYear(
  hijriYear: number,
  hijriMonth: number,
  locale: LocaleCode = 'ar'
): string {
  if (locale === 'en') {
    return `${HIJRI_MONTHS_EN[hijriMonth - 1] ?? ''} ${hijriYear} AH`;
  }
  return `${HIJRI_MONTHS_AR[hijriMonth - 1] ?? ''} ${hijriYear} هـ`;
}

export function shiftHijriMonth(
  hijriYear: number,
  hijriMonth: number,
  deltaMonths: number
): { year: number; month: number } {
  const total = hijriYear * 12 + (hijriMonth - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}

function approximateGregorianDateForHijriStart(hijriYear: number, hijriMonth: number): string {
  // Approximate Julian Day for 1st of target Hijri month (accurate within ±2 days).
  const jd =
    Math.floor((11 * hijriYear + 3) / 30) +
    354 * hijriYear +
    30 * hijriMonth -
    Math.floor((hijriMonth - 1) / 2) +
    1948440 -
    385;
  const l1 = jd + 68569;
  const n = Math.floor((4 * l1) / 146097);
  const l2 = l1 - Math.floor((146097 * n + 3) / 4);
  const i = Math.floor((4000 * (l2 + 1)) / 1461001);
  const l3 = l2 - Math.floor((1461 * i) / 4) + 31;
  const j = Math.floor((80 * l3) / 2447);
  const day = l3 - Math.floor((2447 * j) / 80);
  const l4 = Math.floor(j / 11);
  const month = j + 2 - 12 * l4;
  const year = 100 * (n - 49) + i + l4;
  const dt = new Date(year, month - 1, day, 12, 0, 0, 0);
  return toLocalDateKey(dt);
}

function compareHijriYearMonth(
  aYear: number,
  aMonth: number,
  bYear: number,
  bMonth: number
): number {
  if (aYear !== bYear) return aYear < bYear ? -1 : 1;
  if (aMonth !== bMonth) return aMonth < bMonth ? -1 : 1;
  return 0;
}

function getHijriMonthDateKeys(hijriYear: number, hijriMonth: number): string[] {
  let cursor = approximateGregorianDateForHijriStart(hijriYear, hijriMonth);
  let parts = getHijriParts(cursor);

  // Move cursor inside target (hijriYear, hijriMonth).
  let guard = 0;
  while (
    compareHijriYearMonth(parts.year, parts.month, hijriYear, hijriMonth) < 0 &&
    guard < 120
  ) {
    cursor = addDays(cursor, 1);
    parts = getHijriParts(cursor);
    guard += 1;
  }
  while (
    compareHijriYearMonth(parts.year, parts.month, hijriYear, hijriMonth) > 0 &&
    guard < 240
  ) {
    cursor = addDays(cursor, -1);
    parts = getHijriParts(cursor);
    guard += 1;
  }

  // Step back to day 1 of the Hijri month.
  let backGuard = 0;
  while (backGuard < 35) {
    const prev = addDays(cursor, -1);
    const prevParts = getHijriParts(prev);
    if (prevParts.year === hijriYear && prevParts.month === hijriMonth) {
      cursor = prev;
      backGuard += 1;
    } else {
      break;
    }
  }

  // Collect all days of this exact Hijri month (29 or 30 days).
  const keys: string[] = [];
  for (let i = 0; i < 32; i += 1) {
    const key = addDays(cursor, i);
    const h = getHijriParts(key);
    if (h.year === hijriYear && h.month === hijriMonth) {
      keys.push(key);
    } else if (keys.length > 0) {
      break;
    }
  }
  return keys;
}

function formatSpanningHijriLabel(dayKeys: string[], locale: LocaleCode): string {
  if (dayKeys.length === 0) return '';
  const first = getHijriParts(dayKeys[0]);
  const last = getHijriParts(dayKeys[dayKeys.length - 1]);
  const names = locale === 'en' ? HIJRI_MONTHS_EN : HIJRI_MONTHS_AR;
  const suffix = locale === 'en' ? ' AH' : ' هـ';
  if (first.year === last.year && first.month === last.month) {
    return `${names[first.month - 1]} ${first.year}${suffix}`;
  }
  if (first.year === last.year) {
    return `${names[first.month - 1]} – ${names[last.month - 1]} ${first.year}${suffix}`;
  }
  return `${names[first.month - 1]} ${first.year} – ${names[last.month - 1]} ${last.year}${suffix}`;
}

function formatSpanningGregorianLabel(dayKeys: string[], locale: LocaleCode): string {
  if (dayKeys.length === 0) return '';
  const first = parseDateKey(dayKeys[0]);
  const last = parseDateKey(dayKeys[dayKeys.length - 1]);
  const names = locale === 'en' ? GREGORIAN_MONTHS_EN : GREGORIAN_MONTHS_AR;
  const fY = first.getFullYear();
  const fM = first.getMonth();
  const lY = last.getFullYear();
  const lM = last.getMonth();
  if (fY === lY && fM === lM) {
    return `${names[fM]} ${fY}`;
  }
  if (fY === lY) {
    return `${names[fM]} – ${names[lM]} ${fY}`;
  }
  return `${names[fM]} ${fY} – ${names[lM]} ${lY}`;
}

function alignDaysToCells(
  dayKeys: string[],
  weekStartsOn: WeekStartDay,
  todayKey: string
): CalendarGridCell[] {
  if (dayKeys.length === 0) return [];
  const firstDow = getDayOfWeek(dayKeys[0]);
  const leadingEmpty = (firstDow - weekStartsOn + 7) % 7;
  const cells: CalendarGridCell[] = Array.from({ length: leadingEmpty }, () => ({
    dateKey: null,
    gregorianDay: null,
    hijri: null,
    isToday: false,
  }));

  for (const key of dayKeys) {
    cells.push({
      dateKey: key,
      gregorianDay: Number(key.slice(8, 10)),
      hijri: getHijriParts(key),
      isToday: key === todayKey,
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push({
      dateKey: null,
      gregorianDay: null,
      hijri: null,
      isToday: false,
    });
  }

  return cells;
}

export function buildGregorianMonthGrid(
  monthKey: string,
  weekStartsOn: WeekStartDay,
  locale: LocaleCode,
  todayKey: string = toLocalDateKey()
): CalendarMonthGrid {
  const dayKeys = getMonthDateKeys(monthKey);
  const midKey = dayKeys[Math.floor(dayKeys.length / 2)] ?? dayKeys[0] ?? todayKey;
  const midHijri = getHijriParts(midKey);
  return {
    storageKey: monthKey,
    primaryTitle: formatArabicMonthYear(monthKey, locale),
    secondaryTitle: formatSpanningHijriLabel(dayKeys, locale),
    cells: alignDaysToCells(dayKeys, weekStartsOn, todayKey),
    dayKeys,
    hijriYear: midHijri.year,
    hijriMonth: midHijri.month,
    gregorianMonthKey: monthKey,
  };
}

export function buildHijriMonthGrid(
  hijriYear: number,
  hijriMonth: number,
  weekStartsOn: WeekStartDay,
  locale: LocaleCode,
  todayKey: string = toLocalDateKey()
): CalendarMonthGrid {
  const dayKeys = getHijriMonthDateKeys(hijriYear, hijriMonth);
  const midKey = dayKeys[Math.floor(dayKeys.length / 2)] ?? dayKeys[0] ?? todayKey;
  const paddedMonth = String(hijriMonth).padStart(2, '0');
  return {
    storageKey: `H-${hijriYear}-${paddedMonth}`,
    primaryTitle: formatHijriMonthYear(hijriYear, hijriMonth, locale),
    secondaryTitle: formatSpanningGregorianLabel(dayKeys, locale),
    cells: alignDaysToCells(dayKeys, weekStartsOn, todayKey),
    dayKeys,
    hijriYear,
    hijriMonth,
    gregorianMonthKey: midKey.slice(0, 7),
  };
}

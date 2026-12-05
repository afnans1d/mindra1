import type { LocaleCode, WeekStartDay } from '../types/user';

const ARABIC_MONTHS = [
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

const ENGLISH_MONTHS = [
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

const ENGLISH_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const ARABIC_WEEKDAYS = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

const ENGLISH_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const ARABIC_WEEKDAYS_SHORT = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const ENGLISH_WEEKDAYS_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats a Date into local YYYY-MM-DD without UTC day-shift.
 */
export function toLocalDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Formats a Date into local YYYY-MM.
 */
export function toLocalMonthKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function monthKeyFromDateKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

/**
 * Parses a YYYY-MM-DD dateKey into a local noon Date to avoid DST midnight shifts.
 */
export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function getDayOfWeek(dateKey: string): number {
  return parseDateKey(dateKey).getDay(); // 0=Sunday .. 6=Saturday
}

export function addDays(dateKey: string, deltaDays: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + deltaDays);
  return toLocalDateKey(date);
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1 + deltaMonths, 1, 12, 0, 0, 0);
  return toLocalMonthKey(date);
}

export function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function getMonthDateKeys(monthKey: string): string[] {
  const count = getDaysInMonth(monthKey);
  const keys: string[] = [];
  for (let day = 1; day <= count; day += 1) {
    keys.push(`${monthKey}-${pad2(day)}`);
  }
  return keys;
}

export function getOrderedWeekdays(
  weekStartsOn: WeekStartDay,
  locale: LocaleCode = 'ar'
): Array<{
  dayIndex: number;
  label: string;
  shortLabel: string;
}> {
  const names = locale === 'en' ? ENGLISH_WEEKDAYS : ARABIC_WEEKDAYS;
  const shorts = locale === 'en' ? ENGLISH_WEEKDAYS_SHORT : ARABIC_WEEKDAYS_SHORT;
  const list: Array<{ dayIndex: number; label: string; shortLabel: string }> = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const dayIndex = (weekStartsOn + offset) % 7;
    list.push({
      dayIndex,
      label: names[dayIndex],
      shortLabel: shorts[dayIndex],
    });
  }
  return list;
}

/**
 * Returns the 7 dateKeys of the week containing `anchorDateKey` starting on `weekStartsOn`.
 */
export function getWeekDateKeys(anchorDateKey: string, weekStartsOn: WeekStartDay): string[] {
  const anchorDow = getDayOfWeek(anchorDateKey);
  const diffFromStart = (anchorDow - weekStartsOn + 7) % 7;
  const weekStart = addDays(anchorDateKey, -diffFromStart);
  const days: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(addDays(weekStart, i));
  }
  return days;
}

/**
 * Returns calendar grid cells for a month (with leading/trailing nulls for clean alignment).
 */
export function getMonthCalendarCells(
  monthKey: string,
  weekStartsOn: WeekStartDay
): Array<string | null> {
  const monthDays = getMonthDateKeys(monthKey);
  if (monthDays.length === 0) return [];
  const firstDow = getDayOfWeek(monthDays[0]);
  const leadingEmpty = (firstDow - weekStartsOn + 7) % 7;
  const cells: Array<string | null> = Array.from({ length: leadingEmpty }, () => null);
  for (const key of monthDays) {
    cells.push(key);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

export function compareDateKeys(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isFutureDateKey(dateKey: string, todayKey: string = toLocalDateKey()): boolean {
  return dateKey > todayKey;
}

export function isTodayDateKey(dateKey: string, todayKey: string = toLocalDateKey()): boolean {
  return dateKey === todayKey;
}

export function formatArabicFullDate(dateKey: string, locale: LocaleCode = 'ar'): string {
  const date = parseDateKey(dateKey);
  if (locale === 'en') {
    const weekday = ENGLISH_WEEKDAYS[date.getDay()];
    const month = ENGLISH_MONTHS[date.getMonth()];
    return `${weekday}, ${month} ${date.getDate()}, ${date.getFullYear()}`;
  }
  const weekday = ARABIC_WEEKDAYS[date.getDay()];
  const day = date.getDate();
  const month = ARABIC_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${weekday}، ${day} ${month} ${year}`;
}

export function formatArabicShortDate(dateKey: string, locale: LocaleCode = 'ar'): string {
  const date = parseDateKey(dateKey);
  if (locale === 'en') {
    return `${ENGLISH_MONTHS_SHORT[date.getMonth()]} ${date.getDate()}`;
  }
  return `${date.getDate()} ${ARABIC_MONTHS[date.getMonth()]}`;
}

export function formatArabicWeekday(dateKey: string, locale: LocaleCode = 'ar'): string {
  return (locale === 'en' ? ENGLISH_WEEKDAYS : ARABIC_WEEKDAYS)[getDayOfWeek(dateKey)];
}

export function formatArabicWeekdayShort(dateKey: string, locale: LocaleCode = 'ar'): string {
  return (locale === 'en' ? ENGLISH_WEEKDAYS_SHORT : ARABIC_WEEKDAYS_SHORT)[
    getDayOfWeek(dateKey)
  ];
}

export function formatArabicMonthYear(monthKey: string, locale: LocaleCode = 'ar'): string {
  const [y, m] = monthKey.split('-').map(Number);
  const months = locale === 'en' ? ENGLISH_MONTHS : ARABIC_MONTHS;
  const monthName = months[(m || 1) - 1] ?? '';
  return `${monthName} ${y}`;
}

export function getCurrentLocalTimeLabel(date: Date = new Date()): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

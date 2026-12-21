import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Columns3,
  LayoutGrid,
  Plus,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DayBoxEditorModal } from '../components/calendar/DayBoxEditorModal';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import {
  createEmptyMonthMeta,
  createId,
  DEFAULT_BADGE_COLOR,
  DEFAULT_FONT_SIZE,
  getNextStickerSlot,
  getSwatchHarmony,
  hasDayPlanContent,
  hexToRgba,
  resolveStickerEmoji,
  strokeToSvgPath,
  type CalendarDayPlan,
  type CalendarPlannerStore,
} from '../lib/calendarPlannerStorage';
import {
  getOrderedWeekdays,
  shiftMonthKey,
  toLocalDateKey,
  toLocalMonthKey,
} from '../lib/dateUtils';
import {
  buildGregorianMonthGrid,
  buildHijriMonthGrid,
  getHijriParts,
  shiftHijriMonth,
  type CalendarDisplayMode,
} from '../lib/hijriCalendar';

const TODO_HIGHLIGHT_CYCLE = [
  undefined,
  '#FFF653',
  '#76DDFF',
  '#BCDF45',
  '#FFDAE1',
  '#D1BFF3',
  '#FFB4A0',
] as const;

export const CalendarPage: React.FC = () => {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const {
    notes,
    dailyMetrics,
    calendarPlanner: store,
    updateCalendarPlanner: updateStore,
  } = useMindraData();

  const isDark = theme === 'dark';
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const todayKey = toLocalDateKey();
  const todayMonthKey = toLocalMonthKey();
  const todayHijri = useMemo(() => getHijriParts(todayKey), [todayKey]);

  const [gregorianMonthKey, setGregorianMonthKey] = useState<string>(todayMonthKey);
  const [hijriCursor, setHijriCursor] = useState<{ year: number; month: number }>({
    year: todayHijri.year,
    month: todayHijri.month,
  });

  const [mobileWideSheet, setMobileWideSheet] = useState<boolean>(false);

  const [editingDateKey, setEditingDateKey] = useState<string | null>(null);
  const [newTodoText, setNewTodoText] = useState('');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(event.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModeMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modeMenuOpen]);

  const mode = store.mode;

  const setMode = (nextMode: CalendarDisplayMode) => {
    if (nextMode === 'hijri' && mode !== 'hijri') {
      const midGrid = buildGregorianMonthGrid(gregorianMonthKey, weekStartsOn, locale, todayKey);
      setHijriCursor({ year: midGrid.hijriYear, month: midGrid.hijriMonth });
    } else if (nextMode !== 'hijri' && mode === 'hijri') {
      const hGrid = buildHijriMonthGrid(
        hijriCursor.year,
        hijriCursor.month,
        weekStartsOn,
        locale,
        todayKey
      );
      setGregorianMonthKey(hGrid.gregorianMonthKey);
    }
    updateStore((prev) => ({ ...prev, mode: nextMode }));
  };

  const monthGrid = useMemo(() => {
    if (mode === 'hijri') {
      return buildHijriMonthGrid(
        hijriCursor.year,
        hijriCursor.month,
        weekStartsOn,
        locale,
        todayKey
      );
    }
    return buildGregorianMonthGrid(gregorianMonthKey, weekStartsOn, locale, todayKey);
  }, [gregorianMonthKey, hijriCursor.month, hijriCursor.year, locale, mode, todayKey, weekStartsOn]);

  const weekdays = useMemo(
    () => getOrderedWeekdays(weekStartsOn, locale),
    [locale, weekStartsOn]
  );

  const journaledDates = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (n.content.trim()) set.add(n.dateKey);
    }
    for (const m of dailyMetrics) {
      if (m.gratitudeItems.length > 0 || m.moments.length > 0) set.add(m.dateKey);
    }
    return set;
  }, [dailyMetrics, notes]);

  const monthMeta = store.months[monthGrid.storageKey] ?? createEmptyMonthMeta();

  const handleShiftMonth = (delta: number) => {
    if (mode === 'hijri') {
      setHijriCursor((prev) => shiftHijriMonth(prev.year, prev.month, delta));
    } else {
      setGregorianMonthKey((prev) => shiftMonthKey(prev, delta));
    }
  };

  const handleJumpToday = () => {
    setGregorianMonthKey(todayMonthKey);
    setHijriCursor({ year: todayHijri.year, month: todayHijri.month });
  };

  const isViewingCurrentMonth =
    mode === 'hijri'
      ? hijriCursor.year === todayHijri.year && hijriCursor.month === todayHijri.month
      : gregorianMonthKey === todayMonthKey;

  const handleSaveDayPlan = (dateKey: string, nextPlan: CalendarDayPlan) => {
    if (dateKey < todayKey) return;
    updateStore((prev) => {
      const nextDays = { ...prev.days };
      if (!hasDayPlanContent(nextPlan)) {
        delete nextDays[dateKey];
      } else {
        nextDays[dateKey] = nextPlan;
      }
      return { ...prev, days: nextDays };
    });
  };

  const handleClearDayPlan = (dateKey: string) => {
    if (dateKey < todayKey) return;
    updateStore((prev) => {
      const nextDays = { ...prev.days };
      delete nextDays[dateKey];
      return { ...prev, days: nextDays };
    });
  };

  const handleBoxTap = (dateKey: string) => {
    if (dateKey < todayKey) return;
    setEditingDateKey(dateKey);
  };

  const memoRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = memoRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 72)}px`;
  }, [monthMeta.memo, monthGrid.storageKey]);

  // Monthly To-Do actions
  const updateMonthMeta = (patch: Partial<typeof monthMeta>) => {
    updateStore((prev) => {
      const existing = prev.months[monthGrid.storageKey] ?? createEmptyMonthMeta();
      return {
        ...prev,
        months: {
          ...prev.months,
          [monthGrid.storageKey]: { ...existing, ...patch },
        },
      };
    });
  };

  const handleAddTodo = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTodoText.trim();
    if (!trimmed) return;
    updateMonthMeta({
      todos: [
        ...monthMeta.todos,
        { id: createId('td'), text: trimmed, done: false },
      ],
    });
    setNewTodoText('');
  };

  const handleToggleTodo = (id: string) => {
    updateMonthMeta({
      todos: monthMeta.todos.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item
      ),
    });
  };

  const handleCycleTodoHighlight = (id: string) => {
    updateMonthMeta({
      todos: monthMeta.todos.map((item) => {
        if (item.id !== id) return item;
        const idx = TODO_HIGHLIGHT_CYCLE.indexOf(
          item.highlightColor as (typeof TODO_HIGHLIGHT_CYCLE)[number]
        );
        const nextColor = TODO_HIGHLIGHT_CYCLE[(idx + 1) % TODO_HIGHLIGHT_CYCLE.length];
        return { ...item, highlightColor: nextColor };
      }),
    });
  };

  const handleDeleteTodo = (id: string) => {
    updateMonthMeta({
      todos: monthMeta.todos.filter((item) => item.id !== id),
    });
  };

  const modeOptions: Array<{
    key: CalendarDisplayMode;
    label: string;
    ariaLabel: string;
  }> = [
    {
      key: 'gregorian',
      label: t('ميلادي فقط', 'Gregorian'),
      ariaLabel: t('ميلادي فقط', 'Gregorian only'),
    },
    {
      key: 'hijri',
      label: t('هجري فقط', 'Hijri'),
      ariaLabel: t('هجري فقط', 'Hijri only'),
    },
    {
      key: 'both',
      label: t('ميلادي وهجري', 'Both'),
      ariaLabel: t('ميلادي وهجري معاً', 'Both Gregorian and Hijri'),
    },
  ];


  const PrevIcon = isRtl ? ChevronRight : ChevronLeft;
  const NextIcon = isRtl ? ChevronLeft : ChevronRight;

  const cellBorderClass = isDark ? 'border-white/[0.08]' : 'border-neutral-200/75';
  const sheetBgClass = isDark ? 'bg-[#141416]' : 'bg-white';

  const renderTodoListBlock = (compactSidebar: boolean) => (
    <div
      className={
        compactSidebar
          ? `flex flex-col justify-between p-4 border-e ${cellBorderClass} ${
              isDark ? 'bg-[#141416]' : 'bg-[#FCFCFC]'
            }`
          : `rounded-[1.75rem] p-4 sm:p-5 space-y-3 ${
              isDark
                ? 'bg-[#141416] ring-1 ring-white/10'
                : 'bg-white shadow-[0_4px_20px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.04]'
            }`
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-[10px] font-extrabold tracking-widest uppercase ${
              isDark
                ? 'bg-white/[0.07] text-neutral-300'
                : 'bg-[#F4F4F4] text-neutral-700'
            }`}
          >
            {t('قائمة المهام', 'TO DO LIST')}
          </span>
          {monthMeta.todos.length > 0 && (
            <span className="text-[11px] font-bold text-[var(--text-muted)] tabular-nums">
              {monthMeta.todos.filter((i) => i.done).length}/{monthMeta.todos.length}
            </span>
          )}
        </div>

        <ul className="space-y-2">
          {monthMeta.todos.map((item) => (
            <li
              key={item.id}
              className="group flex items-start gap-2 text-xs leading-relaxed"
            >
              <button
                type="button"
                onClick={() => handleToggleTodo(item.id)}
                aria-label={t('تبديل حالة المهمة', 'Toggle task')}
                className={`mt-0.5 h-4 w-4 rounded-full shrink-0 border flex items-center justify-center transition ${
                  item.done
                    ? 'bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-canvas)]'
                    : 'border-[var(--text-muted)] hover:border-[var(--text-primary)]'
                }`}
              >
                {item.done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
              </button>

              <button
                type="button"
                onClick={() => handleCycleTodoHighlight(item.id)}
                title={t('اضغط لتحديد المهمة بلون', 'Tap to cycle highlighter color')}
                className={`flex-1 text-start break-words transition ${
                  item.done ? 'line-through opacity-50' : ''
                }`}
              >
                <span
                  className={
                    item.highlightColor
                      ? 'px-1.5 py-0.5 rounded-sm font-semibold'
                      : 'font-medium text-[var(--text-primary)]'
                  }
                  style={
                    item.highlightColor
                      ? {
                          backgroundColor: hexToRgba(
                            item.highlightColor,
                            isDark ? 0.85 : 0.72
                          ),
                          color: '#141416',
                          WebkitBoxDecorationBreak: 'clone',
                          boxDecorationBreak: 'clone',
                        }
                      : undefined
                  }
                >
                  {item.text}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleDeleteTodo(item.id)}
                aria-label={t('حذف المهمة', 'Delete task')}
                className="opacity-60 lg:opacity-0 lg:group-hover:opacity-100 h-5 w-5 flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--status-danger)] transition shrink-0"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}

          {monthMeta.todos.length === 0 && (
            <li className="text-[11px] text-[var(--text-muted)] py-2">
              {t('لا توجد مهام بعد', 'No tasks yet')}
            </li>
          )}
        </ul>
      </div>

      <form
        onSubmit={handleAddTodo}
        className={`mt-3 flex items-center gap-1.5 rounded-full ps-3 pe-1 py-1 transition ${
          isDark
            ? 'bg-white/[0.06] focus-within:ring-1 focus-within:ring-white/25'
            : 'bg-white ring-1 ring-black/[0.05] focus-within:ring-black/20'
        }`}
      >
        <input
          type="text"
          value={newTodoText}
          onChange={(e) => setNewTodoText(e.target.value)}
          maxLength={60}
          placeholder={t('مهمة جديدة...', 'New task...')}
          aria-label={t('إضافة مهمة شهرية', 'Add monthly task')}
          className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:outline-none focus-visible:outline-none py-1"
        />
        <button
          type="submit"
          disabled={!newTodoText.trim()}
          aria-label={t('إضافة', 'Add')}
          className="h-7 w-7 rounded-full flex items-center justify-center bg-[var(--text-primary)] text-[var(--bg-canvas)] disabled:opacity-30 active:scale-90 transition shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Header & Native iOS Single Calendar Mode Picker */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
          {t('التقويم', 'Calendar')}
        </h1>

        <div ref={modeMenuRef} className="relative z-30">
          <button
            type="button"
            onClick={() => setModeMenuOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={modeMenuOpen}
            aria-label={t('نوع التقويم', 'Calendar mode')}
            className="inline-flex items-center gap-2 rounded-full ios-glass-floating px-4 py-2 text-xs sm:text-sm font-bold text-[var(--text-primary)] hover:opacity-90 active:scale-[0.98] transition whitespace-nowrap"
          >
            <span>{modeOptions.find((opt) => opt.key === mode)?.label}</span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>

          <AnimatePresence>
            {modeMenuOpen && (
              <motion.div
                role="listbox"
                aria-label={t('اختر نوع التقويم', 'Select calendar mode')}
                initial={{ opacity: 0, scale: 0.94, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className={`absolute mt-2 min-w-[172px] rounded-[18px] p-1.5 backdrop-blur-xl ${
                  isRtl ? 'left-0' : 'right-0'
                } ${
                  isDark
                    ? 'bg-[#2C2C2E]/95 ring-1 ring-white/[0.12] shadow-[0_14px_38px_rgba(0,0,0,0.55)]'
                    : 'bg-white/95 ring-1 ring-black/[0.07] shadow-[0_14px_38px_rgba(0,0,0,0.12)]'
                }`}
              >
                {modeOptions.map((opt) => {
                  const active = mode === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        setMode(opt.key);
                        setModeMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? isDark
                            ? 'bg-white/[0.12] text-white'
                            : 'bg-black/[0.055] text-[#111111]'
                          : isDark
                            ? 'text-neutral-300 hover:bg-white/[0.07]'
                            : 'text-neutral-700 hover:bg-black/[0.035]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <Check
                        className={`h-4 w-4 shrink-0 transition-opacity ${
                          active ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Main Minimalist Box Planner Sheet */}
      <section
        className={`rounded-[2rem] ${sheetBgClass} overflow-hidden ${
          isDark
            ? 'ring-1 ring-white/10'
            : 'shadow-[0_6px_28px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045]'
        }`}
      >
        {/* Clean Airy Sheet Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 pt-5 pb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg sm:text-2xl font-extrabold tracking-tight">
                <span
                  className="inline-block px-3 py-0.5 rounded-full"
                  style={{
                    backgroundColor: hexToRgba(DEFAULT_BADGE_COLOR, isDark ? 0.85 : 0.34),
                    color: '#083C52',
                  }}
                >
                  {monthGrid.primaryTitle}
                </span>
              </h2>
              {mode === 'both' && monthGrid.secondaryTitle && (
                <span
                  className={`rounded-full px-3 py-1 text-xs sm:text-sm font-bold ${
                    isDark
                      ? 'bg-white/[0.05] text-neutral-300'
                      : 'bg-[#FAFAFA] text-neutral-500'
                  }`}
                >
                  {monthGrid.secondaryTitle}
                </span>
              )}
            </div>
          </div>

          {/* Month Navigation Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileWideSheet((prev) => !prev)}
              aria-label={
                mobileWideSheet
                  ? t('عرض مضغوط للشهر', 'Compact month view')
                  : t('عرض الورقة الواسعة', 'Wide planner sheet')
              }
              title={
                mobileWideSheet
                  ? t('مضغوط', 'Fit')
                  : t('واسع', 'Sheet')
              }
              className={`lg:hidden h-9 w-9 rounded-full flex items-center justify-center hover:opacity-85 active:scale-95 transition ${
                isDark
                  ? 'bg-white/10 text-white'
                  : 'bg-[#F5F5F5] text-neutral-800'
              }`}
            >
              {mobileWideSheet ? (
                <LayoutGrid className="h-4 w-4" />
              ) : (
                <Columns3 className="h-4 w-4" />
              )}
            </button>
            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={handleJumpToday}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold hover:opacity-85 active:scale-95 transition ${
                  isDark
                    ? 'bg-white/10 text-white'
                    : 'bg-[#F5F5F5] text-neutral-800'
                }`}
              >
                {t('اليوم', 'Today')}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              aria-label={t('الشهر السابق', 'Previous month')}
              className={`h-9 w-9 rounded-full flex items-center justify-center hover:opacity-85 active:scale-95 transition ${
                isDark
                  ? 'bg-white/10 text-white'
                  : 'bg-[#F5F5F5] text-neutral-800'
              }`}
            >
              <PrevIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              aria-label={t('الشهر التالي', 'Next month')}
              className={`h-9 w-9 rounded-full flex items-center justify-center hover:opacity-85 active:scale-95 transition ${
                isDark
                  ? 'bg-white/10 text-white'
                  : 'bg-[#F5F5F5] text-neutral-800'
              }`}
            >
              <NextIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sheet Body: Desktop Left/Start To-Do Sidebar + 7-Column Crisp Day Boxes */}
        <div className={`lg:grid lg:grid-cols-[235px_minmax(0,1fr)] border-t ${cellBorderClass}`}>
          {/* Desktop To-Do Sidebar */}
          <div className="hidden lg:flex flex-col">{renderTodoListBlock(true)}</div>

          {/* 7-Column Clean Uniform Rounded Boxes Grid */}
          <div
            className={`p-2 sm:p-3.5 ${
              mobileWideSheet ? 'overflow-x-auto' : 'overflow-x-hidden'
            }`}
          >
            <div className={mobileWideSheet ? 'min-w-[740px]' : 'w-full'}>
              {/* Weekday Header Labels */}
              <div className="grid grid-cols-7 gap-1 sm:gap-2 pb-2">
                {weekdays.map((day) => (
                  <div
                    key={day.dayIndex}
                    className="py-1 text-center text-[10px] sm:text-xs font-bold tracking-wide text-[var(--text-muted)]"
                  >
                    <span className={mobileWideSheet ? 'inline' : 'hidden sm:inline'}>
                      {day.label}
                    </span>
                    <span className={mobileWideSheet ? 'hidden' : 'sm:hidden'}>
                      {day.shortLabel}
                    </span>
                  </div>
                ))}
              </div>

              {/* Uniform Fixed-Shape Rounded Day Boxes (smooth fade on mode/month switch) */}
              <motion.div
                key={`${mode}-${monthGrid.storageKey}`}
                initial={{ opacity: 0.35 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="grid grid-cols-7 gap-1 sm:gap-2"
              >
                {monthGrid.cells.map((cell, idx) => {
                  const boxSizeClass = mobileWideSheet
                    ? 'h-[104px] rounded-2xl p-2'
                    : 'h-[62px] sm:h-[102px] lg:h-[116px] rounded-[11px] sm:rounded-2xl p-1 sm:p-2';

                  if (!cell.dateKey || !cell.hijri || cell.gregorianDay === null) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className={`${boxSizeClass} ${
                          isDark ? 'bg-white/[0.02]' : 'bg-[#F7F7F7]/80'
                        }`}
                      />
                    );
                  }

                  const dateKey = cell.dateKey;
                  const isPastDay = dateKey < todayKey;
                  const plan = store.days[dateKey];
                  const harmony = getSwatchHarmony(plan?.boxTint);
                  const hasNoteDot = journaledDates.has(dateKey);
                  const strokes = plan?.strokes ?? [];

                  const gNum = String(cell.gregorianDay).padStart(2, '0');
                  const hNum = String(cell.hijri.day).padStart(2, '0');
                  const showHijriMonthTag = mode === 'both' && cell.hijri.day === 1;
                  const userFontSize = plan?.fontSize ?? DEFAULT_FONT_SIZE;
                  // Keep compact iPhone cells neat so Arabic words stay connected & never stretch cells
                  const compactFontPx = Math.max(
                    6,
                    Math.min(9.5, Math.round(userFontSize * 0.62 * 10) / 10)
                  );
                  const wideFontPx = Math.max(
                    7,
                    Math.min(18, Math.round(userFontSize * 1.05 * 10) / 10)
                  );

                  const pastCellBg = isDark ? '#161619' : '#E7E7EB';

                  return (
                    <div
                      key={dateKey}
                      role={isPastDay ? undefined : 'button'}
                      tabIndex={isPastDay ? -1 : 0}
                      aria-disabled={isPastDay || undefined}
                      onClick={isPastDay ? undefined : () => handleBoxTap(dateKey)}
                      onKeyDown={
                        isPastDay
                          ? undefined
                          : (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleBoxTap(dateKey);
                              }
                            }
                      }
                      aria-label={
                        isPastDay
                          ? `${dateKey} (${t('يوم منتهٍ', 'Ended day')})`
                          : dateKey
                      }
                      style={{
                        backgroundColor: harmony
                          ? isDark
                            ? harmony.boxBgDark
                            : harmony.boxBgLight
                          : isPastDay
                            ? pastCellBg
                            : isDark
                              ? '#1A1A1E'
                              : '#FFFFFF',
                        boxShadow: isPastDay
                          ? isDark
                            ? 'inset 0 0 0 1px rgba(255,255,255,0.04)'
                            : 'inset 0 0 0 1px rgba(0,0,0,0.06)'
                          : harmony
                            ? 'none'
                            : isDark
                              ? 'inset 0 0 0 1px rgba(255,255,255,0.06)'
                              : 'inset 0 0 0 1px rgba(0,0,0,0.055)',
                        touchAction: 'manipulation',
                      }}
                      className={`group relative flex flex-col justify-between text-start overflow-hidden transition-all select-none outline-none ${boxSizeClass} ${
                        isPastDay
                          ? 'cursor-not-allowed'
                          : harmony
                            ? 'cursor-pointer hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-[var(--text-primary)]'
                            : 'cursor-pointer hover:bg-[#FAFAFA] dark:hover:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-[var(--text-primary)]'
                      }`}
                    >
                      {/* Plain Solid Grey Overlay for Past / Ended Days (only needed when tinted) */}
                      {isPastDay && harmony && (
                        <div
                          aria-hidden="true"
                          style={{
                            backgroundColor: isDark
                              ? 'rgba(20, 20, 24, 0.78)'
                              : 'rgba(229, 229, 234, 0.78)',
                          }}
                          className="absolute inset-0 z-30 pointer-events-none"
                        />
                      )}

                      {/* Freehand Highlighter / Pen SVG Overlay (preserves aspect ratio cleanly) */}
                      {strokes.length > 0 && (
                        <svg
                          viewBox="0 0 100 100"
                          preserveAspectRatio="xMidYMid meet"
                          aria-hidden="true"
                          className={`absolute inset-0 h-full w-full pointer-events-none z-10 ${
                            isDark ? '' : 'mix-blend-multiply'
                          } ${isPastDay ? 'grayscale opacity-50' : ''}`}
                        >
                          {strokes.map((stroke) => (
                            <path
                              key={stroke.id}
                              d={strokeToSvgPath(stroke.points)}
                              fill="none"
                              stroke={stroke.color}
                              strokeWidth={stroke.width}
                              strokeOpacity={stroke.opacity}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ))}
                        </svg>
                      )}

                      {/* Top Row: Crisp Corner Day Numbers */}
                      <div
                        className={`relative z-20 flex items-center justify-between gap-0.5 pointer-events-none shrink-0 ${
                          isPastDay ? 'grayscale opacity-55' : ''
                        }`}
                      >
                        <span
                          className={`inline-flex items-center justify-center rounded-full font-extrabold tabular-nums leading-none transition-colors ${
                            mobileWideSheet
                              ? 'h-[20px] min-w-[20px] px-1 text-[10px]'
                              : 'h-[15px] min-w-[15px] sm:h-[22px] sm:min-w-[22px] px-0.5 sm:px-1 text-[8.5px] sm:text-[10.5px]'
                          } ${
                            cell.isToday && !harmony
                              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                              : !harmony
                                ? 'text-[var(--text-primary)]'
                                : ''
                          }`}
                          style={
                            harmony
                              ? {
                                  backgroundColor: cell.isToday
                                    ? isDark
                                      ? harmony.dayInkDark
                                      : harmony.dayInkLight
                                    : isDark
                                      ? 'rgba(255,255,255,0.10)'
                                      : harmony.badgeBgLight,
                                  color: cell.isToday
                                    ? isDark
                                      ? '#141416'
                                      : '#FFFFFF'
                                    : isDark
                                      ? harmony.dayInkDark
                                      : harmony.dayInkLight,
                                }
                              : undefined
                          }
                        >
                          {mode === 'hijri' ? hNum : gNum}
                        </span>

                        {mode === 'both' && (
                          <span
                            className={`font-semibold tabular-nums leading-none ${
                              mobileWideSheet
                                ? 'text-[9.5px]'
                                : 'text-[7.5px] sm:text-[9.5px]'
                            } truncate max-w-[58%] ${
                              harmony ? 'opacity-75' : 'text-[var(--text-muted)]'
                            }`}
                            style={
                              harmony
                                ? {
                                    color: isDark
                                      ? harmony.dayInkDark
                                      : harmony.dayInkLight,
                                  }
                                : undefined
                            }
                          >
                            {showHijriMonthTag
                              ? `${cell.hijri.day} ${
                                  locale === 'en'
                                    ? cell.hijri.monthNameEn.slice(0, 3)
                                    : cell.hijri.monthNameAr
                                }`
                              : hNum}
                          </span>
                        )}
                      </div>

                      {/* Center Note Text (never overflows or stretches row height) */}
                      <div
                        className={`relative z-20 flex-1 min-h-0 flex items-center justify-center px-0.5 overflow-hidden pointer-events-none ${
                          isPastDay ? 'grayscale opacity-55' : ''
                        }`}
                      >
                        {plan?.text.trim() ? (
                          <p
                            className={`w-full text-center font-medium leading-[1.25] overflow-hidden ${
                              mobileWideSheet
                                ? 'line-clamp-3'
                                : 'line-clamp-2 sm:line-clamp-3'
                            }`}
                            style={{
                              fontSize: mobileWideSheet
                                ? `${wideFontPx}px`
                                : `clamp(${compactFontPx}px, 1.35vw, ${wideFontPx}px)`,
                              color: harmony
                                ? isDark
                                  ? '#F4F4F5'
                                  : harmony.textInkLight
                                : undefined,
                            }}
                          >
                            {plan.text}
                          </p>
                        ) : null}
                      </div>

                      {/* Free-placed Resized Emoji Stickers (clamped inside box bounds so never clipped!) */}
                      {plan &&
                        plan.stickers.map((st, sIdx) => {
                          const emoji = resolveStickerEmoji(st);
                          const slot = getNextStickerSlot(sIdx);
                          const rawX = st.x ?? slot[0];
                          const rawY = st.y ?? slot[1];
                          const xPct = Math.min(82, Math.max(18, rawX * 100));
                          const yPct = Math.min(82, Math.max(24, rawY * 100));
                          const cellPx = mobileWideSheet
                            ? Math.max(10, Math.round(st.size * 0.56))
                            : Math.max(8, Math.round(st.size * 0.42));
                          return (
                            <span
                              key={st.id}
                              aria-hidden="true"
                              style={{
                                left: `${xPct}%`,
                                top: `${yPct}%`,
                                fontSize: mobileWideSheet
                                  ? `${cellPx}px`
                                  : `clamp(${cellPx}px, 1.9vw, ${Math.max(
                                      10,
                                      Math.round(st.size * 0.58)
                                    )}px)`,
                                transform: 'translate(-50%, -50%)',
                              }}
                              className={`absolute z-20 leading-none pointer-events-none select-none ${
                                isPastDay ? 'grayscale opacity-50' : ''
                              }`}
                            >
                              {emoji}
                            </span>
                          );
                        })}

                      {/* Tiny bottom dot if a daily journal note exists */}
                      {hasNoteDot && (
                        <span
                          title={t('توجد ملاحظة مسجلة في هذا اليوم', 'Journal entry recorded')}
                          style={
                            harmony
                              ? {
                                  backgroundColor: isDark
                                    ? harmony.dayInkDark
                                    : harmony.dayInkLight,
                                }
                              : undefined
                          }
                          className={`absolute bottom-1 start-1 sm:bottom-1.5 sm:start-1.5 z-20 h-1 w-1 sm:h-1.5 sm:w-1.5 rounded-full pointer-events-none ${
                            isPastDay ? 'opacity-35 grayscale' : 'opacity-55'
                          } ${
                            harmony ? '' : 'bg-[var(--text-muted)]'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </motion.div>
            </div>
          </div>
        </div>

        {/* Clean Bottom Monthly Memo Box */}
        <div
          className={`px-4 sm:px-6 py-4 border-t ${cellBorderClass} ${
            isDark ? 'bg-white/[0.015]' : 'bg-[#FAFAFA]'
          }`}
        >
          <label
            htmlFor="calendar-monthly-memo"
            className={`inline-flex items-center rounded-full px-3 py-0.5 font-extrabold mb-2 ${
              isRtl ? 'text-[11px] tracking-normal' : 'text-[10px] tracking-[0.18em] uppercase'
            } ${
              isDark
                ? 'bg-white/[0.06] text-neutral-400'
                : 'bg-white text-neutral-500 shadow-[0_1px_3px_rgba(0,0,0,0.04)]'
            }`}
          >
            {t('ملاحظة الشهر', 'Memo')}
          </label>
          <textarea
            ref={memoRef}
            id="calendar-monthly-memo"
            dir={isRtl ? 'rtl' : 'ltr'}
            value={monthMeta.memo}
            onChange={(e) => updateMonthMeta({ memo: e.target.value })}
            rows={2}
            placeholder={t(
              'اكتب اقتباساً أو تذكيراً أو خلاصة جميلة لهذا الشهر...',
              'Write a monthly quote, reminder, or reflection...'
            )}
            className="block w-full min-w-0 min-h-[72px] px-2.5 py-2 bg-transparent text-start text-[15px] sm:text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none overflow-hidden outline-none focus:outline-none focus-visible:outline-none leading-[1.9]"
          />
        </div>
      </section>

      {/* Mobile & Tablet Portrait To-Do List Card */}
      <div className="lg:hidden">{renderTodoListBlock(false)}</div>

      {/* Luminous White Day Box Studio Modal */}
      <DayBoxEditorModal
        dateKey={editingDateKey}
        mode={mode}
        plan={editingDateKey ? store.days[editingDateKey] : undefined}
        onChange={handleSaveDayPlan}
        onClear={handleClearDayPlan}
        onClose={() => setEditingDateKey(null)}
      />
    </div>
  );
};

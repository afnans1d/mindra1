import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Flame } from 'lucide-react';
import { motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import { PASTEL_PALETTE } from '../../lib/pastelPalette';
import type {
  HabitStatItem,
  OverviewTrendPoint,
  WellnessTrendPoint,
} from '../../services/statsService';

/**
 * Monotone cubic Hermite spline (Fritsch-Carlson) so smooth Apple-style curves
 * NEVER overshoot above 100% or dip below 0%.
 */
function buildMonotoneCurvePath(coords: Array<{ x: number; y: number }>): string {
  const n = coords.length;
  if (n === 0) return '';
  if (n === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} L ${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dxi = coords[i + 1].x - coords[i].x;
    const dyi = coords[i + 1].y - coords[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dxi === 0 ? 0 : dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const common = dx[i - 1] + dx[i];
      tangents[i] =
        (3 * common) / ((common + dx[i]) / slopes[i - 1] + (common + dx[i - 1]) / slopes[i]);
    }
  }

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const seg = dx[i] / 3;
    const cp1x = p1.x + seg;
    const cp1y = p1.y + tangents[i] * seg;
    const cp2x = p2.x - seg;
    const cp2y = p2.y - tangents[i + 1] * seg;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Unified Multi-Colored Habits Bar Chart with 100% Neutral Gray Tubes:
 * - Fits ALL habits (up to 8) side-by-side simultaneously on mobile
 * - Each habit has a full-height light-gray capsule tube (#EFEFF1) showing progress toward 100%
 * - Counts ONLY explicitly logged habits in the average; unlogged habits show "—" instead of 0%
 */
export const HabitsColorBarChart: React.FC<{
  items: HabitStatItem[];
  isDark?: boolean;
}> = ({ items }) => {
  const { t } = useLocale();
  const [activeId, setActiveId] = useState<string | null>(null);

  const loggedItems = useMemo(
    () => items.filter((it) => it.adherenceRate !== null && it.dueDays > 0),
    [items]
  );

  const avgRate = useMemo(() => {
    if (loggedItems.length === 0) return null;
    const sum = loggedItems.reduce(
      (acc, it) => acc + Math.max(0, Math.min(100, it.adherenceRate ?? 0)),
      0
    );
    return Math.round(sum / loggedItems.length);
  }, [loggedItems]);

  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs sm:text-sm font-medium text-[#86868B]">
        {t('لا توجد عادات في هذا القسم', 'No habits in this group')}
      </div>
    );
  }

  const activeItem = items.find((i) => i.habit.id === activeId) ?? null;
  const activePalette = activeItem ? PASTEL_PALETTE[activeItem.habit.color] : null;
  const barTrackHeight = 136;
  const shouldScroll = items.length > 8;

  const tubeWidthClass =
    items.length <= 4
      ? 'w-8 sm:w-10'
      : items.length <= 6
        ? 'w-[26px] sm:w-9'
        : 'w-[20px] sm:w-7';

  const formattedDone = activeItem
    ? Number.isInteger(activeItem.completedDays)
      ? activeItem.completedDays
      : activeItem.completedDays.toFixed(1)
    : null;

  const activeRate = activeItem
    ? activeItem.adherenceRate !== null
      ? Math.max(0, Math.min(100, activeItem.adherenceRate))
      : null
    : avgRate;
  const remainingPct = activeRate !== null ? Math.max(0, 100 - activeRate) : null;

  return (
    <div className="pt-1">
      {/* Compact Headline Summary */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#86868B] dark:text-[#98989D]">
            {activePalette && (
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activePalette.swatchHex }}
              />
            )}
            <span className="truncate max-w-[180px] sm:max-w-[320px]">
              {activeItem ? activeItem.habit.title : t('متوسط العادات', 'Habits average')}
            </span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            {activeItem ? (
              activeItem.dueDays > 0 ? (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <span>
                    {formattedDone}/{activeItem.dueDays}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[#F86C0D] font-semibold">
                    <Flame className="h-3 w-3" />
                    <span>{activeItem.currentStreak}</span>
                  </span>
                  {remainingPct !== null && remainingPct > 0 && (
                    <>
                      <span aria-hidden="true" className="opacity-45">
                        ·
                      </span>
                      <span>{t(`باقي ${remainingPct}%`, `${remainingPct}% left`)}</span>
                    </>
                  )}
                </span>
              ) : (
                <span>{t('غير مسجّل في هذه الفترة', 'Not logged in this period')}</span>
              )
            ) : (
              <span className="tabular-nums">
                {loggedItems.length > 0
                  ? `${loggedItems.length} ${t('عادات مسجّلة', 'logged')}`
                  : t('لا توجد أيام مسجّلة بعد', 'No logged days yet')}
              </span>
            )}
          </div>
          <p className="text-[32px] sm:text-[38px] font-bold tracking-[-0.03em] leading-none text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {activeRate !== null ? `${activeRate}%` : '—'}
          </p>
        </div>

        {activeItem && (
          <button
            type="button"
            onClick={() => setActiveId(null)}
            className="text-[12px] font-semibold text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-white transition-colors px-2 py-1 shrink-0"
          >
            {t('الكل', 'All')}
          </button>
        )}
      </div>

      {/* All Habit Capsules Inside 100% Gray Tubes */}
      <div className={`mt-6 sm:mt-7 ${shouldScroll ? 'ios-scroll-x pb-1' : ''}`}>
        <div
          className="mx-auto w-full"
          style={
            shouldScroll
              ? { minWidth: `${items.length * 52}px` }
              : { maxWidth: items.length <= 3 ? '420px' : '100%' }
          }
        >
          <div
            className="grid items-end gap-1.5 sm:gap-4"
            style={{
              gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
            }}
          >
            {items.map((item) => {
              const palette = PASTEL_PALETTE[item.habit.color];
              const hasLog = item.adherenceRate !== null && item.dueDays > 0;
              const clamped = hasLog ? Math.max(0, Math.min(100, item.adherenceRate ?? 0)) : 0;
              const targetPx =
                !hasLog || clamped === 0
                  ? 0
                  : Math.max(12, Math.round((clamped / 100) * barTrackHeight));
              const selected = activeId === item.habit.id;
              const isSoftened = activeId !== null && !selected;

              return (
                <button
                  key={item.habit.id}
                  type="button"
                  onClick={() =>
                    setActiveId((prev) => (prev === item.habit.id ? null : item.habit.id))
                  }
                  aria-pressed={selected}
                  title={
                    hasLog
                      ? `${item.habit.title}: ${clamped}% (${item.completedDays}/${item.dueDays})`
                      : `${item.habit.title}: ${t('غير مسجّل', 'Not logged')}`
                  }
                  className="group flex flex-col items-center justify-end focus:outline-none"
                >
                  <span
                    className={`mb-2 text-[10px] sm:text-[12px] font-semibold tabular-nums leading-none transition-colors duration-200 ${
                      isSoftened || !hasLog
                        ? 'text-[#C7C7CC] dark:text-[#48484A]'
                        : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                    }`}
                  >
                    {hasLog ? `${clamped}%` : '—'}
                  </span>
                  {/* Full-Height 100% Neutral Gray Tube */}
                  <div
                    className={`${tubeWidthClass} rounded-full overflow-hidden flex items-end bg-[#EFEFF1] dark:bg-white/[0.09] transition-opacity duration-200 ${
                      isSoftened ? 'opacity-40' : 'opacity-100'
                    }`}
                    style={{ height: barTrackHeight }}
                  >
                    {hasLog && clamped > 0 && (
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: targetPx }}
                        transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
                        className="w-full rounded-full transition-colors duration-200 group-hover:opacity-90"
                        style={{ backgroundColor: palette.swatchHex }}
                      />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Crisp Single-Row Habit Names */}
          <div
            className="mt-3.5 grid gap-1 sm:gap-4 text-center"
            style={{
              gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
            }}
          >
            {items.map((item) => {
              const isSoftened = activeId !== null && activeId !== item.habit.id;
              return (
                <button
                  key={item.habit.id}
                  type="button"
                  onClick={() =>
                    setActiveId((prev) => (prev === item.habit.id ? null : item.habit.id))
                  }
                  className="min-w-0 px-0.5 focus:outline-none"
                >
                  <p
                    className={`text-[10.5px] sm:text-[12px] font-semibold leading-tight truncate transition-colors duration-200 ${
                      isSoftened
                        ? 'text-[#C7C7CC] dark:text-[#48484A]'
                        : 'text-[#3A3A3C] dark:text-[#E5E5EA]'
                    }`}
                  >
                    {item.habit.title}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

interface MultiLineSeriesDef<K extends string> {
  key: K;
  label: string;
  fillHex: string;
  strokeHex: string;
  avg: number | null;
  count: number;
  shortChip: (val: number | null) => string;
  detailLevel: (val: number | null) => string;
}

interface MultiLinePoint<K extends string> {
  dateKey: string;
  label: string;
  values: Record<K, number | null>;
}

/**
 * Shared full-width Apple Health Multi-Line / Area Chart engine used by both
 * Overview ("ملخص الأداء") and Wellness ("المزاج والطاقة والتوتر"):
 * - Plots STRICTLY explicitly logged days (unlogged blank days are never included)
 * - Smooth monotone cubic Hermite splines (zero overshoot above 100% or below 0%)
 * - Interactive 3-column KPI selector, vertical مرتفع / متوسط / منخفض guide labels,
 *   floating date pill, and plain-Arabic daily interpretation readout with delta vs prev day
 * - Graceful 1-day fallback using slim capsules inside 100% neutral gray tubes
 */
function AppleMultiLineChart<K extends string>({
  series,
  points,
  ariaLabel,
  guideNote,
  isDark,
}: {
  series: Array<MultiLineSeriesDef<K>>;
  points: Array<MultiLinePoint<K>>;
  ariaLabel: string;
  guideNote: string;
  isDark: boolean;
}) {
  const { t } = useLocale();
  const uid = useId();
  const plotWrapRef = useRef<HTMLDivElement | null>(null);
  const [plotWidth, setPlotWidth] = useState<number>(600);
  const [focusedSeries, setFocusedSeries] = useState<K | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  // Build a continuous daily window containing all logged days AND unlogged gaps so the line never breaks
  const displayPoints = useMemo(() => {
    const loggedIndices: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      if (series.some((s) => points[i].values[s.key] !== null)) {
        loggedIndices.push(i);
      }
    }
    if (loggedIndices.length === 0) return [];
    if (points.length <= 14) return points;

    const firstLogged = loggedIndices[0];
    const lastLogged = loggedIndices[loggedIndices.length - 1];
    const startIdx = Math.max(0, firstLogged - 1);
    const endIdx =
      points.length - 1 - startIdx <= 45
        ? points.length - 1
        : Math.min(points.length - 1, lastLogged + 1);
    return points.slice(startIdx, endIdx + 1);
  }, [points, series]);

  const hasAnyData = useMemo(
    () => displayPoints.length > 0 || series.some((s) => s.count > 0 && s.avg !== null),
    [displayPoints.length, series]
  );

  // Use smooth continuous line chart whenever the timeline has 2+ days (only 1-day view uses capsules)
  const isLineMode = hasAnyData && displayPoints.length >= 2;

  useEffect(() => {
    setSelectedIdx(null);
  }, [points]);

  useEffect(() => {
    if (!isLineMode) return;
    const el = plotWrapRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 120) setPlotWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isLineMode]);

  const svgHeight = plotWidth < 460 ? 172 : 208;
  const padX = 12;
  const padTop = 34;
  const padBottom = 14;
  const innerW = Math.max(120, plotWidth - padX * 2);
  const innerH = Math.max(84, svgHeight - padTop - padBottom);
  const floorY = padTop + innerH;

  const primaryKey: K =
    focusedSeries ?? series.find((s) => s.avg !== null)?.key ?? series[0].key;

  const latestLoggedIdx = useMemo(() => {
    for (let i = displayPoints.length - 1; i >= 0; i -= 1) {
      if (series.some((s) => displayPoints[i].values[s.key] !== null)) return i;
    }
    return Math.max(0, displayPoints.length - 1);
  }, [displayPoints, series]);

  const activePointIdx =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < displayPoints.length
      ? selectedIdx
      : latestLoggedIdx;
  const activePoint = displayPoints[activePointIdx] ?? null;

  // Compare active day against the previous explicitly logged day for that series
  const getDeltaText = (key: K, currentVal: number | null): string | null => {
    if (currentVal === null || !isLineMode) return null;
    for (let i = activePointIdx - 1; i >= 0; i -= 1) {
      const prevVal = displayPoints[i]?.values[key];
      if (prevVal !== null && prevVal !== undefined) {
        const diff = currentVal - prevVal;
        if (Math.abs(diff) < 3) return t('مستقر عن السابق', 'steady vs prev');
        if (diff > 0) return t(`ارتفع +${diff}%`, `up +${diff}%`);
        return t(`انخفض ${diff}%`, `down ${diff}%`);
      }
    }
    return null;
  };

  const activeDateLabel = activePoint?.label ?? '';
  const activeAnchorX =
    displayPoints.length > 1
      ? padX + (activePointIdx / (displayPoints.length - 1)) * innerW
      : padX + innerW / 2;

  const pillHalfW = 42;
  const pillLeftPx = Math.max(pillHalfW + 2, Math.min(plotWidth - pillHalfW - 2, activeAnchorX));

  const startLabel = displayPoints[0]?.label ?? '';
  const midLabel =
    displayPoints.length > 2
      ? displayPoints[Math.floor(displayPoints.length / 2)]?.label ?? ''
      : '';
  const endLabel =
    displayPoints.length > 1 ? displayPoints[displayPoints.length - 1]?.label ?? '' : '';

  const orderedSeries = useMemo(() => {
    const rest = series.filter((s) => s.key !== primaryKey);
    const primary = series.find((s) => s.key === primaryKey);
    return primary ? [...rest, primary] : series;
  }, [primaryKey, series]);

  const visibleInsightSeries = focusedSeries
    ? series.filter((s) => s.key === focusedSeries)
    : series;

  return (
    <div className="w-full space-y-5 pt-1">
      {/* Single-Row 3-Column KPI Selector */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {series.map((s) => {
          const isSelected = focusedSeries === s.key;
          const isDimmed = focusedSeries !== null && !isSelected;
          const displayVal =
            selectedIdx !== null && activePoint ? activePoint.values[s.key] : s.avg;

          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setFocusedSeries((prev) => (prev === s.key ? null : s.key))}
              aria-pressed={isSelected}
              className={`rounded-2xl px-2.5 sm:px-3 py-2.5 text-start transition-all focus:outline-none ${
                isSelected
                  ? 'bg-[#EFEFF1] dark:bg-white/[0.11] ring-1 ring-black/[0.08] dark:ring-white/[0.15]'
                  : 'bg-[#F6F6F7] dark:bg-white/[0.05] hover:bg-[#EFEFF1] dark:hover:bg-white/[0.08]'
              } ${isDimmed ? 'opacity-45' : 'opacity-100'}`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: s.fillHex }}
                />
                <span className="text-[10.5px] sm:text-[12px] font-semibold text-[#6E6E73] dark:text-[#AEAEB2] truncate">
                  {s.label}
                </span>
              </div>
              <p className="mt-1 text-[19px] sm:text-[23px] font-bold tracking-[-0.025em] leading-none text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                {displayVal !== null ? `${displayVal}%` : '—'}
              </p>
              <p className="mt-1 text-[10px] sm:text-[11px] font-medium text-[#86868B] dark:text-[#98989D] truncate">
                {s.shortChip(displayVal)}
              </p>
            </button>
          );
        })}
      </div>

      {!hasAnyData ? (
        <div className="h-36 flex items-center justify-center text-xs sm:text-sm font-medium text-[#86868B]">
          {t('لا توجد بيانات مسجلة في هذه الفترة', 'No logged entries for this period')}
        </div>
      ) : !isLineMode ? (
        /* Slim 3-capsule chart inside 100% gray tubes for single-day view */
        <div className="space-y-4">
          <div className="pt-2 max-w-[460px] mx-auto w-full">
            <div className="grid grid-cols-3 gap-4 sm:gap-10 items-end">
              {series.map((s) => {
                const val = s.avg ?? 0;
                const targetPx =
                  s.avg === null || val === 0 ? 0 : Math.max(14, Math.round((val / 100) * 124));
                const isSoftened = focusedSeries !== null && focusedSeries !== s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setFocusedSeries((prev) => (prev === s.key ? null : s.key))}
                    className="flex flex-col items-center justify-end focus:outline-none"
                  >
                    <span className="mb-2 text-[11.5px] font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {s.avg !== null ? `${val}%` : '—'}
                    </span>
                    <div
                      className={`w-8 sm:w-10 rounded-full overflow-hidden flex items-end bg-[#EFEFF1] dark:bg-white/[0.09] transition-opacity ${
                        isSoftened ? 'opacity-40' : 'opacity-100'
                      }`}
                      style={{ height: 124 }}
                    >
                      {s.avg !== null && val > 0 && (
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: targetPx }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="w-full rounded-full"
                          style={{ backgroundColor: s.fillHex }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-10 text-center">
              {series.map((s) => (
                <div key={s.key} className="space-y-0.5 min-w-0">
                  <p className="text-[11px] sm:text-[12.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {s.label}
                  </p>
                  <p className="text-[10px] text-[#86868B] dark:text-[#98989D]">
                    {s.shortChip(s.avg)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Plain-Arabic Single-Day Summary */}
          <div className="rounded-2xl bg-[#F6F6F7] dark:bg-white/[0.05] px-4 py-3 space-y-1.5 text-[12px] text-[#3A3A3C] dark:text-[#E5E5EA]">
            {visibleInsightSeries.map((s) => (
              <div key={s.key} className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: s.fillHex }}
                />
                <span className="font-semibold text-[#1D1D1F] dark:text-white">{s.label}:</span>
                <span>{s.detailLevel(s.avg)}</span>
                {s.avg !== null && (
                  <span className="text-[#86868B] tabular-nums">({s.avg}%)</span>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Full-width Edge-to-Edge Continuous Monotone Line Chart (unlogged days rest flat on the floor) */
        <div className="w-full space-y-4">
          <div className="w-full flex items-stretch gap-2" dir="ltr">
            {/* Explicit High / Mid / Low vertical guide labels */}
            <div
              className="flex flex-col justify-between text-[10px] font-medium text-[#86868B] dark:text-[#98989D] shrink-0 text-right select-none"
              style={{ paddingTop: padTop - 6, paddingBottom: padBottom - 4 }}
            >
              <span>{t('مرتفع', 'High')}</span>
              <span>{t('متوسط', 'Mid')}</span>
              <span>{t('منخفض', 'Low')}</span>
            </div>

            <div className="flex-1 min-w-0 space-y-2">
              <div
                ref={plotWrapRef}
                className="relative w-full select-none"
                style={{ height: svgHeight }}
              >
                {/* Floating Crisp Date Pill above active/selected day */}
                {activeDateLabel && (
                  <div
                    className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-full bg-white dark:bg-[#2C2C2E] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#1D1D1F] dark:text-white shadow-[0_2px_10px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06] dark:ring-white/[0.12] whitespace-nowrap transition-[left] duration-150"
                    style={{ left: pillLeftPx }}
                  >
                    {activeDateLabel}
                  </div>
                )}

                <svg
                  width={plotWidth}
                  height={svgHeight}
                  viewBox={`0 0 ${plotWidth} ${svgHeight}`}
                  className="block w-full h-full overflow-visible"
                  role="img"
                  aria-label={ariaLabel}
                >
                  <defs>
                    {series.map((s) => (
                      <linearGradient
                        key={s.key}
                        id={`${uid}-${s.key}-area`}
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor={s.fillHex}
                          stopOpacity={isDark ? '0.26' : '0.24'}
                        />
                        <stop offset="100%" stopColor={s.fillHex} stopOpacity="0" />
                      </linearGradient>
                    ))}
                  </defs>

                  {/* 3 subtle horizontal reference lines aligned to مرتفع / متوسط / منخفض */}
                  {[0, 0.5, 1].map((ratio) => {
                    const y = padTop + ratio * innerH;
                    return (
                      <line
                        key={ratio}
                        x1={padX}
                        y1={y}
                        x2={plotWidth - padX}
                        y2={y}
                        stroke={
                          ratio === 1
                            ? isDark
                              ? 'rgba(255,255,255,0.12)'
                              : 'rgba(0,0,0,0.09)'
                            : isDark
                              ? 'rgba(255,255,255,0.08)'
                              : 'rgba(0,0,0,0.06)'
                        }
                        strokeWidth="1"
                        strokeDasharray={ratio === 1 ? undefined : '3 5'}
                      />
                    );
                  })}

                  {/* Vertical dashed guide at active/selected day */}
                  <line
                    x1={activeAnchorX}
                    y1={24}
                    x2={activeAnchorX}
                    y2={floorY}
                    stroke={isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.10)'}
                    strokeWidth="1"
                    strokeDasharray="2 4"
                  />

                  {/* Unbroken Monotone Curves — unlogged days rest smoothly touching the baseline floor */}
                  {orderedSeries.map((s) => {
                    const hasSeriesLogs = displayPoints.some((pt) => pt.values[s.key] !== null);
                    const coords = displayPoints.map((pt, idx) => {
                      const raw = pt.values[s.key];
                      const isLogged = raw !== null;
                      const x =
                        displayPoints.length === 1
                          ? padX + innerW / 2
                          : padX + (idx / (displayPoints.length - 1)) * innerW;
                      const clampedVal = isLogged ? Math.max(0, Math.min(100, raw)) : 0;
                      const y = isLogged ? floorY - (clampedVal / 100) * innerH : floorY;
                      return {
                        x,
                        y,
                        val: raw,
                        isLogged,
                        idx,
                        label: pt.label,
                        dateKey: pt.dateKey,
                      };
                    });

                    if (coords.length === 0) return null;
                    const isPrimary = s.key === primaryKey;
                    const isDimmed = focusedSeries !== null && focusedSeries !== s.key;
                    const showArea = isPrimary && !isDimmed && hasSeriesLogs;

                    const linePath = buildMonotoneCurvePath(coords);
                    const areaPath =
                      showArea && coords.length >= 2
                        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${floorY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${floorY.toFixed(1)} Z`
                        : '';

                    const activeDot = coords[activePointIdx] ?? null;
                    const loggedCoords = coords.filter((c) => c.isLogged);
                    const baseOpacity = isDimmed ? 0.16 : hasSeriesLogs ? 1 : 0.42;

                    return (
                      <g
                        key={s.key}
                        style={{
                          opacity: baseOpacity,
                          transition: 'opacity 180ms ease',
                        }}
                      >
                        {areaPath && <path d={areaPath} fill={`url(#${uid}-${s.key}-area)`} />}
                        {coords.length >= 2 && (
                          <path
                            d={linePath}
                            fill="none"
                            stroke={s.strokeHex}
                            strokeWidth={isPrimary ? 2.6 : 2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {isPrimary &&
                          loggedCoords.length <= 12 &&
                          loggedCoords.map((c) =>
                            activeDot && c.idx === activeDot.idx ? null : (
                              <circle
                                key={c.dateKey}
                                cx={c.x}
                                cy={c.y}
                                r={2.6}
                                fill={s.strokeHex}
                                stroke={isDark ? '#141416' : '#FFFFFF'}
                                strokeWidth="1.2"
                              />
                            )
                          )}
                        {activeDot && (
                          <g>
                            {isPrimary && activeDot.isLogged && (
                              <circle
                                cx={activeDot.x}
                                cy={activeDot.y}
                                r={9.5}
                                fill={s.fillHex}
                                fillOpacity={isDark ? 0.3 : 0.35}
                              />
                            )}
                            <circle
                              cx={activeDot.x}
                              cy={activeDot.y}
                              r={activeDot.isLogged ? (isPrimary ? 4.4 : 3.5) : 3}
                              fill={
                                activeDot.isLogged
                                  ? s.strokeHex
                                  : isDark
                                    ? '#141416'
                                    : '#FFFFFF'
                              }
                              stroke={
                                activeDot.isLogged
                                  ? isDark
                                    ? '#141416'
                                    : '#FFFFFF'
                                  : s.strokeHex
                              }
                              strokeWidth="1.8"
                            />
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Full-Width Interactive Hover/Tap Columns */}
                  {displayPoints.map((pt, idx) => {
                    const segW = innerW / Math.max(1, displayPoints.length);
                    const cx =
                      displayPoints.length === 1
                        ? padX + innerW / 2
                        : padX + (idx / (displayPoints.length - 1)) * innerW;
                    return (
                      <rect
                        key={pt.dateKey}
                        x={Math.max(0, cx - segW / 2)}
                        y={padTop - 8}
                        width={Math.max(18, segW)}
                        height={innerH + 20}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setSelectedIdx(idx)}
                        onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
                      />
                    );
                  })}
                </svg>
              </div>

              {/* Quiet Edge-to-Edge X-Axis Dates */}
              <div className="flex items-center justify-between px-1 text-[10.5px] font-medium text-[#86868B] dark:text-[#98989D] tabular-nums">
                <span>{startLabel}</span>
                {midLabel && <span>{midLabel}</span>}
                {endLabel && <span>{endLabel}</span>}
              </div>
            </div>
          </div>

          {/* Clear Plain-Language Day Interpretation Strip */}
          {activePoint && (
            <div className="rounded-2xl bg-[#F6F6F7] dark:bg-white/[0.05] px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="font-bold text-[#1D1D1F] dark:text-white">
                  {t(`قراءة يوم ${activeDateLabel}`, `Reading for ${activeDateLabel}`)}
                </span>
                <span className="text-[#86868B] dark:text-[#98989D]">
                  {t('اضغط أي نقطة بالرسم لتغيير اليوم', 'Tap any point to inspect a day')}
                </span>
              </div>

              <div className="space-y-1.5 text-[12px] text-[#3A3A3C] dark:text-[#E5E5EA]">
                {visibleInsightSeries.map((s) => {
                  const val = activePoint.values[s.key];
                  const delta = getDeltaText(s.key, val);
                  return (
                    <div key={s.key} className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: s.fillHex }}
                      />
                      <span className="font-semibold text-[#1D1D1F] dark:text-white">
                        {s.label}:
                      </span>
                      <span>{s.detailLevel(val)}</span>
                      {val !== null ? (
                        <span className="text-[#86868B] dark:text-[#98989D] tabular-nums">
                          ({val}%{delta ? ` · ${delta}` : ''})
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#86868B] dark:text-[#98989D]">
                          ({t('لا يُحسب في النسبة', 'excluded from avg')})
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="pt-1 border-t border-black/[0.05] dark:border-white/[0.07] text-[10.5px] text-[#86868B] dark:text-[#98989D]">
                {guideNote}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type OverviewKey = 'positive' | 'negative' | 'mood';

/**
 * Full-width Apple Health Multi-Line Chart for Overview ("ملخص الأداء"):
 * - Same exact design & interaction language as WellnessMultiLineChart
 * - Fresh Spring Palette: Positive (#BCDF45), Negative (#FA757A), Mood (#FFF653 / stroke #DFCE00)
 * - Plots strictly explicitly logged days (unlogged days are excluded)
 */
export const OverviewMultiLineChart: React.FC<{
  points: OverviewTrendPoint[];
  positiveAvg: number | null;
  negativeAvg: number | null;
  moodAvg: number | null;
  positiveCount: number;
  negativeCount: number;
  moodCount: number;
  isDark: boolean;
}> = ({
  points,
  positiveAvg,
  negativeAvg,
  moodAvg,
  positiveCount,
  negativeCount,
  moodCount,
  isDark,
}) => {
  const { t } = useLocale();

  const series = useMemo<Array<MultiLineSeriesDef<OverviewKey>>>(
    () => [
      {
        key: 'positive',
        label: t('العادات الإيجابية', 'Positive Habits'),
        fillHex: '#BCDF45',
        strokeHex: isDark ? '#BCDF45' : '#9CC220',
        avg: positiveAvg,
        count: positiveCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 80) return t('ممتاز', 'Great');
          if (val >= 60) return t('جيد', 'Good');
          if (val >= 40) return t('متوسط', 'Fair');
          return t('منخفض', 'Low');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 85) return t('التزام ممتاز ومرتفع', 'Strong & high');
          if (val >= 65) return t('التزام جيد ومستقر', 'Good & steady');
          if (val >= 45) return t('التزام متوسط', 'Moderate');
          return t('التزام منخفض', 'Low');
        },
      },
      {
        key: 'negative',
        label: t('العادات السلبية', 'Negative Habits'),
        fillHex: '#FA757A',
        strokeHex: isDark ? '#FA757A' : '#E85359',
        avg: negativeAvg,
        count: negativeCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 80) return t('ممتاز', 'Great');
          if (val >= 60) return t('جيد', 'Good');
          if (val >= 40) return t('متوسط', 'Fair');
          return t('منخفض', 'Low');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 85) return t('نسبة مرتفعة', 'High rate');
          if (val >= 65) return t('نسبة جيدة', 'Good rate');
          if (val >= 45) return t('نسبة متوسطة', 'Moderate rate');
          return t('نسبة منخفضة', 'Low rate');
        },
      },
      {
        key: 'mood',
        label: t('المزاج', 'Mood'),
        fillHex: '#FFF653',
        strokeHex: isDark ? '#FFF653' : '#DFCE00',
        avg: moodAvg,
        count: moodCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 80) return t('مرتفع', 'High');
          if (val >= 55) return t('جيد', 'Good');
          if (val >= 35) return t('متوسط', 'Fair');
          return t('منخفض', 'Low');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 85) return t('مشرق ومرتفع', 'Bright & high');
          if (val >= 65) return t('جيد ومستقر', 'Good & steady');
          if (val >= 45) return t('متوسط', 'Fair');
          return t('منخفض ومتعب', 'Low');
        },
      },
    ],
    [isDark, moodAvg, moodCount, negativeAvg, negativeCount, positiveAvg, positiveCount, t]
  );

  const normalizedPoints = useMemo<Array<MultiLinePoint<OverviewKey>>>(
    () =>
      points.map((p) => ({
        dateKey: p.dateKey,
        label: p.label,
        values: {
          positive: p.positive,
          negative: p.negative,
          mood: p.mood,
        },
      })),
    [points]
  );

  return (
    <AppleMultiLineChart
      series={series}
      points={normalizedPoints}
      ariaLabel={t('مخطط ملخص الأداء', 'Performance overview chart')}
      guideNote={t(
        'تُحسب جميع النسب على كامل أيام الفترة المختارة (الشهر أو السنة) حتى تعكس الانتظام الحقيقي.',
        'All averages are calculated across the full selected period (month or year) to reflect true consistency.'
      )}
      isDark={isDark}
    />
  );
};

type WellnessKey = 'mood' | 'energy' | 'stress';

/**
 * Full-width edge-to-edge Apple Health Multi-Line Chart for Mood, Energy & Stress:
 * - Fresh Spring Palette: Mood (#FFF653 / stroke #DFCE00), Energy (#BCDF45), Stress (#F86C0D)
 * - Plots strictly explicitly logged days (unlogged days are excluded)
 */
export const WellnessMultiLineChart: React.FC<{
  points: WellnessTrendPoint[];
  moodAvg: number | null;
  energyAvg: number | null;
  stressAvg: number | null;
  moodCount: number;
  energyCount: number;
  stressCount: number;
  isDark: boolean;
}> = ({ points, moodAvg, energyAvg, stressAvg, moodCount, energyCount, stressCount, isDark }) => {
  const { t } = useLocale();

  const series = useMemo<Array<MultiLineSeriesDef<WellnessKey>>>(
    () => [
      {
        key: 'mood',
        label: t('المزاج', 'Mood'),
        fillHex: '#FFF653',
        strokeHex: isDark ? '#FFF653' : '#DFCE00',
        avg: moodAvg,
        count: moodCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 80) return t('مرتفع', 'High');
          if (val >= 55) return t('جيد', 'Good');
          if (val >= 35) return t('متوسط', 'Fair');
          return t('منخفض', 'Low');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 85) return t('مشرق ومرتفع', 'Bright & high');
          if (val >= 65) return t('جيد ومستقر', 'Good & steady');
          if (val >= 45) return t('متوسط', 'Fair');
          return t('منخفض ومتعب', 'Low');
        },
      },
      {
        key: 'energy',
        label: t('الطاقة', 'Energy'),
        fillHex: '#BCDF45',
        strokeHex: isDark ? '#BCDF45' : '#9CC220',
        avg: energyAvg,
        count: energyCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 75) return t('عالية', 'High');
          if (val >= 45) return t('متوسطة', 'Medium');
          return t('منخفضة', 'Low');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 75) return t('طاقة عالية', 'High energy');
          if (val >= 45) return t('طاقة متوسطة', 'Moderate');
          return t('طاقة منخفضة', 'Low energy');
        },
      },
      {
        key: 'stress',
        label: t('التوتر', 'Stress'),
        fillHex: '#F86C0D',
        strokeHex: '#F86C0D',
        avg: stressAvg,
        count: stressCount,
        shortChip: (val) => {
          if (val === null) return '—';
          if (val >= 70) return t('مرتفع', 'High');
          if (val >= 40) return t('متوسط', 'Moderate');
          return t('هادئ', 'Calm');
        },
        detailLevel: (val) => {
          if (val === null) return t('غير مسجّل', 'Not logged');
          if (val >= 70) return t('توتر مرتفع', 'High stress');
          if (val >= 40) return t('توتر متوسط', 'Moderate');
          return t('منخفض وهادئ', 'Low & calm');
        },
      },
    ],
    [energyAvg, energyCount, isDark, moodAvg, moodCount, stressAvg, stressCount, t]
  );

  const normalizedPoints = useMemo<Array<MultiLinePoint<WellnessKey>>>(
    () =>
      points.map((p) => ({
        dateKey: p.dateKey,
        label: p.label,
        values: {
          mood: p.mood,
          energy: p.energy,
          stress: p.stress,
        },
      })),
    [points]
  );

  return (
    <AppleMultiLineChart
      series={series}
      points={normalizedPoints}
      ariaLabel={t('مخطط المزاج والطاقة والتوتر', 'Mood, energy and stress chart')}
      guideNote={t(
        'تُحسب متوسطات المزاج والطاقة والتوتر على كامل أيام الفترة المختارة (الشهر أو السنة)؛ ارتفاع المزاج والطاقة أفضل، وانخفاض التوتر يعني هدوءًا أكبر.',
        'Mood, energy, and stress averages are calculated across the full selected period (month or year); higher mood & energy are better, lower stress is calmer.'
      )}
      isDark={isDark}
    />
  );
};

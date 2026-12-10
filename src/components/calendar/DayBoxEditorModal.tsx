import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Check,
  Eraser,
  Highlighter,
  Minus,
  Palette,
  PenLine,
  Plus,
  Smile,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import { useTheme } from '../../contexts/ThemeContext';
import {
  appendNormalizedPoint,
  createEmptyDayPlan,
  createId,
  DEFAULT_FONT_SIZE,
  DEFAULT_STICKER_SIZE,
  FIXED_HIGHLIGHTER_WIDTH,
  FIXED_PEN_WIDTH,
  getNextStickerSlot,
  getSwatchHarmony,
  hasDayPlanContent,
  MAX_FONT_SIZE,
  MAX_STICKER_SIZE,
  MAX_STICKERS_PER_DAY,
  MIN_FONT_SIZE,
  MIN_STICKER_SIZE,
  resolveStickerEmoji,
  SPRING_SWATCHES,
  strokeToSvgPath,
  type CalendarDayPlan,
  type CalendarStickerItem,
  type CalendarStroke,
} from '../../lib/calendarPlannerStorage';
import { formatArabicFullDate } from '../../lib/dateUtils';
import {
  formatHijriFullDate,
  getHijriParts,
  type CalendarDisplayMode,
} from '../../lib/hijriCalendar';
import { IOS_EMOJI_CATEGORIES } from '../../lib/iosEmojis';

type EditorTab = 'write' | 'color' | 'draw' | 'stickers';

interface DayBoxEditorModalProps {
  dateKey: string | null;
  mode: CalendarDisplayMode;
  plan: CalendarDayPlan | undefined;
  initialTab?: EditorTab;
  onChange: (dateKey: string, nextPlan: CalendarDayPlan) => void;
  onClear: (dateKey: string) => void;
  onClose: () => void;
}

export const DayBoxEditorModal: React.FC<DayBoxEditorModalProps> = ({
  dateKey,
  mode,
  plan,
  initialTab = 'write',
  onChange,
  onClear,
  onClose,
}) => {
  const { locale, isRtl, t } = useLocale();
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<EditorTab>(initialTab);
  const [drawTool, setDrawTool] = useState<'highlighter' | 'pen'>('highlighter');
  const [drawColor, setDrawColor] = useState<string>('#FFF653');
  const [activeStroke, setActiveStroke] = useState<CalendarStroke | null>(null);

  const [emojiCategoryId, setEmojiCategoryId] = useState<string>('popular');
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [customEmojiInput, setCustomEmojiInput] = useState('');

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const activeStrokeRef = useRef<CalendarStroke | null>(null);
  const draggingStickerRef = useRef<{ pointerId: number; stickerId: string } | null>(null);

  useEffect(() => {
    if (dateKey) {
      setActiveTab(initialTab);
      activeStrokeRef.current = null;
      setActiveStroke(null);
      activePointerIdRef.current = null;
      draggingStickerRef.current = null;
      setSelectedStickerId(null);
      setCustomEmojiInput('');
    }
  }, [dateKey, initialTab]);

  useEffect(() => {
    if (!dateKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dateKey, onClose]);

  const currentPlan: CalendarDayPlan = plan ?? createEmptyDayPlan();
  const hasContent = hasDayPlanContent(plan);
  const fontSize = currentPlan.fontSize ?? DEFAULT_FONT_SIZE;
  const harmony = getSwatchHarmony(currentPlan.boxTint);

  const selectedSticker =
    selectedStickerId
      ? currentPlan.stickers.find((s) => s.id === selectedStickerId) ?? null
      : null;

  const commit = (patch: Partial<CalendarDayPlan>) => {
    if (!dateKey) return;
    onChange(dateKey, {
      ...currentPlan,
      ...patch,
      updatedAt: Date.now(),
    });
  };

  const getNormalizedCoords = (clientX: number, clientY: number): [number, number] | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return [
      Math.min(0.86, Math.max(0.14, (clientX - rect.left) / rect.width)),
      Math.min(0.86, Math.max(0.18, (clientY - rect.top) / rect.height)),
    ];
  };

  // Freehand Drawing (single delicate thin fixed width)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTab !== 'draw' || !dateKey) {
      // Tapping empty box surface deselects active sticker
      if (e.target === e.currentTarget) {
        setSelectedStickerId(null);
      }
      return;
    }
    e.preventDefault();
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke: CalendarStroke = {
      id: createId('stk'),
      tool: drawTool,
      color: drawColor,
      width: drawTool === 'highlighter' ? FIXED_HIGHLIGHTER_WIDTH : FIXED_PEN_WIDTH,
      opacity: drawTool === 'highlighter' ? (isDark ? 0.54 : 0.62) : 0.92,
      points: appendNormalizedPoint([], nx, ny, 0),
    };
    activeStrokeRef.current = stroke;
    setActiveStroke(stroke);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Handle sticker drag anywhere inside canvas
    const dragSt = draggingStickerRef.current;
    if (dragSt && dragSt.pointerId === e.pointerId) {
      const coords = getNormalizedCoords(e.clientX, e.clientY);
      if (!coords) return;
      const nextStickers = currentPlan.stickers.map((item) =>
        item.id === dragSt.stickerId
          ? {
              ...item,
              x: Math.round(coords[0] * 1000) / 1000,
              y: Math.round(coords[1] * 1000) / 1000,
            }
          : item
      );
      commit({ stickers: nextStickers });
      return;
    }

    if (activeTab !== 'draw' || activePointerIdRef.current !== e.pointerId) return;
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;

    const prev = activeStrokeRef.current;
    if (!prev) return;
    const nextPoints = appendNormalizedPoint(prev.points, nx, ny, 0.009);
    if (nextPoints === prev.points) return;
    const nextStroke = { ...prev, points: nextPoints };
    activeStrokeRef.current = nextStroke;
    setActiveStroke(nextStroke);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingStickerRef.current?.pointerId === e.pointerId) {
      draggingStickerRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }

    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setActiveStroke(null);
    if (finished && finished.points.length > 0) {
      commit({ strokes: [...currentPlan.strokes, finished] });
    }
  };

  const handleStickerPointerDown = (
    stickerId: string,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (activeTab === 'draw') return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedStickerId(stickerId);
    draggingStickerRef.current = { pointerId: e.pointerId, stickerId };
    canvasRef.current?.setPointerCapture(e.pointerId);
  };

  const handleAddEmojiSticker = (emoji: string) => {
    const trimmed = emoji.trim();
    if (!trimmed || currentPlan.stickers.length >= MAX_STICKERS_PER_DAY) return;
    const slot = getNextStickerSlot(currentPlan.stickers.length);
    const created: CalendarStickerItem = {
      id: createId('st'),
      emoji: trimmed,
      size: DEFAULT_STICKER_SIZE,
      x: slot[0],
      y: slot[1],
    };
    commit({ stickers: [...currentPlan.stickers, created] });
    setSelectedStickerId(created.id);
  };

  const handleCustomEmojiChange = (value: string) => {
    setCustomEmojiInput(value);
    const trimmed = value.trim();
    if (!trimmed) return;
    // Extract first grapheme / emoji cleanly if supported
    let firstGrapheme = trimmed;
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      const iter = seg.segment(trimmed)[Symbol.iterator]();
      const first = iter.next();
      if (!first.done && first.value) {
        firstGrapheme = first.value.segment;
      }
    }
    handleAddEmojiSticker(firstGrapheme);
    setCustomEmojiInput('');
  };

  const handleResizeSelectedSticker = (nextSize: number) => {
    if (!selectedStickerId) return;
    const clamped = Math.min(MAX_STICKER_SIZE, Math.max(MIN_STICKER_SIZE, nextSize));
    commit({
      stickers: currentPlan.stickers.map((s) =>
        s.id === selectedStickerId ? { ...s, size: clamped } : s
      ),
    });
  };

  const handleDeleteSelectedSticker = () => {
    if (!selectedStickerId) return;
    commit({
      stickers: currentPlan.stickers.filter((s) => s.id !== selectedStickerId),
    });
    setSelectedStickerId(null);
  };

  const handleUndoStroke = () => {
    if (currentPlan.strokes.length === 0) return;
    commit({ strokes: currentPlan.strokes.slice(0, -1) });
  };

  const handleClearStrokes = () => {
    if (currentPlan.strokes.length === 0) return;
    commit({ strokes: [] });
  };

  const hijriParts = dateKey ? getHijriParts(dateKey) : null;
  const gregorianDay = dateKey ? String(Number(dateKey.slice(8, 10))).padStart(2, '0') : '';
  const hijriDay = hijriParts ? String(hijriParts.day).padStart(2, '0') : '';
  const allStrokes = activeStroke
    ? [...currentPlan.strokes, activeStroke]
    : currentPlan.strokes;

  const tabs: Array<{
    key: EditorTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'write', label: t('كتابة', 'Write'), icon: Type },
    { key: 'color', label: t('تلوين', 'Color'), icon: Palette },
    { key: 'draw', label: t('رسم', 'Draw'), icon: Highlighter },
    { key: 'stickers', label: t('ملصقات', 'Stickers'), icon: Smile },
  ];

  const inkSwatches = [
    ...SPRING_SWATCHES,
    ...(drawTool === 'pen'
      ? [
          { hex: '#141416', labelAr: 'أسود', labelEn: 'Black' },
          { hex: '#FFFFFF', labelAr: 'أبيض', labelEn: 'White' },
        ]
      : []),
  ];

  const activeCategory =
    IOS_EMOJI_CATEGORIES.find((c) => c.id === emojiCategoryId) ?? IOS_EMOJI_CATEGORIES[0];

  // Crisp luminous white shades in Light Mode, sleek dark graphite in Dark Mode
  const modalSurfaceClass = isDark
    ? 'bg-[#161618] text-white ring-1 ring-white/10 shadow-[0_24px_64px_rgba(0,0,0,0.65)]'
    : 'bg-white text-neutral-900 ring-1 ring-black/[0.04] shadow-[0_24px_64px_rgba(15,23,42,0.12)]';

  const softPillTrackClass = isDark
    ? 'bg-[#202024]'
    : 'bg-[#F5F5F5]';

  const softCardClass = isDark
    ? 'bg-[#1E1E22] ring-1 ring-white/[0.06]'
    : 'bg-[#FAFAFA] ring-1 ring-black/[0.04]';

  const boxCanvasBg = harmony
    ? isDark
      ? harmony.boxBgDark
      : harmony.boxBgLight
    : isDark
      ? '#1B1B1F'
      : '#FFFFFF';

  const dayNumberStyle: React.CSSProperties | undefined = harmony
    ? {
        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : harmony.badgeBgLight,
        color: isDark ? harmony.dayInkDark : harmony.dayInkLight,
      }
    : undefined;

  const secondaryDateColor = harmony
    ? isDark
      ? harmony.dayInkDark
      : harmony.dayInkLight
    : undefined;

  const bodyTextColor = harmony
    ? isDark
      ? '#F4F4F5'
      : harmony.textInkLight
    : undefined;

  // Proportional scale for compact live preview canvas
  const previewFontPx = Math.round(fontSize * 1.12 * 10) / 10;

  return (
    <AnimatePresence>
      {dateKey && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/28 backdrop-blur-[5px] p-2.5 sm:p-5 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <motion.div
            dir={isRtl ? 'rtl' : 'ltr'}
            initial={{ y: 24, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 20, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 440, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t('تعديل صندوق اليوم', 'Edit day box')}
            className={`w-full max-w-[390px] sm:max-w-[430px] lg:max-w-[590px] max-h-[76dvh] sm:max-h-[74dvh] lg:max-h-[70dvh] flex flex-col rounded-[1.75rem] overflow-hidden ${modalSurfaceClass}`}
          >
            {/* Subtle Mobile Sheet Handle */}
            <div className="sm:hidden flex justify-center pt-2 pb-0.5">
              <span
                className={`h-1 w-8 rounded-full ${
                  isDark ? 'bg-white/20' : 'bg-neutral-200'
                }`}
              />
            </div>

            {/* Clean Compact Header */}
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-2 sm:pt-4 pb-2 shrink-0">
              <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] sm:text-xs font-extrabold tracking-tight truncate ${
                    harmony
                      ? ''
                      : isDark
                        ? 'bg-white/10 text-white'
                        : 'bg-[#F6F6F6] text-neutral-900'
                  }`}
                  style={
                    harmony
                      ? {
                          backgroundColor: isDark
                            ? harmony.boxBgDark
                            : harmony.boxBgLight,
                          color: isDark ? harmony.dayInkDark : harmony.dayInkLight,
                        }
                      : undefined
                  }
                >
                  {mode === 'hijri'
                    ? formatHijriFullDate(dateKey, locale)
                    : formatArabicFullDate(dateKey, locale)}
                </span>
                {mode === 'both' && (
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10.5px] font-bold truncate ${
                      isDark
                        ? 'bg-white/[0.05] text-neutral-300'
                        : 'bg-[#FAFAFA] text-neutral-500'
                    }`}
                  >
                    {formatHijriFullDate(dateKey, locale)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {hasContent && (
                  <button
                    type="button"
                    onClick={() => {
                      onClear(dateKey);
                      setSelectedStickerId(null);
                    }}
                    title={t('مسح اليوم', 'Clear day')}
                    aria-label={t('مسح اليوم', 'Clear day')}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 ${
                      isDark
                        ? 'bg-white/[0.06] text-rose-400 hover:bg-rose-500/15'
                        : 'bg-[#FAFAFA] text-rose-500 hover:bg-rose-50'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t('إغلاق', 'Close')}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 ${
                    isDark
                      ? 'bg-white/[0.08] text-white hover:bg-white/15'
                      : 'bg-[#F5F5F5] text-neutral-700 hover:bg-neutral-200/70'
                  }`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body — Single compact stack on Mobile/iPad Portrait, side-by-side 2-col popover on iPad Landscape & Mac */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-2 flex flex-col lg:flex-row lg:items-start gap-3 sm:gap-4">
              {/* Live Interactive Day Box Preview / Draw & Drag Canvas */}
              <div className="space-y-2 shrink-0 lg:w-[184px] flex flex-col items-center">
                <div
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  style={{
                    backgroundColor: boxCanvasBg,
                    touchAction: activeTab === 'draw' ? 'none' : 'manipulation',
                  }}
                  className={`relative w-[138px] sm:w-[158px] lg:w-[178px] aspect-square mx-auto rounded-[1.25rem] overflow-hidden select-none flex flex-col justify-between p-2.5 sm:p-3 transition-all ${
                    activeTab === 'draw'
                      ? isDark
                        ? 'cursor-crosshair ring-2 ring-white/40 shadow-inner'
                        : 'cursor-crosshair ring-2 ring-neutral-900/20 shadow-[0_6px_20px_rgba(0,0,0,0.06)]'
                      : isDark
                        ? 'ring-1 ring-white/10 shadow-[0_4px_16px_rgba(0,0,0,0.3)]'
                        : 'ring-1 ring-black/[0.06] shadow-[0_4px_18px_rgba(0,0,0,0.04)]'
                  }`}
                >
                  {/* Freehand SVG Layer (1:1 aspect ratio so strokes never distort) */}
                  {allStrokes.length > 0 && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="xMidYMid meet"
                      aria-hidden="true"
                      className={`absolute inset-0 h-full w-full pointer-events-none z-10 ${
                        isDark ? '' : 'mix-blend-multiply'
                      }`}
                    >
                      {allStrokes.map((stroke) => (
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

                  {/* Top Corner Date Numbers with automatic tonal dark ink */}
                  <div className="relative z-20 flex items-center justify-between gap-2 pointer-events-none">
                    <span
                      className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-2 text-xs font-extrabold tabular-nums transition-colors ${
                        harmony
                          ? ''
                          : isDark
                            ? 'text-white bg-white/10'
                            : 'text-neutral-900 bg-[#F5F5F5]'
                      }`}
                      style={dayNumberStyle}
                    >
                      {mode === 'hijri' ? hijriDay : gregorianDay}
                    </span>

                    {mode === 'both' && (
                      <span
                        className="text-[11px] font-bold tabular-nums opacity-75"
                        style={
                          secondaryDateColor ? { color: secondaryDateColor } : undefined
                        }
                      >
                        {hijriDay}{' '}
                        {locale === 'en' ? hijriParts?.monthNameEn : hijriParts?.monthNameAr}
                      </span>
                    )}
                  </div>

                  {/* Center Note Display (scales strictly with user fontSize, default 8) */}
                  <div className="relative z-20 flex-1 flex items-center justify-center px-3 py-1 overflow-hidden pointer-events-none">
                    {currentPlan.text.trim() ? (
                      <p
                        className="text-center font-medium leading-snug whitespace-pre-wrap break-words max-h-full overflow-hidden"
                        style={{
                          fontSize: `${previewFontPx}px`,
                          color: bodyTextColor,
                        }}
                      >
                        {currentPlan.text}
                      </p>
                    ) : (
                      <span
                        className={`text-xs ${
                          isDark ? 'text-white/30' : 'text-neutral-300'
                        }`}
                      >
                        {activeTab === 'draw'
                          ? t('ارسم أو حدّد هنا...', 'Draw or highlight here...')
                          : t('مساحة يومك...', 'Your day box...')}
                      </span>
                    )}
                  </div>

                  {/* Free-placed Draggable & Resizable Emoji Stickers */}
                  {currentPlan.stickers.map((item, idx) => {
                    const emoji = resolveStickerEmoji(item);
                    const slot = getNextStickerSlot(idx);
                    const xPct = (item.x ?? slot[0]) * 100;
                    const yPct = (item.y ?? slot[1]) * 100;
                    const isSelected = selectedStickerId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onPointerDown={(e) => handleStickerPointerDown(item.id, e)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (activeTab !== 'draw') setSelectedStickerId(item.id);
                        }}
                        title={t('اسحب للتحريك أو غيّر الحجم', 'Drag to move or resize')}
                        style={{
                          left: `${xPct}%`,
                          top: `${yPct}%`,
                          fontSize: `${Math.max(10, Math.round(item.size * 0.78))}px`,
                          transform: 'translate(-50%, -50%)',
                          touchAction: 'none',
                        }}
                        className={`absolute z-30 leading-none select-none rounded-full p-1 transition-shadow ${
                          activeTab === 'draw'
                            ? 'pointer-events-none'
                            : 'cursor-grab active:cursor-grabbing'
                        } ${
                          isSelected
                            ? isDark
                              ? 'ring-2 ring-white bg-white/15 shadow-md'
                              : 'ring-2 ring-neutral-900/75 bg-white/80 shadow-md'
                            : 'hover:scale-110'
                        }`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>

                {/* Live Floating Sticker Size & Delete Pill */}
                {selectedSticker && (
                  <div
                    className={`w-full max-w-[260px] lg:max-w-full flex items-center gap-1.5 rounded-full px-2.5 py-1 ${softCardClass}`}
                  >
                    <span className="text-sm leading-none shrink-0">
                      {resolveStickerEmoji(selectedSticker)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleResizeSelectedSticker(selectedSticker.size - 3)
                      }
                      aria-label={t('تصغير الملصق', 'Shrink sticker')}
                      className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 ${
                        isDark
                          ? 'bg-white/10 text-white'
                          : 'bg-white text-neutral-700 shadow-2xs'
                      }`}
                    >
                      <Minus className="h-2.5 w-2.5" />
                    </button>
                    <input
                      type="range"
                      min={MIN_STICKER_SIZE}
                      max={MAX_STICKER_SIZE}
                      step={1}
                      value={selectedSticker.size}
                      onChange={(e) =>
                        handleResizeSelectedSticker(Number(e.target.value))
                      }
                      aria-label={t('حجم الملصق', 'Sticker size')}
                      className="flex-1 min-w-0 accent-neutral-900 dark:accent-white cursor-pointer h-1.5"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handleResizeSelectedSticker(selectedSticker.size + 3)
                      }
                      aria-label={t('تكبير الملصق', 'Enlarge sticker')}
                      className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 ${
                        isDark
                          ? 'bg-white/10 text-white'
                          : 'bg-white text-neutral-700 shadow-2xs'
                      }`}
                    >
                      <Plus className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteSelectedSticker}
                      aria-label={t('حذف الملصق', 'Delete sticker')}
                      className={`h-6 w-6 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 ${
                        isDark
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-rose-50 text-rose-500'
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>

              {/* Right / Bottom Compact Controls Column */}
              <div className="flex-1 min-w-0 space-y-2.5">
              {/* Clean Floating White Segmented Studio Tabs */}
              <div className={`relative grid grid-cols-4 p-1 rounded-full ${softPillTrackClass}`}>
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`relative inline-flex items-center justify-center rounded-full py-1.5 px-1 text-[11px] font-bold transition-colors duration-200 whitespace-nowrap ${
                        active
                          ? 'text-neutral-900'
                          : isDark
                            ? 'text-neutral-400 hover:text-white'
                            : 'text-neutral-500 hover:text-neutral-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="daybox-editor-tab-thumb"
                          transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
                          aria-hidden="true"
                          className={`absolute inset-0 z-0 rounded-full bg-white ${
                            isDark ? 'shadow-xs' : 'shadow-[0_2px_6px_rgba(0,0,0,0.07)]'
                          }`}
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1 min-w-0">
                        <Icon className="h-3 w-3 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Write & Font Size Control (Default 8, NO note style pills!) */}
              {activeTab === 'write' && (
                <div className="space-y-2.5">
                  <textarea
                    value={currentPlan.text}
                    onChange={(e) => commit({ text: e.target.value })}
                    rows={2}
                    maxLength={180}
                    placeholder={t(
                      'اكتب خطتك أو موعدك لهذا اليوم...',
                      'Write your note or plan for this day...'
                    )}
                    className={`w-full min-w-0 rounded-2xl p-3 text-xs sm:text-sm resize-none leading-relaxed outline-none focus:outline-none focus-visible:outline-none transition ${
                      isDark
                        ? 'bg-[#1F1F23] text-white placeholder:text-neutral-500 ring-1 ring-white/[0.08] focus:ring-white/25'
                        : 'bg-[#FAFAFA] text-neutral-900 placeholder:text-neutral-400 ring-1 ring-black/[0.05] focus:bg-white focus:ring-neutral-900/20'
                    }`}
                  />

                  {/* Font Size Slider + Stepper (Default 8) */}
                  <div
                    className={`flex items-center gap-2 rounded-full px-3 py-1.5 ${softCardClass}`}
                  >
                    <span
                      className={`text-xs font-bold whitespace-nowrap ${
                        isDark ? 'text-neutral-300' : 'text-neutral-600'
                      }`}
                    >
                      {t('حجم الخط', 'Font size')}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        commit({ fontSize: Math.max(MIN_FONT_SIZE, fontSize - 1) })
                      }
                      disabled={fontSize <= MIN_FONT_SIZE}
                      aria-label={t('تصغير الخط', 'Decrease font size')}
                      className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 disabled:opacity-35 ${
                        isDark
                          ? 'bg-white/10 text-white'
                          : 'bg-white text-neutral-800 shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                      }`}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>

                    <input
                      type="range"
                      min={MIN_FONT_SIZE}
                      max={MAX_FONT_SIZE}
                      step={1}
                      value={fontSize}
                      onChange={(e) => commit({ fontSize: Number(e.target.value) })}
                      aria-label={t('حجم الخط', 'Font size')}
                      className="flex-1 accent-neutral-900 dark:accent-white cursor-pointer h-1.5"
                    />

                    <button
                      type="button"
                      onClick={() =>
                        commit({ fontSize: Math.min(MAX_FONT_SIZE, fontSize + 1) })
                      }
                      disabled={fontSize >= MAX_FONT_SIZE}
                      aria-label={t('تكبير الخط', 'Increase font size')}
                      className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 disabled:opacity-35 ${
                        isDark
                          ? 'bg-white/10 text-white'
                          : 'bg-white text-neutral-800 shadow-[0_1px_4px_rgba(0,0,0,0.08)]'
                      }`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>

                    <span
                      className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums ${
                        isDark
                          ? 'bg-white/12 text-white'
                          : 'bg-white text-neutral-900 shadow-[0_1px_4px_rgba(0,0,0,0.06)]'
                      }`}
                    >
                      {fontSize}
                    </span>
                  </div>
                </div>
              )}

              {/* Tab 2: Clean Flat Solid Color Swatches (auto-tints box + matching dark day number) */}
              {activeTab === 'color' && (
                <div className={`rounded-2xl p-3 space-y-2.5 ${softCardClass}`}>
                  <div className="grid grid-cols-6 gap-2 justify-items-center">
                    <button
                      type="button"
                      onClick={() => commit({ boxTint: undefined, badgeColor: undefined })}
                      title={t('أبيض بدون لون', 'Clear color')}
                      aria-label={t('أبيض بدون لون', 'Clear color')}
                      className={`h-8 w-8 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                        isDark
                          ? 'bg-[#28282D] text-neutral-400'
                          : 'bg-white text-neutral-400 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)]'
                      } ${
                        !currentPlan.boxTint
                          ? 'scale-105 shadow-[0_0_0_2px_var(--bg-surface),0_0_0_3.5px_currentColor]'
                          : 'hover:scale-105'
                      }`}
                    >
                      <Ban className="h-3.5 w-3.5" />
                    </button>

                    {SPRING_SWATCHES.map((swatch) => {
                      const selected =
                        currentPlan.boxTint?.toUpperCase() === swatch.hex.toUpperCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() =>
                            commit({ boxTint: swatch.hex, badgeColor: undefined })
                          }
                          title={locale === 'en' ? swatch.labelEn : swatch.labelAr}
                          aria-label={locale === 'en' ? swatch.labelEn : swatch.labelAr}
                          style={{
                            backgroundColor: swatch.hex,
                            boxShadow: selected
                              ? `0 3px 10px ${swatch.hex}66`
                              : 'inset 0 0 0 1px rgba(0,0,0,0.04)',
                          }}
                          className={`h-8 w-8 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                            selected ? 'scale-110' : 'hover:scale-105'
                          }`}
                        >
                          {selected && (
                            <Check
                              className="h-3.5 w-3.5 stroke-[2.8]"
                              style={{ color: swatch.dayInkLight }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 3: Fine Fixed-Width Highlighter & Pen (NO thickness options!) */}
              {activeTab === 'draw' && (
                <div className={`rounded-2xl p-3 space-y-2.5 ${softCardClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`inline-flex items-center gap-1 p-1 rounded-full ${
                        isDark ? 'bg-[#161618]' : 'bg-white shadow-[0_1px_4px_rgba(0,0,0,0.05)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDrawTool('highlighter');
                          if (drawColor === '#141416' || drawColor === '#FFFFFF') {
                            setDrawColor('#FFF653');
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                          drawTool === 'highlighter'
                            ? isDark
                              ? 'bg-white text-neutral-900'
                              : 'bg-neutral-900 text-white'
                            : isDark
                              ? 'text-neutral-400'
                              : 'text-neutral-500'
                        }`}
                      >
                        <Highlighter className="h-3.5 w-3.5" />
                        <span>{t('تحديد', 'Highlighter')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawTool('pen')}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                          drawTool === 'pen'
                            ? isDark
                              ? 'bg-white text-neutral-900'
                              : 'bg-neutral-900 text-white'
                            : isDark
                              ? 'text-neutral-400'
                              : 'text-neutral-500'
                        }`}
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        <span>{t('قلم', 'Pen')}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleUndoStroke}
                        disabled={currentPlan.strokes.length === 0}
                        title={t('تراجع', 'Undo')}
                        aria-label={t('تراجع', 'Undo')}
                        className={`h-8 w-8 rounded-full flex items-center justify-center transition active:scale-90 disabled:opacity-30 ${
                          isDark
                            ? 'bg-white/10 text-white'
                            : 'bg-white text-neutral-700 shadow-[0_1px_4px_rgba(0,0,0,0.06)]'
                        }`}
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleClearStrokes}
                        disabled={currentPlan.strokes.length === 0}
                        title={t('مسح الرسم', 'Clear drawing')}
                        aria-label={t('مسح الرسم', 'Clear drawing')}
                        className={`h-8 w-8 rounded-full flex items-center justify-center transition active:scale-90 disabled:opacity-30 ${
                          isDark
                            ? 'bg-white/10 text-rose-400'
                            : 'bg-white text-rose-500 shadow-[0_1px_4px_rgba(0,0,0,0.06)]'
                        }`}
                      >
                        <Eraser className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {inkSwatches.map((swatch) => {
                      const selected = drawColor === swatch.hex;
                      const isDarkSwatch = swatch.hex === '#141416';
                      const isWhiteSwatch = swatch.hex === '#FFFFFF';
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() => setDrawColor(swatch.hex)}
                          title={locale === 'en' ? swatch.labelEn : swatch.labelAr}
                          aria-label={locale === 'en' ? swatch.labelEn : swatch.labelAr}
                          style={{
                            backgroundColor: swatch.hex,
                            boxShadow: selected
                              ? isWhiteSwatch
                                ? '0 3px 10px rgba(0,0,0,0.16), inset 0 0 0 1px rgba(0,0,0,0.12)'
                                : `0 3px 10px ${swatch.hex}75`
                              : isWhiteSwatch
                                ? 'inset 0 0 0 1px rgba(0,0,0,0.12)'
                                : 'inset 0 0 0 1px rgba(0,0,0,0.04)',
                          }}
                          className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full flex items-center justify-center transition-all active:scale-90 ${
                            selected ? 'scale-110' : 'hover:scale-105'
                          }`}
                        >
                          {selected && (
                            <Check
                              className={`h-3.5 w-3.5 stroke-[2.6] ${
                                isDarkSwatch ? 'text-white' : 'text-neutral-900'
                              }`}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 4: Full Categorized iPhone Emoji Picker + Drag & Resize */}
              {activeTab === 'stickers' && (
                <div className={`rounded-2xl p-2.5 space-y-2 ${softCardClass}`}>
                  {/* Top row: hint + count + native keyboard emoji input */}
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={customEmojiInput}
                      onChange={(e) => handleCustomEmojiChange(e.target.value)}
                      disabled={currentPlan.stickers.length >= MAX_STICKERS_PER_DAY}
                      placeholder={t(
                        'أضف أي إيموجي من الكيبورد...',
                        'Type any emoji from keyboard...'
                      )}
                      aria-label={t('إضافة إيموجي من لوحة المفاتيح', 'Add emoji from keyboard')}
                      className={`flex-1 min-w-0 rounded-full px-3.5 py-1.5 text-xs outline-none focus:outline-none focus-visible:outline-none transition disabled:opacity-40 ${
                        isDark
                          ? 'bg-[#161618] text-white placeholder:text-neutral-500 focus:ring-1 focus:ring-white/25'
                          : 'bg-white text-neutral-800 placeholder:text-neutral-400 shadow-[0_1px_4px_rgba(0,0,0,0.05)] focus:ring-1 focus:ring-black/20'
                      }`}
                    />
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums shrink-0 ${
                        isDark
                          ? 'bg-white/10 text-neutral-300'
                          : 'bg-white text-neutral-500 shadow-[0_1px_3px_rgba(0,0,0,0.04)]'
                      }`}
                    >
                      {currentPlan.stickers.length}/{MAX_STICKERS_PER_DAY}
                    </span>
                  </div>

                  {/* Emoji Category Pills */}
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {IOS_EMOJI_CATEGORIES.map((cat) => {
                      const active = cat.id === activeCategory.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setEmojiCategoryId(cat.id)}
                          title={locale === 'en' ? cat.labelEn : cat.labelAr}
                          aria-label={locale === 'en' ? cat.labelEn : cat.labelAr}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold shrink-0 transition ${
                            active
                              ? isDark
                                ? 'bg-white text-neutral-900'
                                : 'bg-white text-neutral-900 shadow-[0_2px_6px_rgba(0,0,0,0.07)]'
                              : isDark
                                ? 'text-neutral-400 hover:bg-white/5'
                                : 'text-neutral-500 hover:bg-white/60'
                          }`}
                        >
                          <span className="text-sm leading-none">{cat.icon}</span>
                          {active && (
                            <span className="text-[11px]">
                              {locale === 'en' ? cat.labelEn : cat.labelAr}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Scrollable Emoji Grid */}
                  <div className="grid grid-cols-7 sm:grid-cols-8 gap-1 max-h-[116px] sm:max-h-[132px] overflow-y-auto pe-0.5">
                    {activeCategory.emojis.map((emoji, idx) => {
                      const disabled =
                        currentPlan.stickers.length >= MAX_STICKERS_PER_DAY;
                      return (
                        <button
                          key={`${activeCategory.id}-${idx}-${emoji}`}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleAddEmojiSticker(emoji)}
                          className={`h-8 rounded-lg flex items-center justify-center text-lg leading-none transition-transform active:scale-75 hover:scale-110 disabled:opacity-35 ${
                            isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                          }`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              </div>
            </div>

            {/* Clean Compact Footer */}
            <div className="px-4 sm:px-5 pt-2 pb-3.5 sm:pb-4 shrink-0 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className={`w-full sm:w-auto sm:min-w-[120px] rounded-full py-2 px-6 text-xs sm:text-sm font-bold transition active:scale-[0.98] ${
                  isDark
                    ? 'bg-white text-neutral-900 hover:bg-neutral-100'
                    : 'bg-neutral-900 text-white hover:bg-neutral-800 shadow-[0_4px_14px_rgba(0,0,0,0.12)]'
                }`}
              >
                {t('تم', 'Done')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

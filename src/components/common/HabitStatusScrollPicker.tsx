import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, Minus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import type { Habit, HabitEntryStatus } from '../../types/habit';

export interface AnchorRectSnapshot {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

interface WheelOption {
  key: HabitEntryStatus | 'clear';
  status: HabitEntryStatus | null;
  labelAr: string;
  labelEn: string;
  swatchHex: string;
  iconHex: string;
}

const WHEEL_STATUS_OPTIONS: WheelOption[] = [
  {
    key: 'done',
    status: 'done',
    labelAr: 'أتممت',
    labelEn: 'Done',
    swatchHex: '#BCDF45',
    iconHex: '#2B3B04',
  },
  {
    key: 'half',
    status: 'half',
    labelAr: 'أتممت النصف',
    labelEn: 'Half done',
    swatchHex: '#F86C0D',
    iconHex: '#FFFFFF',
  },
  {
    key: 'missed',
    status: 'missed',
    labelAr: 'لم أتمم',
    labelEn: 'Missed',
    swatchHex: '#FA757A',
    iconHex: '#FFFFFF',
  },
  {
    key: 'skipped',
    status: 'skipped',
    labelAr: 'يوم راحة',
    labelEn: 'Rest day',
    swatchHex: '#D1BFF3',
    iconHex: '#462F75',
  },
];

const CLEAR_OPTION: WheelOption = {
  key: 'clear',
  status: null,
  labelAr: 'مسح التحديد',
  labelEn: 'Clear',
  swatchHex: '#8E8E93',
  iconHex: '#8E8E93',
};

function renderWheelGlyph(status: HabitEntryStatus | null) {
  if (status === 'done') return <Check className="h-2.5 w-2.5" strokeWidth={3} />;
  if (status === 'half') return <Minus className="h-2.5 w-2.5" strokeWidth={3} />;
  if (status === 'missed') return <X className="h-2.5 w-2.5" strokeWidth={3} />;
  if (status === 'skipped') {
    return <span className="h-1.5 w-1.5 rounded-full block bg-current" />;
  }
  return null;
}

export interface HabitStatusScrollPickerProps {
  open: boolean;
  habit: Habit | null;
  dateKey: string;
  currentStatus: HabitEntryStatus | undefined;
  anchorRect: AnchorRectSnapshot | null;
  isDark: boolean;
  onConfirm: (nextStatus: HabitEntryStatus | null) => void;
  onClose: () => void;
}

/**
 * Native Apple iOS UIPickerView-style cylindrical scroll wheel for habit status.
 * - Mobile (< 640px): Classic iOS translucent bottom sheet with Cancel / Title / Done bar.
 * - Tablet & Desktop (>= 640px): Compact UIPopover-style floating glass wheel with neutral selection loupe.
 */
export const HabitStatusScrollPicker: React.FC<HabitStatusScrollPickerProps> = ({
  open,
  habit,
  dateKey,
  currentStatus,
  anchorRect,
  isDark,
  onConfirm,
  onClose,
}) => {
  const { isRtl, locale, t } = useLocale();
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const options = useMemo<WheelOption[]>(
    () => (currentStatus ? [...WHEEL_STATUS_OPTIONS, CLEAR_OPTION] : WHEEL_STATUS_OPTIONS),
    [currentStatus]
  );

  const initialIndex = useMemo(() => {
    if (!currentStatus) return 0;
    const found = options.findIndex((o) => o.status === currentStatus);
    return found >= 0 ? found : 0;
  }, [currentStatus, options]);

  // Authentic native Apple UIPickerView compact geometry (5 rows visible on drum)
  const itemHeight = isMobile ? 40 : 36;
  const wheelHeight = isMobile ? 186 : 162;
  const padY = (wheelHeight - itemHeight) / 2;

  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const activeIndexRef = useRef(initialIndex);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startScrollTop: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  // Real 3D cylindrical UIPickerView projection updated directly on DOM refs at 120fps
  const applyWheelCylinder = useCallback(
    (scrollTop: number) => {
      const fractional = scrollTop / itemHeight;
      for (let i = 0; i < options.length; i += 1) {
        const el = rowRefs.current[i];
        if (!el) continue;
        const dist = i - fractional;
        const absDist = Math.abs(dist);
        const clamped = Math.min(absDist, 2.6);
        const angleRad = Math.min(1.22, clamped * 0.44);
        const rotateX = Math.max(-52, Math.min(52, -dist * 24));
        const scaleX = Math.max(0.87, 1 - clamped * 0.045);
        const scaleY = Math.max(0.72, Math.cos(angleRad * 0.72));
        const pullY = -Math.sign(dist) * Math.pow(clamped, 1.85) * 2.4;
        const opacity =
          absDist < 0.08
            ? 1
            : Math.max(0.16, 1 - Math.pow(Math.min(absDist, 2.5) / 2.65, 0.85) * 0.78);

        el.style.transform = `perspective(520px) translate3d(0, ${pullY.toFixed(2)}px, 0) rotateX(${rotateX.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
        el.style.opacity = opacity.toFixed(3);
      }

      const nearest = Math.max(0, Math.min(options.length - 1, Math.round(fractional)));
      if (nearest !== activeIndexRef.current) {
        activeIndexRef.current = nearest;
        setActiveIndex(nearest);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(5);
          } catch {
            // Ignore unsupported haptic tick
          }
        }
      }
    },
    [itemHeight, options.length]
  );

  // Sync wheel scroll position immediately whenever opened or viewport changes
  useLayoutEffect(() => {
    if (!open || !habit) return;
    activeIndexRef.current = initialIndex;
    setActiveIndex(initialIndex);
    const scroller = scrollRef.current;
    if (scroller) {
      const targetTop = initialIndex * itemHeight;
      scroller.scrollTop = targetTop;
      applyWheelCylinder(targetTop);
    }
  }, [open, habit, dateKey, initialIndex, itemHeight, isMobile, applyWheelCylinder]);

  // Keep desktop anchored popover cleanly aligned by closing on outer scroll or resize
  useEffect(() => {
    if (!open || isMobile) return;
    const handleResize = () => onClose();
    const handleOuterScroll = (e: Event) => {
      if (scrollRef.current && e.target instanceof Node && scrollRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleOuterScroll, true);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleOuterScroll, true);
    };
  }, [open, isMobile, onClose]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const scrollToIndex = useCallback(
    (index: number, behavior: ScrollBehavior = 'smooth') => {
      const clamped = Math.max(0, Math.min(options.length - 1, index));
      const scroller = scrollRef.current;
      if (!scroller) return;
      scroller.scrollTo({
        top: clamped * itemHeight,
        behavior,
      });
    },
    [itemHeight, options.length]
  );

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        applyWheelCylinder(scrollRef.current.scrollTop);
      }
    });
  }, [applyWheelCylinder]);

  // Keyboard support (Up/Down/Enter/Escape)
  useEffect(() => {
    if (!open || !habit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndexRef.current + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndexRef.current - 1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = options[activeIndexRef.current];
        if (chosen) onConfirm(chosen.status);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, habit, onClose, onConfirm, options, scrollToIndex]);

  // Mouse click-and-drag support on desktop (touch uses native iOS momentum scrolling)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: scroller.scrollTop,
      moved: false,
    };
    scroller.style.scrollSnapType = 'none';
    scroller.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const scroller = scrollRef.current;
    if (!drag || !drag.active || !scroller) return;
    const deltaY = e.clientY - drag.startY;
    if (!drag.moved && Math.abs(deltaY) > 4) {
      drag.moved = true;
    }
    if (drag.moved) {
      scroller.scrollTop = drag.startScrollTop - deltaY;
      applyWheelCylinder(scroller.scrollTop);
    }
  };

  const endMouseDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const scroller = scrollRef.current;
    if (!drag || !scroller) return;
    dragStateRef.current = null;
    try {
      if (scroller.hasPointerCapture(e.pointerId)) {
        scroller.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    scroller.style.scrollSnapType = 'y mandatory';
    if (drag.moved) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
      const nearest = Math.max(
        0,
        Math.min(options.length - 1, Math.round(scroller.scrollTop / itemHeight))
      );
      scrollToIndex(nearest, 'smooth');
    }
  };

  // Compute compact iPadOS/macOS popover placement anchored directly to the tapped circle
  const desktopPlacement = useMemo(() => {
    const popoverWidth = 248;
    const estimatedHeight = 42 + wheelHeight + 8;
    if (typeof window === 'undefined' || !anchorRect || isMobile) {
      return { left: 16, top: 80, side: 'below' as const, caretX: popoverWidth / 2, popoverWidth };
    }
    const margin = 12;
    const gap = 11;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bottomReserve = vw < 1024 ? 92 : 16;

    const anchorCenterX = anchorRect.left + anchorRect.width / 2;
    const rawLeft = anchorCenterX - popoverWidth / 2;
    const left = Math.max(margin, Math.min(vw - popoverWidth - margin, rawLeft));
    const caretX = Math.max(22, Math.min(popoverWidth - 22, anchorCenterX - left));

    const spaceBelow = vh - bottomReserve - (anchorRect.bottom + gap);
    const spaceAbove = anchorRect.top - gap - margin;
    const side = spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove ? 'below' : 'above';

    const top =
      side === 'below'
        ? Math.min(vh - bottomReserve - estimatedHeight, anchorRect.bottom + gap)
        : Math.max(margin, anchorRect.top - gap - estimatedHeight);

    return { left, top, side, caretX, popoverWidth };
  }, [anchorRect, isMobile, wheelHeight]);

  if (typeof document === 'undefined') return null;

  const activeOption = options[activeIndex] ?? options[0];
  const dayNum = dateKey ? Number(dateKey.slice(8, 10)) : 1;

  // Authentic Apple iOS system material vibrancy (UIColor.systemBackground / systemGray5 elevated glass)
  const bgColor = isDark ? 'rgba(38, 38, 41, 0.88)' : 'rgba(249, 249, 251, 0.88)';
  const hairlineColor = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(60, 60, 67, 0.14)';

  const sheetSurfaceStyle: React.CSSProperties = {
    backgroundColor: isDark ? 'rgba(28, 28, 30, 0.92)' : 'rgba(242, 242, 247, 0.93)',
    backdropFilter: 'blur(44px) saturate(190%)',
    WebkitBackdropFilter: 'blur(44px) saturate(190%)',
    borderTop: `0.5px solid ${hairlineColor}`,
    boxShadow: isDark
      ? '0 -12px 40px rgba(0, 0, 0, 0.55)'
      : '0 -10px 32px rgba(0, 0, 0, 0.10)',
  };

  const popoverSurfaceStyle: React.CSSProperties = {
    backgroundColor: bgColor,
    backdropFilter: 'blur(44px) saturate(200%)',
    WebkitBackdropFilter: 'blur(44px) saturate(200%)',
    border: `0.5px solid ${hairlineColor}`,
    boxShadow: isDark
      ? '0 22px 54px -10px rgba(0, 0, 0, 0.72), 0 2px 10px rgba(0, 0, 0, 0.45), inset 0 0.5px 0 rgba(255, 255, 255, 0.14)'
      : '0 18px 46px -12px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.06), inset 0 0.5px 0 rgba(255, 255, 255, 0.92)',
  };

  // Fixed inner column width keeps every status circle on a razor-straight vertical axis while spinning
  const columnWidthClass =
    locale === 'en'
      ? isMobile
        ? 'w-[126px]'
        : 'w-[114px]'
      : isMobile
        ? 'w-[152px]'
        : 'w-[136px]';

  const renderWheelBody = () => (
    <div
      className="relative select-none"
      style={{ height: wheelHeight }}
      role="listbox"
      aria-label={t('اختيار حالة العادة', 'Select habit status')}
      aria-activedescendant={`habit-wheel-opt-${activeOption.key}`}
    >
      {/* Pure neutral native Apple iOS selection indicator bar (zero colored tint, zero Material border) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute ${
          isMobile ? 'inset-x-4 rounded-[10px]' : 'inset-x-2.5 rounded-[9px]'
        }`}
        style={{
          top: padY,
          height: itemHeight,
          backgroundColor: isDark
            ? 'rgba(118, 118, 128, 0.28)'
            : 'rgba(120, 120, 128, 0.115)',
          boxShadow: isDark
            ? 'inset 0 0.5px 0 rgba(255, 255, 255, 0.09)'
            : 'inset 0 0.5px 0 rgba(255, 255, 255, 0.55)',
        }}
      />

      {/* Scrollable cylindrical drum with gentle edge fade */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endMouseDrag}
        onPointerCancel={endMouseDrag}
        className="mindra-wheel-scroll mindra-wheel-mask relative h-full w-full cursor-grab active:cursor-grabbing touch-pan-y"
      >
        <div aria-hidden="true" style={{ height: padY }} />
        {options.map((opt, idx) => {
          const isActive = idx === activeIndex;
          const isClear = opt.status === null;
          return (
            <button
              key={opt.key}
              id={`habit-wheel-opt-${opt.key}`}
              ref={(el) => {
                rowRefs.current[idx] = el;
              }}
              type="button"
              role="option"
              aria-selected={isActive}
              onClick={() => {
                if (suppressNextClickRef.current) return;
                if (idx === activeIndexRef.current) {
                  onConfirm(opt.status);
                } else {
                  scrollToIndex(idx, 'smooth');
                }
              }}
              className="flex w-full items-center justify-center snap-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-inset will-change-transform"
              style={{
                height: itemHeight,
                transformOrigin: 'center center',
              }}
            >
              <span className={`inline-flex items-center gap-2.5 ${columnWidthClass}`}>
                {isClear ? (
                  <span
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full"
                    style={{
                      border: isDark
                        ? '1.5px dashed rgba(235, 235, 245, 0.42)'
                        : '1.5px dashed rgba(60, 60, 67, 0.34)',
                    }}
                  />
                ) : (
                  <span
                    className="inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: opt.swatchHex,
                      color: opt.iconHex,
                    }}
                  >
                    {renderWheelGlyph(opt.status)}
                  </span>
                )}
                <span
                  className={`whitespace-nowrap tracking-[-0.01em] transition-colors duration-100 ${
                    isMobile ? 'text-[18px]' : 'text-[15px]'
                  } ${
                    isActive
                      ? 'font-semibold text-[#000000] dark:text-[#FFFFFF]'
                      : 'font-normal text-[#3C3C43]/80 dark:text-[#EBEBF5]/75'
                  }`}
                >
                  {t(opt.labelAr, opt.labelEn)}
                </span>
              </span>
            </button>
          );
        })}
        <div aria-hidden="true" style={{ height: padY }} />
      </div>
    </div>
  );

  return createPortal(
    <AnimatePresence>
      {open && habit && (
        <div
          data-inline-status-picker="true"
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[75]"
        >
          {/* Backdrop click-to-dismiss */}
          <motion.div
            key="wheel-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={onClose}
            className={`absolute inset-0 touch-none ${
              isMobile
                ? isDark
                  ? 'bg-black/48'
                  : 'bg-black/22'
                : 'bg-transparent'
            }`}
          />

          {isMobile ? (
            /* Authentic Native iPhone UIPickerView Bottom Sheet */
            <motion.div
              key={`wheel-sheet-${habit.id}-${dateKey}`}
              role="dialog"
              aria-modal="true"
              aria-label={t(
                `اختيار حالة ${habit.title} يوم ${dayNum}`,
                `Choose status for ${habit.title} day ${dayNum}`
              )}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
              style={sheetSurfaceStyle}
              className="fixed inset-x-0 bottom-0 rounded-t-[20px] pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
            >
              {/* Classic iOS Input Accessory Toolbar (Cancel · Title · Done — zero heavy pills) */}
              <div
                className="grid grid-cols-[auto_1fr_auto] items-center h-[46px] px-4"
                style={{ borderBottom: `0.5px solid ${hairlineColor}` }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-1 text-[16px] font-normal text-[#3C3C43]/75 dark:text-[#EBEBF5]/70 active:opacity-50 transition-opacity whitespace-nowrap"
                >
                  {t('إلغاء', 'Cancel')}
                </button>

                <div className="min-w-0 px-2 text-center truncate">
                  <span className="text-[13.5px] font-semibold text-[#1C1C1E] dark:text-[#F5F5F7]">
                    {habit.title}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-[12px] text-[#8E8E93]">
                    ·
                  </span>
                  <span className="text-[12.5px] font-normal text-[#8E8E93] tabular-nums">
                    {t(`يوم ${dayNum}`, `Day ${dayNum}`)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onConfirm(activeOption.status)}
                  className="min-h-[44px] px-1 text-[16px] font-semibold text-[#000000] dark:text-[#FFFFFF] active:opacity-50 transition-opacity whitespace-nowrap"
                >
                  {t('تم', 'Done')}
                </button>
              </div>

              {/* Cylindrical Wheel Drum */}
              <div className="pt-1.5 pb-1">{renderWheelBody()}</div>
            </motion.div>
          ) : (
            /* Authentic Compact iPadOS / macOS UIPopover Wheel */
            <motion.div
              key={`wheel-pop-${habit.id}-${dateKey}`}
              role="dialog"
              aria-modal="false"
              aria-label={t(
                `اختيار حالة ${habit.title} يوم ${dayNum}`,
                `Choose status for ${habit.title} day ${dayNum}`
              )}
              initial={{
                opacity: 0,
                scale: 0.94,
                y: desktopPlacement.side === 'below' ? -4 : 4,
              }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{
                opacity: 0,
                scale: 0.96,
                y: desktopPlacement.side === 'below' ? -3 : 3,
              }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              style={{
                ...popoverSurfaceStyle,
                left: desktopPlacement.left,
                top: desktopPlacement.top,
                width: desktopPlacement.popoverWidth,
                transformOrigin: `${desktopPlacement.caretX}px ${
                  desktopPlacement.side === 'below' ? 'top' : 'bottom'
                }`,
              }}
              className="fixed rounded-[16px] overflow-visible"
            >
              {/* Seamless clipped iOS popover arrow pointing straight to the tapped circle */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute h-3 w-3 rotate-45"
                style={{
                  left: desktopPlacement.caretX - 6,
                  ...(desktopPlacement.side === 'below'
                    ? {
                        top: -6,
                        clipPath: 'polygon(0 0, 100% 0, 0 100%)',
                        borderTop: `0.5px solid ${hairlineColor}`,
                        borderLeft: `0.5px solid ${hairlineColor}`,
                      }
                    : {
                        bottom: -6,
                        clipPath: 'polygon(100% 0, 100% 100%, 0 100%)',
                        borderRight: `0.5px solid ${hairlineColor}`,
                        borderBottom: `0.5px solid ${hairlineColor}`,
                      }),
                  backgroundColor: bgColor,
                }}
              />

              {/* Single-row native iOS toolbar (Cancel · Title · Done — no bulky bottom button) */}
              <div
                className="grid grid-cols-[auto_1fr_auto] items-center h-[40px] px-3"
                style={{ borderBottom: `0.5px solid ${hairlineColor}` }}
              >
                <button
                  type="button"
                  onClick={onClose}
                  className="px-1 py-1 text-[12.5px] font-normal text-[#3C3C43]/72 dark:text-[#EBEBF5]/65 hover:text-[#000000] dark:hover:text-[#FFFFFF] transition-colors whitespace-nowrap"
                >
                  {t('إلغاء', 'Cancel')}
                </button>

                <div className="min-w-0 px-1.5 flex items-center justify-center gap-1 text-[12px]">
                  <span className="font-semibold text-[#1C1C1E] dark:text-[#F5F5F7] truncate">
                    {habit.title}
                  </span>
                  <span aria-hidden="true" className="text-[#8E8E93] shrink-0">
                    ·
                  </span>
                  <span className="font-normal text-[#8E8E93] tabular-nums whitespace-nowrap shrink-0">
                    {t(`يوم ${dayNum}`, `Day ${dayNum}`)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onConfirm(activeOption.status)}
                  className="px-1 py-1 text-[12.5px] font-semibold text-[#000000] dark:text-[#FFFFFF] hover:opacity-70 transition-opacity whitespace-nowrap"
                >
                  {t('تم', 'Done')}
                </button>
              </div>

              {/* Cylindrical Wheel Drum */}
              <div className="py-1">{renderWheelBody()}</div>
            </motion.div>
          )}
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';

interface FeatureSlide {
  id: 'habits' | 'stats' | 'journal' | 'calendar';
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  cardBg: string;
  titleColor: string;
  bodyColor: string;
  dotColor: string;
  stepLabel: string;
}

const AUTO_ADVANCE_MS = 4600;
const SWIPE_OFFSET_THRESHOLD = 45;
const SWIPE_VELOCITY_THRESHOLD = 280;

// Colors sourced directly from the attached Spring palette
const FEATURE_SLIDES: FeatureSlide[] = [
  {
    id: 'habits',
    titleAr: 'عادات مرنة وواضحة',
    titleEn: 'Flexible, clear habits',
    descAr: 'جدولة يومية أو بأيام محددة أو هدف أسبوعي، دون احتساب أيام الراحة كإخفاق.',
    descEn: 'Daily, custom-day, or weekly goals where rest days never break your streak.',
    cardBg: '#BCDF45',
    titleColor: '#0A0D00',
    bodyColor: 'rgba(10, 13, 0, 0.74)',
    dotColor: '#BCDF45',
    stepLabel: '01',
  },
  {
    id: 'stats',
    titleAr: 'إحصائيات ورسوم واضحة',
    titleEn: 'Clear insights & rings',
    descAr: 'متابعة مرئية لنسب الإنجاز، سلاسل الاستمرار، ومؤشرات المزاج والطاقة والتوتر.',
    descEn: 'Visual rings and trends for adherence, streaks, mood, energy, and stress.',
    cardBg: '#D1BFF3',
    titleColor: '#0E071B',
    bodyColor: 'rgba(14, 7, 27, 0.74)',
    dotColor: '#D1BFF3',
    stepLabel: '02',
  },
  {
    id: 'journal',
    titleAr: 'يوميات وامتنان',
    titleEn: 'Journal & gratitude',
    descAr: 'مساحة مريحة لتدوين ملاحظاتك اليومية، أشياء تمتن لها، وحالتك المزاجية.',
    descEn: 'A quiet spot for daily reflections, gratitude lists, memorable moments, and mood.',
    cardBg: '#FFB4A0',
    titleColor: '#1B0703',
    bodyColor: 'rgba(27, 7, 3, 0.76)',
    dotColor: '#FFB4A0',
    stepLabel: '03',
  },
  {
    id: 'calendar',
    titleAr: 'تقويم تفاعلي',
    titleEn: 'Interactive calendar',
    descAr: 'خطّط أيامك بنظام الصناديق مع الكتابة والتلوين وقلم التحديد والملصقات.',
    descEn: 'Plan your days in neat boxes with notes, tints, highlighter, and stickers.',
    cardBg: '#76DDFF',
    titleColor: '#021B26',
    bodyColor: 'rgba(2, 27, 38, 0.76)',
    dotColor: '#76DDFF',
    stepLabel: '04',
  },
];

export const WelcomeFeatureDeck: React.FC = () => {
  const { isRtl, t } = useLocale();
  const [activeIndex, setActiveIndex] = useState(0);
  const [direction, setDirection] = useState<number>(isRtl ? 1 : -1);
  const [isPaused, setIsPaused] = useState(false);
  const [cycleKey, setCycleKey] = useState(0);
  const didDragRef = useRef(false);

  const count = FEATURE_SLIDES.length;

  const goNext = useCallback(
    (dir?: number) => {
      setDirection(dir ?? (isRtl ? 1 : -1));
      setActiveIndex((prev) => (prev + 1) % count);
      setCycleKey((k) => k + 1);
    },
    [count, isRtl]
  );

  const goPrev = useCallback(
    (dir?: number) => {
      setDirection(dir ?? (isRtl ? -1 : 1));
      setActiveIndex((prev) => (prev - 1 + count) % count);
      setCycleKey((k) => k + 1);
    },
    [count, isRtl]
  );

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (nextIdx === activeIndex) return;
      const forward = nextIdx > activeIndex;
      setDirection(isRtl ? (forward ? 1 : -1) : forward ? -1 : 1);
      setActiveIndex(nextIdx);
      setCycleKey((k) => k + 1);
    },
    [activeIndex, isRtl]
  );

  useEffect(() => {
    if (isPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      goNext();
    }, AUTO_ADVANCE_MS);

    return () => window.clearTimeout(timer);
  }, [activeIndex, isPaused, goNext, cycleKey]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setIsPaused(false);
    const offset = info.offset.x;
    const velocity = info.velocity.x;

    if (offset < -SWIPE_OFFSET_THRESHOLD || velocity < -SWIPE_VELOCITY_THRESHOLD) {
      didDragRef.current = true;
      if (isRtl) {
        goPrev(-1);
      } else {
        goNext(-1);
      }
      return;
    }
    if (offset > SWIPE_OFFSET_THRESHOLD || velocity > SWIPE_VELOCITY_THRESHOLD) {
      didDragRef.current = true;
      if (isRtl) {
        goNext(1);
      } else {
        goPrev(1);
      }
    }
  };

  const activeSlide = FEATURE_SLIDES[activeIndex];

  return (
    <div
      className="w-full select-none"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      aria-roledescription="carousel"
      aria-label={t('مميزات MINDRA', 'MINDRA features')}
    >
      {/* Clean Single-Card Swipe Stage (no peeking or overlapping cards) */}
      <div className="relative w-full overflow-hidden rounded-[1.75rem] sm:rounded-[2rem]">
        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={activeSlide.id}
            custom={direction}
            initial={{ opacity: 0, x: direction * -26 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * 26 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.22}
            onDragStart={() => {
              didDragRef.current = false;
              setIsPaused(true);
            }}
            onDragEnd={handleDragEnd}
            onClick={() => {
              if (didDragRef.current) {
                didDragRef.current = false;
                return;
              }
              goNext();
            }}
            style={{
              backgroundColor: activeSlide.cardBg,
              touchAction: 'pan-y',
            }}
            role="group"
            aria-roledescription="slide"
            aria-label={t(activeSlide.titleAr, activeSlide.titleEn)}
            className="min-h-[152px] sm:min-h-[172px] w-full rounded-[1.75rem] sm:rounded-[2rem] p-6 sm:p-7 flex flex-col justify-start gap-2.5 cursor-grab active:cursor-grabbing"
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                className="font-display text-[21px] sm:text-[25px] font-black leading-[1.24] tracking-tight"
                style={{ color: activeSlide.titleColor }}
              >
                {t(activeSlide.titleAr, activeSlide.titleEn)}
              </h2>
              <span
                dir="ltr"
                className="shrink-0 pt-1 text-[11px] font-extrabold tabular-nums tracking-widest opacity-45"
                style={{ color: activeSlide.titleColor }}
              >
                {activeSlide.stepLabel} / {String(count).padStart(2, '0')}
              </span>
            </div>

            <p
              className="text-[13.5px] sm:text-[15px] font-medium leading-[1.6]"
              style={{ color: activeSlide.bodyColor }}
            >
              {t(activeSlide.descAr, activeSlide.descEn)}
            </p>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Minimal Interactive Auto-Progress Pill Dots */}
      <div className="mt-3 flex items-center justify-center gap-2" role="tablist">
        {FEATURE_SLIDES.map((slide, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={t(slide.titleAr, slide.titleEn)}
              onClick={() => goToIndex(idx)}
              className={`relative h-1.5 overflow-hidden rounded-full transition-all duration-300 ${
                isActive
                  ? 'w-8 bg-[var(--border-strong)]'
                  : 'w-1.5 bg-[var(--text-muted)]/35 hover:bg-[var(--text-muted)]/60'
              }`}
            >
              {isActive && (
                <motion.span
                  key={`progress-${slide.id}-${cycleKey}-${isPaused ? 'p' : 'r'}`}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: isPaused ? 0.35 : 1 }}
                  transition={{
                    duration: isPaused ? 0.2 : AUTO_ADVANCE_MS / 1000,
                    ease: 'linear',
                  }}
                  style={{
                    backgroundColor: slide.dotColor,
                    transformOrigin: isRtl ? 'right center' : 'left center',
                  }}
                  className="absolute inset-0 block rounded-full"
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

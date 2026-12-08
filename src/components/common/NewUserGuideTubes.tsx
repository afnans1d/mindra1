import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Heart,
  ImagePlus,
  NotebookPen,
  Quote,
  ShieldMinus,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import { useMindraData } from '../../contexts/MindraDataContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../hooks/useAuth';
import {
  hasSeenTourOnce,
  markTourSeenOnce,
  readUserStore,
  removeUserStoreKey,
  writeUserStore,
} from '../../lib/sync/offlineStore';

const GUIDE_FORCE_KEY = 'onboarding_tubes_force';
const REPLAY_EVENT_NAME = 'mindra:replay-guide-tour';

/**
 * Manually re-opens the step-by-step spotlight tooltip tour when requested
 * from Settings («عرض دليل الاستخدام السريع»).
 */
export function requestNewUserGuideReplay(uid: string): void {
  if (!uid) return;
  writeUserStore(uid, GUIDE_FORCE_KEY, true);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REPLAY_EVENT_NAME, { detail: { uid } }));
  }
}

interface TourStepConfig {
  id: string;
  target: string;
  isFixedNav?: boolean;
  shape: 'card' | 'square';
  icon: React.ComponentType<{ className?: string }>;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  inkLight: string;
  inkDark: string;
  iconLight: string;
  iconDark: string;
}

const TOUR_STEPS: TourStepConfig[] = [
  {
    id: 'daily-quote',
    target: 'daily-quote',
    shape: 'card',
    icon: Quote,
    titleAr: 'اقتباس اليوم',
    titleEn: 'Daily Quote',
    bodyAr: 'إلهام متجدّد كل يوم.',
    bodyEn: 'Fresh inspiration every day.',
    inkLight: '#6B49B8',
    inkDark: '#D9C9F7',
    iconLight: '#8564CE',
    iconDark: '#D1BFF3',
  },
  {
    id: 'dashboard-header',
    target: 'dashboard-header',
    shape: 'card',
    icon: ImagePlus,
    titleAr: 'الهيدر',
    titleEn: 'Header',
    bodyAr: 'ضع ما يُلهمك.',
    bodyEn: 'Place what inspires you.',
    inkLight: '#067399',
    inkDark: '#76DDFF',
    iconLight: '#17A6D6',
    iconDark: '#76DDFF',
  },
  {
    id: 'positive-habits',
    target: 'positive-habits',
    shape: 'card',
    icon: Sparkles,
    titleAr: 'العادات الإيجابية',
    titleEn: 'Positive Habits',
    bodyAr: 'خطواتٌ صغيرة تصنع فرقًا.',
    bodyEn: 'Small steps that shape your days.',
    inkLight: '#5A7600',
    inkDark: '#D6F56B',
    iconLight: '#7BA100',
    iconDark: '#BCDF45',
  },
  {
    id: 'negative-habits',
    target: 'negative-habits',
    shape: 'card',
    icon: ShieldMinus,
    titleAr: 'العادات السلبية',
    titleEn: 'Negative Habits',
    bodyAr: 'تحكّم بالعادات التي تريد تركها.',
    bodyEn: 'Manage habits you want to quit.',
    inkLight: '#C93A40',
    inkDark: '#FF9EA2',
    iconLight: '#FA757A',
    iconDark: '#FA757A',
  },
  {
    id: 'daily-notes',
    target: 'daily-notes',
    shape: 'card',
    icon: NotebookPen,
    titleAr: 'الملاحظات',
    titleEn: 'Notes',
    bodyAr: 'اكتب ما يمرّ بخاطرك.',
    bodyEn: 'Keep what crosses your mind.',
    inkLight: '#C65107',
    inkDark: '#FFB4A0',
    iconLight: '#F86C0D',
    iconDark: '#FFB4A0',
  },
  {
    id: 'daily-wellness',
    target: 'daily-wellness',
    shape: 'card',
    icon: Heart,
    titleAr: 'المزاج والطاقة',
    titleEn: 'Mood & Energy',
    bodyAr: 'سجّل مزاجك وطاقتك وتوترك لمتابعة حالتك اليومية.',
    bodyEn: 'Log mood, energy, and stress to track your daily state.',
    inkLight: '#7D7F00',
    inkDark: '#FFF653',
    iconLight: '#B4B600',
    iconDark: '#FFF653',
  },
  {
    id: 'nav-stats',
    target: 'nav-stats',
    isFixedNav: true,
    shape: 'square',
    icon: BarChart2,
    titleAr: 'الإحصائيات',
    titleEn: 'Statistics',
    bodyAr: 'استعرض نسب التزامك وتقدّمك وأرشيف يومياتك.',
    bodyEn: 'View your adherence rates, progress, and daily archive.',
    inkLight: '#6B49B8',
    inkDark: '#D9C9F7',
    iconLight: '#8564CE',
    iconDark: '#D1BFF3',
  },
  {
    id: 'nav-calendar',
    target: 'nav-calendar',
    isFixedNav: true,
    shape: 'square',
    icon: CalendarDays,
    titleAr: 'التقويم',
    titleEn: 'Calendar',
    bodyAr: 'نظّم مواعيدك وتابع أهدافك الشهرية.',
    bodyEn: 'Organize your schedule and track monthly goals.',
    inkLight: '#067399',
    inkDark: '#76DDFF',
    iconLight: '#17A6D6',
    iconDark: '#76DDFF',
  },
];

interface TourGeometry {
  spotX: number;
  spotY: number;
  spotW: number;
  spotH: number;
  spotR: number;
  tipX: number;
  tipY: number;
  tipW: number;
  caretX: number;
  placement: 'above' | 'below';
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth Apple-like ease-in-out curve with zero overshoot or bounce. */
function easeInOutSineCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function findVisibleTourElement(targetKey: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour="${targetKey}"]`);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i];
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}

function getTooltipWidth(vw: number): number {
  if (vw >= 1024) return 384;
  if (vw >= 640) return Math.min(368, vw - 40);
  return Math.min(320, Math.max(264, vw - 28));
}

function getElementBorderRadius(el: HTMLElement): number {
  if (typeof window === 'undefined') return 28;
  const raw = parseFloat(window.getComputedStyle(el).borderTopLeftRadius);
  return Number.isFinite(raw) ? raw : 28;
}

function computeGeometryFromRect(
  left: number,
  top: number,
  right: number,
  width: number,
  height: number,
  baseRadius: number,
  step: TourStepConfig,
  vw: number,
  vh: number,
  tipH: number
): TourGeometry {
  const isTabletUp = vw >= 640;
  const margin = isTabletUp ? 20 : 14;
  const gap = isTabletUp ? 14 : 12;
  const tipW = getTooltipWidth(vw);

  let spotX: number;
  let spotY: number;
  let spotW: number;
  let spotH: number;
  let spotR: number;

  if (step.shape === 'square') {
    // Sleek iOS rounded square around nav icons (fits cleanly inside the dock bar)
    const size = Math.max(40, Math.min(44, Math.round(Math.min(width, height)) + 2));
    const cx = left + width / 2;
    const cy = top + height / 2;
    spotX = Math.max(6, Math.min(vw - size - 6, cx - size / 2));
    spotY = Math.max(6, Math.min(vh - size - 6, cy - size / 2));
    spotW = size;
    spotH = size;
    spotR = 12;
  } else {
    // Full card framing — never slices the target element in half
    const pad = 6;
    spotX = Math.max(6, left - pad);
    const clampedRight = Math.min(vw - 6, right + pad);
    spotW = Math.max(48, clampedRight - spotX);

    const rawTop = top - pad;
    const rawBottom = top + height + pad;
    spotY = Math.max(6, rawTop);
    const clampedBottom = Math.min(vh - 6, rawBottom);
    spotH = Math.max(36, clampedBottom - spotY);

    // Match the card's real corner radius (+ padding), capped at pill half-height
    spotR = Math.min(baseRadius + pad, Math.min(spotW, spotH) / 2);
  }

  const bottomReserve = vw >= 1024 ? margin : Math.max(margin, 86);
  const spaceBelow = vh - (spotY + spotH) - (step.isFixedNav ? margin : bottomReserve);
  const spaceAbove = spotY - margin;

  let placement: 'above' | 'below' = 'below';
  if (spaceBelow < tipH + gap && spaceAbove >= spaceBelow) {
    placement = 'above';
  }

  const targetCenterX = spotX + spotW / 2;
  const tipX = Math.max(margin, Math.min(vw - tipW - margin, targetCenterX - tipW / 2));

  let rawTipY: number;
  if (placement === 'below') {
    rawTipY = spotY + spotH + gap;
    // If card fills almost the entire viewport, anchor tooltip neatly above the bottom dock
    const maxAllowedTipY = vh - tipH - (step.isFixedNav ? margin : bottomReserve);
    if (rawTipY > maxAllowedTipY) {
      rawTipY = maxAllowedTipY;
    }
  } else {
    rawTipY = spotY - tipH - gap;
  }

  const tipY = Math.max(margin, Math.min(vh - tipH - margin, rawTipY));
  const caretInset = isTabletUp ? 30 : 26;
  const caretX = Math.max(caretInset, Math.min(tipW - caretInset, targetCenterX - tipX));

  return {
    spotX,
    spotY,
    spotW,
    spotH,
    spotR,
    tipX,
    tipY,
    tipW,
    caretX,
    placement,
  };
}

function computeTargetScrollAndGeometry(
  el: HTMLElement,
  step: TourStepConfig,
  vw: number,
  vh: number,
  tipH: number
): { targetScrollY: number; geometry: TourGeometry } {
  const rect = el.getBoundingClientRect();
  const baseRadius = getElementBorderRadius(el);
  const currentScrollY = window.scrollY || window.pageYOffset || 0;

  if (step.isFixedNav) {
    return {
      targetScrollY: currentScrollY,
      geometry: computeGeometryFromRect(
        rect.left,
        rect.top,
        rect.right,
        rect.width,
        rect.height,
        baseRadius,
        step,
        vw,
        vh,
        tipH
      ),
    };
  }

  const docTop = rect.top + currentScrollY;
  const pad = 6;
  const fullSpotH = rect.height + pad * 2;
  const topSafe = vw >= 1024 ? 88 : 16;
  const bottomSafe = vw >= 1024 ? 22 : 90;
  const gap = vw >= 640 ? 14 : 12;
  const usableH = vh - topSafe - bottomSafe;

  // Prefer positioning so the ENTIRE card + tooltip both sit completely inside the viewport
  const alreadyFitsBelow =
    rect.top - pad >= topSafe && rect.bottom + pad + gap + tipH <= vh - bottomSafe;
  const alreadyFitsAbove =
    rect.top - pad - gap - tipH >= topSafe && rect.bottom + pad <= vh - bottomSafe;

  let targetScrollY = currentScrollY;
  if (!alreadyFitsBelow && !alreadyFitsAbove) {
    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - vh);
    const combinedH = fullSpotH + gap + tipH;

    let idealSpotTop: number;
    if (combinedH <= usableH) {
      // Vertically center the pair (full card + tooltip below) inside the safe area
      idealSpotTop = topSafe + Math.round((usableH - combinedH) * 0.42);
    } else if (fullSpotH <= usableH) {
      // Full card fits, put it near topSafe so as much room as possible remains below
      idealSpotTop = topSafe;
    } else {
      // Very tall card (e.g. many habits): align card top nicely at topSafe
      idealSpotTop = topSafe;
    }

    targetScrollY = Math.max(0, Math.min(maxScrollY, Math.round(docTop - pad - idealSpotTop)));
  }

  const finalTop = docTop - targetScrollY;
  const geometry = computeGeometryFromRect(
    rect.left,
    finalTop,
    rect.right,
    rect.width,
    rect.height,
    baseRadius,
    step,
    vw,
    vh,
    tipH
  );

  return { targetScrollY, geometry };
}

export const NewUserGuideTubes: React.FC = () => {
  const { user, isNewAccount, consumeNewAccountFlag } = useAuth();
  const { loading } = useMindraData();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const isDark = theme === 'dark';
  const uid = user?.uid ?? '';
  const maskId = useId().replace(/:/g, '');

  const [tourOpen, setTourOpen] = useState<boolean>(false);
  const [replayNonce, setReplayNonce] = useState<number>(0);
  const [ready, setReady] = useState<boolean>(false);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [direction, setDirection] = useState<number>(1);
  const [activeSteps, setActiveSteps] = useState<TourStepConfig[]>(TOUR_STEPS);
  const [placement, setPlacement] = useState<'above' | 'below'>('below');
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  });

  // Direct DOM refs for 120fps silky GPU-composited interpolation with zero spring jitter
  const maskRectRef = useRef<SVGRectElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const tipWrapRef = useRef<HTMLDivElement | null>(null);
  const tipCardRef = useRef<HTMLDivElement | null>(null);
  const caretRef = useRef<HTMLSpanElement | null>(null);

  const currentGeoRef = useRef<TourGeometry | null>(null);
  const tipHeightRef = useRef<number>(142);
  const animRafRef = useRef<number>(0);
  const isAnimatingRef = useRef<boolean>(false);
  const prefersReducedMotionRef = useRef<boolean>(false);

  const applyGeometryToDom = useCallback((geo: TourGeometry, vw: number) => {
    currentGeoRef.current = geo;
    const caretSize = vw >= 640 ? 14 : 12;

    if (maskRectRef.current) {
      maskRectRef.current.setAttribute('x', geo.spotX.toFixed(2));
      maskRectRef.current.setAttribute('y', geo.spotY.toFixed(2));
      maskRectRef.current.setAttribute('width', geo.spotW.toFixed(2));
      maskRectRef.current.setAttribute('height', geo.spotH.toFixed(2));
      maskRectRef.current.setAttribute('rx', geo.spotR.toFixed(2));
      maskRectRef.current.setAttribute('ry', geo.spotR.toFixed(2));
    }

    if (frameRef.current) {
      frameRef.current.style.transform = `translate3d(${geo.spotX.toFixed(2)}px, ${geo.spotY.toFixed(2)}px, 0)`;
      frameRef.current.style.width = `${geo.spotW.toFixed(2)}px`;
      frameRef.current.style.height = `${geo.spotH.toFixed(2)}px`;
      frameRef.current.style.borderRadius = `${geo.spotR.toFixed(2)}px`;
    }

    if (tipWrapRef.current) {
      tipWrapRef.current.style.transform = `translate3d(${geo.tipX.toFixed(2)}px, ${geo.tipY.toFixed(2)}px, 0)`;
      tipWrapRef.current.style.width = `${geo.tipW.toFixed(0)}px`;
    }

    if (caretRef.current) {
      caretRef.current.style.transform = `translate3d(${(geo.caretX - caretSize / 2).toFixed(2)}px, 0, 0) rotate(45deg)`;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    prefersReducedMotionRef.current = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
  }, []);

  // Listen for explicit manual replay requests from Settings
  useEffect(() => {
    const onReplay = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail;
      if (!uid || (detail?.uid && detail.uid !== uid)) return;
      removeUserStoreKey(uid, GUIDE_FORCE_KEY);
      currentGeoRef.current = null;
      setStepIndex(0);
      setDirection(1);
      setTourOpen(true);
      setReplayNonce((n) => n + 1);
    };
    window.addEventListener(REPLAY_EVENT_NAME, onReplay);
    return () => window.removeEventListener(REPLAY_EVENT_NAME, onReplay);
  }, [uid]);

  // Trigger strictly ONCE ever on first-time account creation (Firestore profile just created),
  // OR when explicitly launched via Settings replay button.
  useEffect(() => {
    if (!uid) {
      setTourOpen(false);
      setReady(false);
      currentGeoRef.current = null;
      return;
    }
    if (loading) return;

    const isForcedReplay = readUserStore<boolean>(uid, GUIDE_FORCE_KEY, false);
    if (isForcedReplay) {
      removeUserStoreKey(uid, GUIDE_FORCE_KEY);
      currentGeoRef.current = null;
      setStepIndex(0);
      setDirection(1);
      setTourOpen(true);
      return;
    }

    if (isNewAccount && !hasSeenTourOnce(uid)) {
      markTourSeenOnce(uid);
      consumeNewAccountFlag();
      currentGeoRef.current = null;
      setStepIndex(0);
      setDirection(1);
      setTourOpen(true);
    }
  }, [consumeNewAccountFlag, isNewAccount, loading, uid]);

  // Wait briefly for dashboard layout to paint before smoothly revealing the tour
  useEffect(() => {
    if (!tourOpen) {
      setReady(false);
      currentGeoRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      const available = TOUR_STEPS.filter((step) => Boolean(findVisibleTourElement(step.target)));
      if (available.length > 0) {
        setViewport({ w: window.innerWidth, h: window.innerHeight });
        setActiveSteps(available);
        setStepIndex(0);
        setDirection(1);
        setReady(true);
      } else {
        setTourOpen(false);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [tourOpen, replayNonce]);

  const currentStep = activeSteps[stepIndex] ?? activeSteps[0];

  const handleDismiss = useCallback(() => {
    window.cancelAnimationFrame(animRafRef.current);
    isAnimatingRef.current = false;
    if (uid) {
      markTourSeenOnce(uid);
      removeUserStoreKey(uid, GUIDE_FORCE_KEY);
    }
    consumeNewAccountFlag();
    setTourOpen(false);
    setReady(false);
    currentGeoRef.current = null;
  }, [consumeNewAccountFlag, uid]);

  const handleNext = useCallback(() => {
    if (stepIndex >= activeSteps.length - 1) {
      handleDismiss();
      return;
    }
    setDirection(1);
    setStepIndex((prev) => Math.min(activeSteps.length - 1, prev + 1));
  }, [activeSteps.length, handleDismiss, stepIndex]);

  const handlePrev = useCallback(() => {
    if (stepIndex <= 0) return;
    setDirection(-1);
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, [stepIndex]);

  const handleJump = useCallback(
    (targetIdx: number) => {
      if (targetIdx === stepIndex || targetIdx < 0 || targetIdx >= activeSteps.length) return;
      setDirection(targetIdx > stepIndex ? 1 : -1);
      setStepIndex(targetIdx);
    },
    [activeSteps.length, stepIndex]
  );

  // Unified single-curve 120fps glide between steps (synchronizing page scroll + spotlight + tooltip + arrow)
  useLayoutEffect(() => {
    if (!ready || !currentStep) return;

    const el = findVisibleTourElement(currentStep.target);
    if (!el) return;

    if (tipCardRef.current) {
      const measured = tipCardRef.current.offsetHeight;
      if (measured > 60) {
        tipHeightRef.current = measured;
      }
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

    const fromScrollY = window.scrollY || window.pageYOffset || 0;
    const { targetScrollY: toScrollY, geometry: toGeo } = computeTargetScrollAndGeometry(
      el,
      currentStep,
      vw,
      vh,
      tipHeightRef.current
    );

    setPlacement(toGeo.placement);

    const fromGeo = currentGeoRef.current;
    const scrollDelta = Math.abs(toScrollY - fromScrollY);

    window.cancelAnimationFrame(animRafRef.current);

    // First appearance or reduced motion: position immediately and let overlay gently fade in
    if (!fromGeo || prefersReducedMotionRef.current) {
      if (scrollDelta > 2) {
        window.scrollTo(0, toScrollY);
      }
      const liveRect = el.getBoundingClientRect();
      const snapped = computeGeometryFromRect(
        liveRect.left,
        liveRect.top,
        liveRect.right,
        liveRect.width,
        liveRect.height,
        getElementBorderRadius(el),
        currentStep,
        vw,
        vh,
        tipHeightRef.current
      );
      setPlacement(snapped.placement);
      applyGeometryToDom(snapped, vw);
      isAnimatingRef.current = false;
      return;
    }

    // Single fluid eased transition synchronizing scroll, spotlight cutout, white frame, tooltip & caret
    const duration = scrollDelta > 24 ? 500 : 380;
    const startTime = performance.now();
    isAnimatingRef.current = true;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const rawT = Math.min(1, elapsed / duration);
      const p = easeInOutSineCubic(rawT);

      if (scrollDelta > 2) {
        window.scrollTo(0, lerp(fromScrollY, toScrollY, p));
      }

      applyGeometryToDom(
        {
          spotX: lerp(fromGeo.spotX, toGeo.spotX, p),
          spotY: lerp(fromGeo.spotY, toGeo.spotY, p),
          spotW: lerp(fromGeo.spotW, toGeo.spotW, p),
          spotH: lerp(fromGeo.spotH, toGeo.spotH, p),
          spotR: lerp(fromGeo.spotR, toGeo.spotR, p),
          tipX: lerp(fromGeo.tipX, toGeo.tipX, p),
          tipY: lerp(fromGeo.tipY, toGeo.tipY, p),
          tipW: lerp(fromGeo.tipW, toGeo.tipW, p),
          caretX: lerp(fromGeo.caretX, toGeo.caretX, p),
          placement: toGeo.placement,
        },
        vw
      );

      if (rawT < 1) {
        animRafRef.current = window.requestAnimationFrame(tick);
      } else {
        isAnimatingRef.current = false;
        // Final subpixel lock to actual rendered element rect
        const liveEl = findVisibleTourElement(currentStep.target);
        if (liveEl) {
          const r = liveEl.getBoundingClientRect();
          const locked = computeGeometryFromRect(
            r.left,
            r.top,
            r.right,
            r.width,
            r.height,
            getElementBorderRadius(liveEl),
            currentStep,
            window.innerWidth,
            window.innerHeight,
            tipCardRef.current?.offsetHeight || tipHeightRef.current
          );
          setPlacement(locked.placement);
          applyGeometryToDom(locked, window.innerWidth);
        }
      }
    };

    animRafRef.current = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(animRafRef.current);
      isAnimatingRef.current = false;
    };
  }, [applyGeometryToDom, currentStep, ready, locale]);

  // Keep locked cleanly on manual scroll / window resize / rotation (only when idle)
  useEffect(() => {
    if (!ready || !currentStep) return;

    const syncLive = () => {
      if (isAnimatingRef.current) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.w === vw && prev.h === vh ? prev : { w: vw, h: vh }));

      const el = findVisibleTourElement(currentStep.target);
      if (!el) return;
      if (tipCardRef.current && tipCardRef.current.offsetHeight > 60) {
        tipHeightRef.current = tipCardRef.current.offsetHeight;
      }
      const r = el.getBoundingClientRect();
      const geo = computeGeometryFromRect(
        r.left,
        r.top,
        r.right,
        r.width,
        r.height,
        getElementBorderRadius(el),
        currentStep,
        vw,
        vh,
        tipHeightRef.current
      );
      setPlacement(geo.placement);
      applyGeometryToDom(geo, vw);
    };

    window.addEventListener('scroll', syncLive, { passive: true, capture: true });
    window.addEventListener('resize', syncLive, { passive: true });
    window.addEventListener('orientationchange', syncLive, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncLive, true);
      window.removeEventListener('resize', syncLive);
      window.removeEventListener('orientationchange', syncLive);
    };
  }, [applyGeometryToDom, currentStep, ready]);

  // Keyboard navigation (RTL-aware)
  useEffect(() => {
    if (!ready) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleDismiss();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isRtl) handlePrev();
        else handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (isRtl) handleNext();
        else handlePrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDismiss, handleNext, handlePrev, isRtl, ready]);

  if (typeof document === 'undefined') return null;

  const isVisible = ready && Boolean(currentStep);
  const isTabletUp = viewport.w >= 640;
  const caretSize = isTabletUp ? 14 : 12;
  const initialTipW = getTooltipWidth(viewport.w);

  const Icon = currentStep?.icon ?? Sparkles;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === activeSteps.length - 1;
  const title = currentStep ? (locale === 'en' ? currentStep.titleEn : currentStep.titleAr) : '';
  const body = currentStep ? (locale === 'en' ? currentStep.bodyEn : currentStep.bodyAr) : '';
  const inkColor = currentStep ? (isDark ? currentStep.inkDark : currentStep.inkLight) : '#1D1D1F';
  const iconColor = currentStep
    ? isDark
      ? currentStep.iconDark
      : currentStep.iconLight
    : '#1D1D1F';

  const cardSurface = isDark ? 'rgba(28, 28, 32, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  const caretSurface = isDark ? '#1C1C20' : '#FFFFFF';
  const cardBorder = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.065)';

  const NextChevron = isRtl ? ChevronLeft : ChevronRight;
  const PrevChevron = isRtl ? ChevronRight : ChevronLeft;

  return createPortal(
    <AnimatePresence>
      {isVisible && currentStep && (
        <motion.div
          key="mindra-spotlight-tour"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label={t('جولة شرح سريعة للتطبيق', 'Interactive app guided tour')}
          dir={isRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[90] select-none touch-none"
        >
          {/* Dimmed backdrop with silky 120fps full-region SVG Spotlight Cutout */}
          <svg
            width={viewport.w}
            height={viewport.h}
            viewBox={`0 0 ${viewport.w} ${viewport.h}`}
            className="fixed inset-0 h-full w-full cursor-default"
            aria-hidden="true"
          >
            <defs>
              <mask id={`tour-mask-${maskId}`}>
                <rect x={0} y={0} width={viewport.w} height={viewport.h} fill="white" />
                <rect
                  ref={maskRectRef}
                  x={0}
                  y={0}
                  width={0}
                  height={0}
                  rx={28}
                  ry={28}
                  fill="black"
                />
              </mask>
            </defs>
            <rect
              x={0}
              y={0}
              width={viewport.w}
              height={viewport.h}
              fill={isDark ? 'rgba(0, 0, 0, 0.64)' : 'rgba(15, 16, 22, 0.34)'}
              mask={`url(#tour-mask-${maskId})`}
            />
          </svg>

          {/* Steady crisp white iOS 2026 Liquid Glass spotlight frame */}
          <div
            ref={frameRef}
            aria-hidden="true"
            className="pointer-events-none fixed top-0 left-0 will-change-transform"
            style={{
              border: isDark
                ? '1.5px solid rgba(255, 255, 255, 0.65)'
                : '1.5px solid rgba(255, 255, 255, 0.96)',
              boxShadow: isDark
                ? '0 0 18px rgba(255,255,255,0.14)'
                : '0 0 20px rgba(255,255,255,0.48)',
            }}
          />

          {/* Silky Pure White iOS 2026 Liquid Glass Tooltip Bubble */}
          <div
            ref={tipWrapRef}
            style={{ width: initialTipW }}
            className="fixed top-0 left-0 z-[92] pointer-events-auto will-change-transform"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative"
            >
              {/* Crisp White Directional Arrow / Caret */}
              <span
                ref={caretRef}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 z-[2] will-change-transform"
                style={{
                  width: caretSize,
                  height: caretSize,
                  top: placement === 'below' ? -(caretSize / 2 - 0.5) : undefined,
                  bottom: placement === 'above' ? -(caretSize / 2 - 0.5) : undefined,
                  backgroundColor: caretSurface,
                  clipPath:
                    placement === 'below'
                      ? 'polygon(0 0, 100% 0, 0 100%)'
                      : 'polygon(100% 0, 100% 100%, 0 100%)',
                  borderTop: placement === 'below' ? `1px solid ${cardBorder}` : undefined,
                  borderLeft: placement === 'below' ? `1px solid ${cardBorder}` : undefined,
                  borderBottom: placement === 'above' ? `1px solid ${cardBorder}` : undefined,
                  borderRight: placement === 'above' ? `1px solid ${cardBorder}` : undefined,
                  borderRadius: '2px',
                }}
              />

              {/* Clean White Liquid Glass Bubble — Only Icons & Text Are Colored */}
              <div
                ref={tipCardRef}
                className="relative overflow-hidden rounded-[24px] sm:rounded-[26px] border backdrop-blur-2xl px-4 py-3.5 sm:px-5 sm:py-4"
                style={{
                  backgroundColor: cardSurface,
                  borderColor: cardBorder,
                  WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                  backdropFilter: 'blur(28px) saturate(180%)',
                  boxShadow: isDark
                    ? 'inset 0 1px 0 rgba(255,255,255,0.16), 0 18px 44px -12px rgba(0,0,0,0.82)'
                    : 'inset 0 1px 0 rgba(255,255,255,1), 0 18px 44px -14px rgba(15,16,22,0.22), 0 2px 8px rgba(0,0,0,0.04)',
                }}
              >
                {/* Top Row: Fluid Expanding Progress Tubes + Counter + Close */}
                <div className="flex items-center justify-between gap-2 mb-2.5 sm:mb-3">
                  <div
                    className="flex items-center gap-1.5"
                    role="tablist"
                    aria-label={t('خطوات الشرح', 'Tour steps')}
                  >
                    {activeSteps.map((step, idx) => {
                      const isCurrent = idx === stepIndex;
                      const isVisited = idx < stepIndex;
                      const widthPx = isCurrent ? (isTabletUp ? 24 : 20) : isTabletUp ? 7 : 6;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          role="tab"
                          aria-selected={isCurrent}
                          aria-label={`${t('خطوة', 'Step')} ${idx + 1}`}
                          onClick={() => handleJump(idx)}
                          className="h-[4px] sm:h-[4.5px] rounded-full cursor-pointer focus:outline-none"
                          style={{
                            width: `${widthPx}px`,
                            opacity: isCurrent ? 1 : isVisited ? 0.6 : 0.25,
                            backgroundColor:
                              isCurrent || isVisited
                                ? isDark
                                  ? step.iconDark
                                  : step.iconLight
                                : isDark
                                  ? 'rgba(255,255,255,0.32)'
                                  : 'rgba(0,0,0,0.18)',
                            transition:
                              'width 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease, background-color 300ms ease',
                          }}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] sm:text-[11px] font-bold tabular-nums text-[#8E8E93]">
                      {stepIndex + 1}/{activeSteps.length}
                    </span>
                    <button
                      type="button"
                      onClick={handleDismiss}
                      aria-label={t('إغلاق الشرح', 'Close tour')}
                      className="inline-flex h-5.5 w-5.5 sm:h-6 sm:w-6 items-center justify-center rounded-full text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-white transition-colors active:scale-95"
                    >
                      <X className="h-3.5 w-3.5 stroke-[2.4]" />
                    </button>
                  </div>
                </div>

                {/* Fixed-height smooth crossfade slot so card height never jumps */}
                <div className="relative h-[50px] sm:h-[54px] flex items-center overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={currentStep.id}
                      initial={{ opacity: 0, x: direction * (isRtl ? -8 : 8) }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: direction * (isRtl ? 8 : -8) }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="w-full flex items-center gap-3"
                    >
                      <span
                        className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full bg-white dark:bg-[#2C2C30] border border-black/[0.06] dark:border-white/[0.10] shadow-[0_1px_5px_rgba(0,0,0,0.06)] transition-colors duration-300"
                        style={{ color: iconColor }}
                      >
                        <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px] stroke-[2.2]" />
                      </span>

                      <div className="min-w-0 flex-1 text-start space-y-0.5">
                        <p
                          className="text-[11.5px] sm:text-[13px] font-extrabold leading-[1.45] tracking-[-0.01em]"
                          style={{ color: inkColor }}
                        >
                          {title}
                        </p>
                        <p
                          className="text-[10.5px] sm:text-[12px] font-semibold leading-[1.5] opacity-90"
                          style={{ color: inkColor }}
                        >
                          {body}
                        </p>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>

                {/* Clean Footer Controls */}
                <div className="mt-3 sm:mt-3.5 pt-2.5 border-t border-black/[0.05] dark:border-white/[0.08] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="px-1.5 py-1 text-[10.5px] sm:text-[11.5px] font-semibold text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-white transition-colors active:scale-95"
                  >
                    {t('تخطي', 'Skip')}
                  </button>

                  <div className="flex items-center gap-1.5">
                    {!isFirst && (
                      <button
                        type="button"
                        onClick={handlePrev}
                        aria-label={t('السابق', 'Previous')}
                        className="inline-flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-full bg-[#F2F2F7] dark:bg-white/[0.08] transition-all duration-200 active:scale-95"
                        style={{ color: iconColor }}
                      >
                        <PrevChevron className="h-3.5 w-3.5 sm:h-4 sm:w-4 stroke-[2.5]" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleNext}
                      className="inline-flex items-center justify-center gap-1 rounded-full px-3.5 sm:px-4 h-7 sm:h-8 text-[10.5px] sm:text-[11.5px] font-extrabold leading-none bg-[#F5F5F7] dark:bg-white/[0.10] border border-black/[0.05] dark:border-white/[0.12] transition-all duration-200 active:scale-95"
                      style={{ color: inkColor }}
                    >
                      <span>{isLast ? t('ابدأ', 'Done') : t('التالي', 'Next')}</span>
                      {!isLast && <NextChevron className="h-3 w-3 sm:h-3.5 sm:w-3.5 stroke-[2.7]" />}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

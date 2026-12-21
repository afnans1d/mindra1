import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  Frown,
  ImagePlus,
  Meh,
  Minus,
  MoreHorizontal,
  Move,
  Plus,
  RotateCcw,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Smile,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BrandLoader } from '../components/common/BrandLoader';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import {
  HabitStatusScrollPicker,
  type AnchorRectSnapshot,
} from '../components/common/HabitStatusScrollPicker';
import { NewUserGuideTubes } from '../components/common/NewUserGuideTubes';
import { HabitModal } from '../components/forms/HabitModal';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { useJournal } from '../hooks/useJournal';
import { getDailyQuoteColorForDate, getDailyQuoteForDate } from '../lib/dailyQuotes';
import {
  formatArabicShortDate,
  formatArabicWeekday,
  getCurrentLocalTimeLabel,
  getMonthDateKeys,
  parseDateKey,
  toLocalDateKey,
  toLocalMonthKey,
} from '../lib/dateUtils';
import {
  buildEntryMap,
  calculateHabitAdherence,
  calculateHabitStreak,
  formatCompactHabitFrequencyLabel,
  formatHabitFrequencyLabel,
  isHabitScheduledForMatrixCell,
} from '../lib/habitSchedule';
import {
  clampBannerPercent,
  clampBannerZoom,
  compressHeaderImageFile,
  type StoredHeroBanner,
} from '../lib/headerMedia';
import {
  getLiquidGlassOrbStyle,
  getLiquidGlassPillStyle,
  getLiquidGlassStatusStyle,
} from '../lib/liquidGlass';
import { PASTEL_PALETTE } from '../lib/pastelPalette';
import { readUserStore, removeUserStoreKey, writeUserStore } from '../lib/sync/offlineStore';
import type { Habit, HabitEntryStatus, HabitFormValues, HabitType } from '../types/habit';
import type {
  EnergyLevel,
  GratitudeItem,
  MomentItem,
  MoodType,
  StressLevel,
} from '../types/journal';
import type { LocaleCode } from '../types/user';

interface DashboardPageProps {
  journalJumpSignal?: { dateKey?: string; nonce: number } | null;
}

interface SelectedCellState {
  habit: Habit;
  dateKey: string;
  anchorRect: AnchorRectSnapshot;
}

interface HabitMenuState {
  habit: Habit;
  index: number;
  total: number;
  top: number;
  left: number;
}

const MOOD_CIRCLES: Array<{
  value: Exclude<MoodType, ''>;
  label: string;
  labelEn: string;
  lightHex: string;
  swatchHex: string;
  contrastIconHex: string;
  textLightHex: string;
  textDarkHex: string;
  bgVar: string;
  fgVar: string;
  icon: 'smile' | 'meh' | 'frown';
}> = [
  {
    value: 'optimistic',
    label: 'مشرقة',
    labelEn: 'Bright',
    lightHex: '#FFFCCB',
    swatchHex: '#FFF653',
    contrastIconHex: '#4A4300',
    textLightHex: '#7A7100',
    textDarkHex: '#FFF653',
    bgVar: 'var(--pastel-honey-bg)',
    fgVar: 'var(--pastel-honey-fg)',
    icon: 'smile',
  },
  {
    value: 'grateful',
    label: 'جيدة',
    labelEn: 'Good',
    lightHex: '#EEFF7C',
    swatchHex: '#BCDF45',
    contrastIconHex: '#2B3B04',
    textLightHex: '#526800',
    textDarkHex: '#BCDF45',
    bgVar: 'var(--pastel-sage-bg)',
    fgVar: 'var(--pastel-sage-fg)',
    icon: 'smile',
  },
  {
    value: 'calm',
    label: 'هادئة',
    labelEn: 'Calm',
    lightHex: '#B4E3E9',
    swatchHex: '#76DDFF',
    contrastIconHex: '#063B52',
    textLightHex: '#0A6F91',
    textDarkHex: '#76DDFF',
    bgVar: 'var(--pastel-mistyBlue-bg)',
    fgVar: 'var(--pastel-mistyBlue-fg)',
    icon: 'meh',
  },
  {
    value: 'tired',
    label: 'متعبة',
    labelEn: 'Tired',
    lightHex: '#FFE7DF',
    swatchHex: '#FFB4A0',
    contrastIconHex: '#5B2214',
    textLightHex: '#B24B30',
    textDarkHex: '#FFB4A0',
    bgVar: 'var(--pastel-peach-bg)',
    fgVar: 'var(--pastel-peach-fg)',
    icon: 'frown',
  },
  {
    value: 'fluctuating',
    label: 'مرهقة',
    labelEn: 'Drained',
    lightHex: '#FFDAE1',
    swatchHex: '#FA757A',
    contrastIconHex: '#FFFFFF',
    textLightHex: '#C73940',
    textDarkHex: '#FA757A',
    bgVar: 'var(--pastel-coral-bg)',
    fgVar: 'var(--pastel-coral-fg)',
    icon: 'frown',
  },
];

const ENERGY_META: Array<{
  value: Exclude<EnergyLevel, ''>;
  label: string;
  labelEn: string;
  lightHex: string;
  swatchHex: string;
  contrastIconHex: string;
  textLight: string;
  textDark: string;
  softBg: string;
}> = [
  {
    value: 'high',
    label: 'عالية',
    labelEn: 'High',
    lightHex: '#EEFF7C',
    swatchHex: '#BCDF45',
    contrastIconHex: '#2B3B04',
    textLight: '#526800',
    textDark: '#BCDF45',
    softBg: 'var(--pastel-sage-bg)',
  },
  {
    value: 'medium',
    label: 'متوسطة',
    labelEn: 'Medium',
    lightHex: '#FFE0CC',
    swatchHex: '#F86C0D',
    contrastIconHex: '#FFFFFF',
    textLight: '#C25000',
    textDark: '#FFB4A0',
    softBg: 'var(--pastel-amber-bg)',
  },
  {
    value: 'low',
    label: 'منخفضة',
    labelEn: 'Low',
    lightHex: '#FFDAE1',
    swatchHex: '#FA757A',
    contrastIconHex: '#FFFFFF',
    textLight: '#C73940',
    textDark: '#FA757A',
    softBg: 'var(--pastel-coral-bg)',
  },
];

const STRESS_META: Array<{
  value: Exclude<StressLevel, ''>;
  label: string;
  labelEn: string;
  lightHex: string;
  swatchHex: string;
  contrastIconHex: string;
  textLight: string;
  textDark: string;
  softBg: string;
}> = [
  {
    value: 'high',
    label: 'مرتفع',
    labelEn: 'High',
    lightHex: '#FFDAE1',
    swatchHex: '#FA757A',
    contrastIconHex: '#FFFFFF',
    textLight: '#C73940',
    textDark: '#FA757A',
    softBg: 'var(--pastel-coral-bg)',
  },
  {
    value: 'medium',
    label: 'متوسط',
    labelEn: 'Medium',
    lightHex: '#FFE0CC',
    swatchHex: '#F86C0D',
    contrastIconHex: '#FFFFFF',
    textLight: '#C25000',
    textDark: '#FFB4A0',
    softBg: 'var(--pastel-amber-bg)',
  },
  {
    value: 'low',
    label: 'منخفض',
    labelEn: 'Low',
    lightHex: '#B4E3E9',
    swatchHex: '#76DDFF',
    contrastIconHex: '#063B52',
    textLight: '#0A6F91',
    textDark: '#76DDFF',
    softBg: 'var(--pastel-mistyBlue-bg)',
  },
];

function formatBulletArabicDate(dateKey: string, locale: LocaleCode = 'ar'): string {
  const date = parseDateKey(dateKey);
  const weekday = formatArabicWeekday(dateKey, locale);
  const shortDate = formatArabicShortDate(dateKey, locale);
  return `${weekday} • ${shortDate} ${date.getFullYear()}`;
}

function renderStatusGlyph(
  status: HabitEntryStatus | undefined,
  size: 'xs' | 'sm' = 'sm',
  dotColor = 'currentColor'
) {
  const iconCls = size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3';
  const dotCls = size === 'xs' ? 'h-1.5 w-1.5' : 'h-1.5 w-1.5';
  if (status === 'done') return <Check className={iconCls} strokeWidth={2.75} />;
  if (status === 'half') return <Minus className={iconCls} strokeWidth={2.75} />;
  if (status === 'missed') return <X className={iconCls} strokeWidth={2.75} />;
  if (status === 'skipped') {
    return <span className={`${dotCls} rounded-full block`} style={{ backgroundColor: dotColor }} />;
  }
  return null;
}

function getStatusCircleStyle(
  status: HabitEntryStatus | undefined,
  isDark = false
): React.CSSProperties {
  return getLiquidGlassStatusStyle(status, isDark);
}

function getHabitStatusSummary(
  rate: number | null,
  completedDays: number,
  missedDays: number,
  locale: LocaleCode = 'ar'
): { label: string; color: string; bg: string } {
  const isEn = locale === 'en';
  if ((completedDays === 0 && missedDays === 0) || rate === null) {
    return {
      label: isEn ? 'Not logged' : 'غير مسجّل',
      color: '#52525B',
      bg: '#EFEFF1',
    };
  }
  if (rate >= 75) {
    return {
      label: isEn ? 'Effortless' : 'سهلة',
      color: '#3C4D00',
      bg: '#EEFF7C',
    };
  }
  if (rate >= 45) {
    return {
      label: isEn ? 'Steady' : 'متوسطة',
      color: '#A84200',
      bg: '#FFE0CC',
    };
  }
  if (rate >= 20) {
    return {
      label: isEn ? 'Building' : 'تحتاج استمرارية',
      color: '#462F75',
      bg: '#D1BFF3',
    };
  }
  return {
    label: isEn ? 'Challenging' : 'صعبة وتحتاج قوة',
    color: '#9C2730',
    bg: '#FFDAE1',
  };
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ journalJumpSignal }) => {
  const { user, profile } = useAuth();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const isDark = theme === 'dark';
  const uid = user?.uid ?? '';
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const todayKey = toLocalDateKey();
  const currentMonthKey = toLocalMonthKey();

  const {
    loading,
    error,
    reloadAll,
    habits,
    entries,
    heroBanner,
    updateHeroBanner,
    addHabit,
    editHabit,
    setHabitArchived,
    moveHabitOrder,
    removeHabit,
    toggleEntryStatus,
  } = useMindraData();

  const monthDates = useMemo(() => getMonthDateKeys(currentMonthKey), [currentMonthKey]);
  const entryMap = useMemo(() => buildEntryMap(entries), [entries]);
  const activeHabits = useMemo(
    () => habits.filter((h) => !h.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [habits]
  );
  const positiveHabits = useMemo(
    () => activeHabits.filter((h) => h.type === 'positive'),
    [activeHabits]
  );
  const negativeHabits = useMemo(
    () => activeHabits.filter((h) => h.type === 'negative'),
    [activeHabits]
  );

  // Refs for horizontal smooth scroll inside the full 30-day tables
  const positiveScrollRef = useRef<HTMLDivElement | null>(null);
  const negativeScrollRef = useRef<HTMLDivElement | null>(null);
  const [compactHabitCol, setCompactHabitCol] = useState(false);

  // Compact iOS segmented control state for Mood / Energy / Stress on smaller viewports
  const [activeWellbeingTab, setActiveWellbeingTab] = useState<'mood' | 'energy' | 'stress'>('mood');

  // Habit table inline day status picker & row menu state
  const [selectedCell, setSelectedCell] = useState<SelectedCellState | null>(null);
  const [habitMenu, setHabitMenu] = useState<HabitMenuState | null>(null);
  const habitMenuRef = useRef<HTMLDivElement | null>(null);

  // Habit modal state
  const [habitModalOpen, setHabitModalOpen] = useState(false);
  const [habitModalType, setHabitModalType] = useState<HabitType>('positive');
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [deletingHabit, setDeletingHabit] = useState<Habit | null>(null);

  // Editable / Uploadable Hero Header Banner with interactive drag/slider/zoom crop focus
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);
  const bannerContainerRef = useRef<HTMLDivElement | null>(null);
  const bannerFrameRef = useRef<HTMLDivElement | null>(null);
  const bannerDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    panRangeX: number;
    panRangeY: number;
  } | null>(null);
  const bannerNaturalRef = useRef<{ width: number; height: number }>({ width: 16, height: 9 });
  const [bannerControlsOpen, setBannerControlsOpen] = useState(false);
  const [isRepositioningBanner, setIsRepositioningBanner] = useState(false);
  const [isDraggingBanner, setIsDraggingBanner] = useState(false);
  const [bannerDraft, setBannerDraft] = useState<{ x: number; y: number; zoom: number }>({
    x: 50,
    y: 50,
    zoom: 1,
  });
  const [bannerImageError, setBannerImageError] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    setBannerImageError(false);
  }, [heroBanner.mode, heroBanner.dataUrl]);

  const enterBannerReposition = (source: StoredHeroBanner = heroBanner) => {
    setBannerControlsOpen(false);
    setBannerDraft({
      x: clampBannerPercent(source.positionX ?? 50),
      y: clampBannerPercent(source.positionY ?? 50),
      zoom: clampBannerZoom(source.zoom ?? 1),
    });
    setIsRepositioningBanner(true);
  };

  const saveBannerReposition = () => {
    updateHeroBanner({
      ...heroBanner,
      positionX: clampBannerPercent(bannerDraft.x),
      positionY: clampBannerPercent(bannerDraft.y),
      zoom: clampBannerZoom(bannerDraft.zoom),
    });
    setIsRepositioningBanner(false);
    setIsDraggingBanner(false);
  };

  const cancelBannerReposition = () => {
    setIsRepositioningBanner(false);
    setIsDraggingBanner(false);
  };

  const handleBannerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isRepositioningBanner) return;
    if ((e.target as HTMLElement)?.closest('[data-banner-toolbar="true"]')) return;
    const rect = bannerFrameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const nat = bannerNaturalRef.current;
    const natRatio = nat.width / Math.max(1, nat.height);
    const frameRatio = rect.width / Math.max(1, rect.height);

    // Base object-cover overflow before scale zoom
    const coverWidth = natRatio > frameRatio ? rect.height * natRatio : rect.width;
    const coverHeight = natRatio > frameRatio ? rect.height : rect.width / Math.max(0.01, natRatio);
    const overflowX = Math.max(0, coverWidth - rect.width);
    const overflowY = Math.max(0, coverHeight - rect.height);
    const z = bannerDraft.zoom;

    const panRangeX = Math.max(rect.width * 0.45, overflowX * z + rect.width * (z - 1));
    const panRangeY = Math.max(rect.height * 0.5, overflowY * z + rect.height * (z - 1));

    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingBanner(true);
    bannerDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: bannerDraft.x,
      originY: bannerDraft.y,
      panRangeX,
      panRangeY,
    };
  };

  const handleBannerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = bannerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const nextX = clampBannerPercent(drag.originX - (dx / drag.panRangeX) * 100);
    const nextY = clampBannerPercent(drag.originY - (dy / drag.panRangeY) * 100);
    setBannerDraft((prev) => ({ ...prev, x: nextX, y: nextY }));
  };

  const handleBannerPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = bannerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    bannerDragRef.current = null;
    setIsDraggingBanner(false);
  };

  const handleBannerFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerError(null);
    setBannerBusy(true);
    try {
      const dataUrl = await compressHeaderImageFile(file, locale);
      const nextBanner: StoredHeroBanner = {
        mode: 'custom',
        dataUrl,
        positionX: 50,
        positionY: 50,
        zoom: 1,
      };
      await updateHeroBanner(nextBanner);
      enterBannerReposition(nextBanner);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : t('تعذر رفع الصورة.', 'Could not upload image.')
      );
    } finally {
      setBannerBusy(false);
    }
  };

  // Daily journal section ("تدوين اليوم بيومه") state
  const journalSectionRef = useRef<HTMLElement | null>(null);
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [selectedJournalDateKey, setSelectedJournalDateKey] = useState(todayKey);
  const { notes, metricForDate, addNote, editNote, removeNote, saveDailyReflection } =
    useJournal(selectedJournalDateKey);

  const dayNotes = useMemo(
    () => notes.filter((n) => n.dateKey === selectedJournalDateKey),
    [notes, selectedJournalDateKey]
  );

  const activeNoteIdRef = useRef<string | null>(null);
  const lastSavedNoteTextRef = useRef<string>('');
  const prevJournalDateKeyRef = useRef<string>(selectedJournalDateKey);
  const noteSavingRef = useRef<boolean>(false);
  const [noteContent, setNoteContent] = useState('');
  const [, setNoteSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [gratitudeLines, setGratitudeLines] = useState<string[]>(['', '', '']);
  const [momentText, setMomentText] = useState('');
  const [reflectionSaveState, setReflectionSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const draftKey = `note_draft_${selectedJournalDateKey}`;

  useEffect(() => {
    if (!journalJumpSignal) return;
    if (journalJumpSignal.dateKey) {
      setSelectedJournalDateKey(journalJumpSignal.dateKey);
    } else {
      setSelectedJournalDateKey(todayKey);
    }
    window.setTimeout(() => {
      journalSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => noteTextareaRef.current?.focus(), 300);
    }, 80);
  }, [journalJumpSignal, todayKey]);

  useEffect(() => {
    const dateChanged = prevJournalDateKeyRef.current !== selectedJournalDateKey;
    prevJournalDateKeyRef.current = selectedJournalDateKey;
    if (!dateChanged && document.activeElement === noteTextareaRef.current) {
      return;
    }

    const primaryNote = dayNotes[0];
    if (primaryNote) {
      activeNoteIdRef.current = primaryNote.id;
      lastSavedNoteTextRef.current = primaryNote.content;
      setNoteContent(primaryNote.content);
    } else {
      activeNoteIdRef.current = null;
      lastSavedNoteTextRef.current = '';
      const savedDraft = uid
        ? readUserStore<{ content: string } | null>(uid, draftKey, null)
        : null;
      setNoteContent(savedDraft?.content ?? '');
    }
    setNoteSaveState('idle');
  }, [dayNotes, draftKey, selectedJournalDateKey, uid]);

  useEffect(() => {
    const items = metricForDate.gratitudeItems.map((g) => g.text);
    const padded = [...items];
    while (padded.length < 3) padded.push('');
    setGratitudeLines(padded.slice(0, Math.max(3, padded.length)));
    setMomentText(metricForDate.moments[0]?.text ?? '');
    setReflectionSaveState('idle');
  }, [metricForDate.dateKey, metricForDate.gratitudeItems, metricForDate.moments]);

  useEffect(() => {
    if (!uid || activeNoteIdRef.current) return;
    if (!noteContent.trim()) {
      removeUserStoreKey(uid, draftKey);
      return;
    }
    writeUserStore(uid, draftKey, { content: noteContent });
  }, [draftKey, noteContent, uid]);

  const flushNoteSave = async (rawText: string) => {
    if (!uid) return;
    const clean = rawText.trim();
    if (clean === lastSavedNoteTextRef.current.trim()) return;
    if (!clean && !activeNoteIdRef.current) return;
    if (noteSavingRef.current) return;

    noteSavingRef.current = true;
    setNoteSaveState('saving');
    try {
      if (activeNoteIdRef.current) {
        if (!clean) {
          await removeNote(activeNoteIdRef.current);
          activeNoteIdRef.current = null;
          lastSavedNoteTextRef.current = '';
        } else {
          const existingNote = notes.find((n) => n.id === activeNoteIdRef.current);
          await editNote(activeNoteIdRef.current, {
            title: existingNote?.title ?? '',
            content: clean,
            dateKey: selectedJournalDateKey,
          });
          lastSavedNoteTextRef.current = clean;
        }
      } else if (clean) {
        const created = await addNote({
          title: '',
          content: clean,
          dateKey: selectedJournalDateKey,
        });
        activeNoteIdRef.current = created.id;
        lastSavedNoteTextRef.current = clean;
        if (uid) removeUserStoreKey(uid, draftKey);
      }
      setNoteSaveState('saved');
    } catch {
      setNoteSaveState('error');
    } finally {
      noteSavingRef.current = false;
    }
  };

  useEffect(() => {
    if (!uid) return;
    if (noteContent.trim() === lastSavedNoteTextRef.current.trim()) return;
    const timer = window.setTimeout(() => {
      void flushNoteSave(noteContent);
    }, 850);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteContent, selectedJournalDateKey, uid]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCell(null);
        setHabitMenu(null);
        setBannerControlsOpen(false);
        setIsRepositioningBanner(false);
        setIsDraggingBanner(false);
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        !target.closest('[data-matrix-cell="true"]') &&
        !target.closest('[data-inline-status-picker="true"]')
      ) {
        setSelectedCell(null);
      }
      if (habitMenuRef.current && target && !habitMenuRef.current.contains(target)) {
        if (!target.closest('[data-habit-menu-trigger="true"]')) {
          setHabitMenu(null);
        }
      }
      if (
        bannerContainerRef.current &&
        target &&
        !bannerContainerRef.current.contains(target)
      ) {
        setBannerControlsOpen(false);
      }
    };
    const handleViewportChange = () => {
      setHabitMenu(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, []);

  const persistReflection = async (patch: {
    mood?: MoodType;
    energyLevel?: EnergyLevel;
    stressLevel?: StressLevel;
    gratitudeItems?: GratitudeItem[];
    moments?: MomentItem[];
  }) => {
    setReflectionSaveState('saving');
    try {
      await saveDailyReflection(selectedJournalDateKey, {
        mood: patch.mood !== undefined ? patch.mood : metricForDate.mood,
        energyLevel:
          patch.energyLevel !== undefined ? patch.energyLevel : metricForDate.energyLevel,
        stressLevel:
          patch.stressLevel !== undefined ? patch.stressLevel : metricForDate.stressLevel,
        gratitudeItems: patch.gratitudeItems ?? metricForDate.gratitudeItems,
        moments: patch.moments ?? metricForDate.moments,
      });
      setReflectionSaveState('saved');
    } catch {
      setReflectionSaveState('error');
    }
  };

  const commitGratitudeLines = (lines: string[]) => {
    const cleanItems: GratitudeItem[] = [];
    lines.forEach((txt, idx) => {
      const trimmed = txt.trim();
      if (!trimmed) return;
      const existing = metricForDate.gratitudeItems[idx];
      cleanItems.push({
        id: existing?.id ?? `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        text: trimmed,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      });
    });

    const prevTexts = metricForDate.gratitudeItems.map((i) => i.text).join('\n');
    const nextTexts = cleanItems.map((i) => i.text).join('\n');
    if (prevTexts === nextTexts) return;
    void persistReflection({ gratitudeItems: cleanItems });
  };

  const commitMomentText = (raw: string) => {
    const clean = raw.trim();
    const existingFirst = metricForDate.moments[0]?.text ?? '';
    if (clean === existingFirst.trim()) return;

    let nextMoments: MomentItem[];
    if (!clean) {
      nextMoments = metricForDate.moments.slice(1);
    } else if (metricForDate.moments.length > 0) {
      nextMoments = [
        { ...metricForDate.moments[0], text: clean },
        ...metricForDate.moments.slice(1),
      ];
    } else {
      nextMoments = [
        {
          id: `${Date.now()}-m`,
          text: clean,
          timeLabel: getCurrentLocalTimeLabel(),
          createdAt: new Date().toISOString(),
        },
      ];
    }
    void persistReflection({ moments: nextMoments });
  };

  const handleToggleSelectedCell = (
    habit: Habit,
    dateKey: string,
    targetEl: HTMLButtonElement
  ) => {
    setHabitMenu(null);
    const rect = targetEl.getBoundingClientRect();
    const anchorRect: AnchorRectSnapshot = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
    };
    setSelectedCell((prev) =>
      prev && prev.habit.id === habit.id && prev.dateKey === dateKey
        ? null
        : { habit, dateKey, anchorRect }
    );
  };

  const handleConfirmSelectedCellStatus = (nextStatus: HabitEntryStatus | null) => {
    if (!selectedCell) return;
    const { habit, dateKey } = selectedCell;
    const currentStatus = entryMap.get(`${habit.id}_${dateKey}`)?.status;
    setSelectedCell(null);
    if (nextStatus === null) {
      if (currentStatus) {
        void toggleEntryStatus(habit.id, dateKey, currentStatus);
      }
      return;
    }
    if (nextStatus !== currentStatus) {
      void toggleEntryStatus(habit.id, dateKey, nextStatus);
    }
  };

  const openHabitActionMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    habit: Habit,
    index: number,
    total: number
  ) => {
    setSelectedCell(null);
    if (habitMenu?.habit.id === habit.id) {
      setHabitMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 182;
    const menuHeight = 236;
    const bottomReserve = window.innerWidth < 1024 ? 96 : 20;
    const rawLeft = rect.left;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rawLeft));
    const spaceBelow = window.innerHeight - bottomReserve - (rect.bottom + 6);
    const top =
      spaceBelow >= menuHeight
        ? rect.bottom + 6
        : Math.max(12, Math.min(window.innerHeight - bottomReserve - menuHeight, rect.top - menuHeight - 6));

    setHabitMenu({ habit, index, total, top, left: clampedLeft });
  };

  const handleOpenNewHabit = (type: HabitType) => {
    setEditingHabit(null);
    setHabitModalType(type);
    setHabitModalOpen(true);
  };

  const handleSaveHabit = async (values: HabitFormValues) => {
    if (editingHabit) {
      await editHabit(editingHabit.id, values);
    } else {
      await addHabit(values);
    }
  };

  const rawName = (profile?.displayName || user?.displayName || '').trim();
  const firstName = rawName ? rawName.split(/\s+/)[0] : '';

  const quote = getDailyQuoteForDate(todayKey, locale);
  const quoteColor = getDailyQuoteColorForDate(todayKey);

  const monthStartKey = monthDates[0];
  const monthEndKey = monthDates[monthDates.length - 1];

  const activeMoodObj = MOOD_CIRCLES.find((m) => m.value === metricForDate.mood) ?? null;
  const activeEnergyObj = ENERGY_META.find((e) => e.value === metricForDate.energyLevel) ?? null;
  const activeStressObj = STRESS_META.find((s) => s.value === metricForDate.stressLevel) ?? null;

  const displayBannerX = isRepositioningBanner
    ? bannerDraft.x
    : clampBannerPercent(heroBanner.positionX ?? 50);
  const displayBannerY = isRepositioningBanner
    ? bannerDraft.y
    : clampBannerPercent(heroBanner.positionY ?? 50);
  const displayBannerZoom = isRepositioningBanner
    ? bannerDraft.zoom
    : clampBannerZoom(heroBanner.zoom ?? 1);

  if (loading && activeHabits.length === 0 && notes.length === 0) {
    return (
      <BrandLoader
        size="lg"
        label={t('جارٍ تحميل مساحتك...', 'Loading your space...')}
      />
    );
  }

  const scrollTableBy = (ref: React.RefObject<HTMLDivElement | null>, delta: number) => {
    ref.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const renderHabitTableCard = (params: {
    type: HabitType;
    title: string;
    barBackground: string;
    addLabel: string;
    gradientClass: string;
    habitsList: Habit[];
    scrollRef: React.RefObject<HTMLDivElement | null>;
    tourId?: string;
  }) => {
    const { type, title, barBackground, addLabel, gradientClass, habitsList, scrollRef, tourId } =
      params;

    return (
      <section data-tour={tourId} className="ios-glass rounded-[2rem] p-4 sm:p-6 space-y-4">
        {/* Title Row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="h-7 w-1.5 rounded-full shrink-0"
              style={{ background: barBackground }}
              aria-hidden="true"
            />
            <h2 className="text-lg sm:text-2xl font-extrabold text-[var(--text-primary)]">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => handleOpenNewHabit(type)}
            className={`touch-target inline-flex items-center justify-center gap-2 rounded-full ${gradientClass} px-5 py-2.5 text-sm font-bold transition-all self-start sm:self-auto whitespace-nowrap active:scale-[0.98]`}
          >
            <Plus className="h-4 w-4" />
            <span>{addLabel}</span>
          </button>
        </div>

        {/* Full-Month Scroll Controls & Eye Compact Toggle */}
        <div className="flex items-center justify-end gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCompactHabitCol((prev) => !prev)}
              aria-pressed={compactHabitCol}
              aria-label={
                compactHabitCol
                  ? t('إظهار أسماء العادات', 'Show habit names')
                  : t('تصغير عمود العادة لعرض أيام أكثر', 'Compact habit column to see more days')
              }
              title={
                compactHabitCol
                  ? t('إظهار تفاصيل العادات', 'Show habit details')
                  : t('تصغير عمود العادة لعرض أيام أكثر', 'Compact habit column')
              }
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-all hover:scale-105 active:scale-95 ${
                compactHabitCol
                  ? 'mindra-gradient-bg shadow-xs'
                  : 'ios-glass-subtle text-[var(--accent-primary)]'
              }`}
            >
              {compactHabitCol ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => scrollTableBy(scrollRef, isRtl ? 200 : -200)}
              aria-label={t('تمرير لبداية الشهر', 'Scroll toward start of month')}
              className="flex h-9 w-9 items-center justify-center rounded-full ios-glass-subtle text-[var(--accent-primary)] hover:scale-105 transition-transform"
            >
              {isRtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => scrollTableBy(scrollRef, isRtl ? -200 : 200)}
              aria-label={t('تمرير لنهاية الشهر', 'Scroll toward end of month')}
              className="flex h-9 w-9 items-center justify-center rounded-full ios-glass-subtle text-[var(--accent-primary)] hover:scale-105 transition-transform"
            >
              {isRtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Full 30/31-Day Matrix Table (split fixed habit pane + scrollable pane for rock-solid iOS Safari RTL) */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {habitsList.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              {type === 'positive'
                ? t(
                    'اضغط «+ إضافة عادة إيجابية» لإضافة أول عادة في جدولك.',
                    'Tap "+ Add positive habit" to add your first habit.'
                  )
                : t(
                    'لا توجد عادات سلبية مسجلة حاليًا.',
                    'No negative habits tracked yet.'
                  )}
            </div>
          ) : (() => {
            const habitRowsMeta = habitsList.map((habit) => ({
              habit,
              palette: PASTEL_PALETTE[habit.color],
              adherence: calculateHabitAdherence(
                habit,
                entryMap,
                monthStartKey,
                monthEndKey,
                todayKey,
                weekStartsOn
              ),
              streak: calculateHabitStreak(habit, entryMap, todayKey, weekStartsOn),
            }));
            const cellSideBorder = isRtl ? 'border-l' : 'border-r';

            return (
              <div className="flex w-full min-w-0 items-stretch">
                {/* Fixed Non-Scrolling Habit Title Pane */}
                <div
                  className={`shrink-0 z-10 bg-[var(--bg-surface)] ${
                    isRtl
                      ? 'border-l border-[var(--border-hairline)] shadow-[-4px_0_12px_-8px_rgba(0,0,0,0.16)] dark:shadow-[-4px_0_14px_-6px_rgba(0,0,0,0.75)]'
                      : 'border-r border-[var(--border-hairline)] shadow-[4px_0_12px_-8px_rgba(0,0,0,0.16)] dark:shadow-[4px_0_14px_-6px_rgba(0,0,0,0.75)]'
                  } ${
                    compactHabitCol
                      ? 'w-[54px]'
                      : 'w-[144px] sm:w-[215px]'
                  }`}
                >
                  <div
                    className={`h-[44px] sm:h-[48px] px-2.5 sm:px-3.5 flex items-center text-xs font-bold text-[var(--text-secondary)] border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] ${
                      compactHabitCol ? 'justify-center' : isRtl ? 'justify-start text-right' : 'justify-start text-left'
                    }`}
                  >
                    {compactHabitCol ? '•' : t('العادة', 'Habit')}
                  </div>

                  {habitRowsMeta.map(({ habit, palette }, idx) => {
                    const menuOpen = habitMenu?.habit.id === habit.id;
                    const isLastRow = idx === habitRowsMeta.length - 1;
                    return (
                      <div
                        key={habit.id}
                        title={`${habit.title} — ${formatHabitFrequencyLabel(habit, locale)}`}
                        className={`h-[68px] sm:h-[72px] px-2 sm:px-3.5 flex items-center bg-[var(--bg-surface)] ${
                          isLastRow ? '' : 'border-b border-[var(--border-hairline)]'
                        }`}
                      >
                        {compactHabitCol ? (
                          <div className="flex w-full flex-col items-center justify-center gap-1">
                            <span
                              className="h-3 w-3 rounded-full shrink-0"
                              style={getLiquidGlassOrbStyle({
                                lightHex: palette.bgHex,
                                swatchHex: palette.swatchHex,
                                selected: true,
                                isDark,
                                compact: true,
                              })}
                            />
                            <button
                              type="button"
                              data-habit-menu-trigger="true"
                              aria-expanded={menuOpen}
                              onClick={(e) =>
                                openHabitActionMenu(e, habit, idx, habitsList.length)
                              }
                              aria-label={t(`خيارات ${habit.title}`, `Options for ${habit.title}`)}
                              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)]"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex w-full items-center justify-between gap-1 sm:gap-2 min-w-0">
                            <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0">
                              <span
                                className="h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full shrink-0"
                                style={getLiquidGlassOrbStyle({
                                  lightHex: palette.bgHex,
                                  swatchHex: palette.swatchHex,
                                  selected: true,
                                  isDark,
                                  compact: true,
                                })}
                              />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] line-clamp-2 break-words leading-snug">
                                  {habit.title}
                                </p>
                                <p className="sm:hidden mt-0.5 text-[10px] font-medium leading-tight text-[var(--text-muted)] truncate">
                                  {formatCompactHabitFrequencyLabel(habit, locale)}
                                </p>
                                <p className="hidden sm:block mt-0.5 text-[11px] font-medium leading-snug text-[var(--text-muted)] truncate">
                                  {formatHabitFrequencyLabel(habit, locale)}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              data-habit-menu-trigger="true"
                              aria-expanded={menuOpen}
                              onClick={(e) =>
                                openHabitActionMenu(e, habit, idx, habitsList.length)
                              }
                              aria-label={t(`خيارات ${habit.title}`, `Options for ${habit.title}`)}
                              className="flex h-6 w-6 sm:h-8 sm:w-8 items-center justify-center rounded-full text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)] shrink-0"
                            >
                              <MoreHorizontal className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Independently Scrollable Days + Monthly Summary Table (zero sticky elements inside) */}
                <div ref={scrollRef} className="flex-1 min-w-0 ios-scroll-x">
                  <table className="min-w-max w-full border-separate border-spacing-0 text-xs">
                    <thead>
                      <tr className="h-[44px] sm:h-[48px]">
                        {monthDates.map((dk) => {
                          const dayNum = Number(dk.slice(8, 10));
                          return (
                            <th
                              key={dk}
                              className={`h-[44px] sm:h-[48px] px-1 sm:px-1.5 text-center font-bold tabular-nums min-w-[42px] sm:min-w-[48px] border-b ${cellSideBorder} border-[var(--border-hairline)] bg-[var(--bg-surface-subtle)]/55 text-[var(--text-primary)]`}
                            >
                              {dayNum}
                            </th>
                          );
                        })}
                        <th
                          className={`h-[44px] sm:h-[48px] px-3 text-center font-bold text-[var(--text-secondary)] whitespace-nowrap bg-[var(--bg-surface-subtle)]/55 border-b ${cellSideBorder} border-[var(--border-hairline)]`}
                        >
                          {t('الإنجاز', 'Rate')}
                        </th>
                        <th
                          className={`h-[44px] sm:h-[48px] px-3 text-center font-bold text-[var(--text-secondary)] whitespace-nowrap bg-[var(--bg-surface-subtle)]/55 border-b ${cellSideBorder} border-[var(--border-hairline)]`}
                        >
                          {t('الحالة', 'Status')}
                        </th>
                        <th className="h-[44px] sm:h-[48px] px-3 text-center font-bold text-[var(--text-secondary)] whitespace-nowrap bg-[var(--bg-surface-subtle)]/55 border-b border-[var(--border-hairline)]">
                          {t('مدة الالتزام', 'Streak')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {habitRowsMeta.map(({ habit, adherence, streak }, idx) => {
                        const isLastRow = idx === habitRowsMeta.length - 1;
                        const rowBottomBorder = isLastRow
                          ? ''
                          : 'border-b border-[var(--border-hairline)]';
                        const statusSummary = getHabitStatusSummary(
                          adherence.adherenceRate,
                          adherence.completedDays,
                          adherence.missedDays,
                          locale
                        );

                        return (
                          <tr key={habit.id} className="h-[68px] sm:h-[72px]">
                            {/* Full 30/31 Day Circles */}
                            {monthDates.map((dk) => {
                              const scheduled = isHabitScheduledForMatrixCell(habit, dk);
                              const status = entryMap.get(`${habit.id}_${dk}`)?.status;
                              const isSelectedCell =
                                selectedCell?.habit.id === habit.id && selectedCell?.dateKey === dk;
                              const dayCellBorder = `${rowBottomBorder} ${cellSideBorder} border-[var(--border-hairline)]`;
                              const dayNum = Number(dk.slice(8, 10));

                              if (!scheduled) {
                                return (
                                  <td
                                    key={dk}
                                    className={`h-[68px] sm:h-[72px] px-1 sm:px-1.5 text-center align-middle ${dayCellBorder}`}
                                  >
                                    <button
                                      type="button"
                                      data-matrix-cell="true"
                                      aria-expanded={isSelectedCell}
                                      onClick={(e) =>
                                        handleToggleSelectedCell(habit, dk, e.currentTarget)
                                      }
                                      title={t(
                                        `${habit.title} — يوم ${dayNum} (يوم راحة)`,
                                        `${habit.title} — Day ${dayNum} (Rest day)`
                                      )}
                                      aria-label={t(
                                        `${habit.title} يوم ${dayNum}`,
                                        `${habit.title} day ${dayNum}`
                                      )}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-105 active:scale-95"
                                    >
                                      {status ? (
                                        <span
                                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-150 ${
                                            isSelectedCell
                                              ? 'scale-110 ring-2 ring-[var(--accent-primary)]/45 ring-offset-2 ring-offset-[var(--bg-surface)]'
                                              : ''
                                          }`}
                                          style={getStatusCircleStyle(status, isDark)}
                                        >
                                          {renderStatusGlyph(status, 'sm', 'currentColor')}
                                        </span>
                                      ) : (
                                        <span
                                          className={`h-2 w-2 rounded-full block transition-transform duration-150 ${
                                            isSelectedCell
                                              ? 'scale-150 ring-4 ring-[var(--accent-primary)]/25'
                                              : ''
                                          }`}
                                          style={{
                                            backgroundColor: isDark
                                              ? 'rgba(209, 191, 243, 0.78)'
                                              : 'rgba(147, 118, 212, 0.45)',
                                          }}
                                        />
                                      )}
                                    </button>
                                  </td>
                                );
                              }

                              return (
                                <td
                                  key={dk}
                                  className={`h-[68px] sm:h-[72px] px-1 sm:px-1.5 text-center align-middle ${dayCellBorder}`}
                                >
                                  <button
                                    type="button"
                                    data-matrix-cell="true"
                                    aria-expanded={isSelectedCell}
                                    onClick={(e) =>
                                      handleToggleSelectedCell(habit, dk, e.currentTarget)
                                    }
                                    title={t(
                                      `${habit.title} — يوم ${dayNum}`,
                                      `${habit.title} — Day ${dayNum}`
                                    )}
                                    aria-label={t(
                                      `${habit.title} يوم ${dayNum}`,
                                      `${habit.title} day ${dayNum}`
                                    )}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-full transition-transform hover:scale-105 active:scale-95"
                                  >
                                    <span
                                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-150 ${
                                        isSelectedCell
                                          ? 'scale-110 ring-2 ring-[var(--accent-primary)]/45 ring-offset-2 ring-offset-[var(--bg-surface)]'
                                          : ''
                                      }`}
                                      style={getStatusCircleStyle(status, isDark)}
                                    >
                                      {renderStatusGlyph(status, 'sm', 'currentColor')}
                                    </span>
                                  </button>
                                </td>
                              );
                            })}

                            {/* Completion Rate Column */}
                            <td
                              className={`h-[68px] sm:h-[72px] px-3 text-center align-middle whitespace-nowrap ${cellSideBorder} border-[var(--border-hairline)] tabular-nums ${rowBottomBorder}`}
                            >
                              <div className="leading-tight">
                                <p
                                  className="text-xs font-extrabold"
                                  style={{
                                    color:
                                      adherence.adherenceRate !== null
                                        ? isDark
                                          ? '#BCDF45'
                                          : '#526800'
                                        : isDark
                                          ? '#71717A'
                                          : '#A1A1AA',
                                  }}
                                >
                                  {adherence.adherenceRate !== null
                                    ? `${adherence.adherenceRate}%`
                                    : '—'}
                                </p>
                                <p className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                                  {adherence.dueDays > 0
                                    ? `${adherence.completedDays}/${adherence.dueDays} ${t('يوم', 'd')}`
                                    : t('غير مسجّل', 'Not logged')}
                                </p>
                              </div>
                            </td>

                            {/* Habit Status Column */}
                            <td
                              className={`h-[68px] sm:h-[72px] px-3 text-center align-middle whitespace-nowrap ${cellSideBorder} border-[var(--border-hairline)] ${rowBottomBorder}`}
                            >
                              <span
                                className="inline-block rounded-full px-2.5 py-1 text-[11px] font-bold"
                                style={getLiquidGlassPillStyle(
                                  statusSummary.bg,
                                  statusSummary.color,
                                  statusSummary.color,
                                  isDark,
                                  true
                                )}
                              >
                                {statusSummary.label}
                              </span>
                            </td>

                            {/* Streak Duration Column */}
                            <td
                              className={`h-[68px] sm:h-[72px] px-3 text-center align-middle whitespace-nowrap tabular-nums ${rowBottomBorder}`}
                            >
                              <span className="inline-flex items-center justify-center gap-1 font-bold text-[var(--text-primary)]">
                                <Flame className="h-3.5 w-3.5 text-[#F86C0D] shrink-0" />
                                <span>
                                  {streak.currentStreak} {t('يوم', 'd')}
                                </span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>

      </section>
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero Greeting with Theme-Matched Username & Quote */}
      <header className="space-y-3 pt-1">
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[var(--text-primary)] leading-tight">
          {firstName ? (
            <>
              {t('مرحباً', 'Welcome')}{' '}
              <span style={{ color: 'var(--theme-name-color)' }}>{firstName}</span>
            </>
          ) : (
            <span style={{ color: 'var(--theme-name-color)' }}>{t('مرحباً', 'Welcome')}</span>
          )}
        </h1>
        <p className="text-sm font-medium text-[var(--text-secondary)]">
          {formatBulletArabicDate(todayKey, locale)}
        </p>
        <div
          data-tour="daily-quote"
          className="inline-flex items-center gap-2.5 rounded-full px-5 sm:px-6 py-2.5 sm:py-3 max-w-full transition-all"
          style={getLiquidGlassPillStyle(
            isDark ? quoteColor.quoteBgDark : quoteColor.quoteBgLight,
            quoteColor.swatchHex,
            isDark ? quoteColor.quoteTextDark : quoteColor.quoteTextLight,
            isDark,
            true
          )}
        >
          {quote.category !== 'ayah' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className={`h-3.5 w-3.5 opacity-80 shrink-0 ${isRtl ? '' : 'rotate-180'}`}
            >
              <path d="M9.983 3v7.391c0 5.704-3.731 9.57-8.983 10.609l-.995-2.151c2.432-.917 3.995-3.638 3.995-5.849h-4v-10h9.983zm14.017 0v7.391c0 5.704-3.748 9.571-9 10.609l-.996-2.151c2.433-.917 3.996-3.638 3.996-5.849h-3.983v-10h9.983z" />
            </svg>
          )}
          <p className="text-xs sm:text-sm font-extrabold leading-relaxed text-current">
            {quote.text}
          </p>
          {quote.category !== 'ayah' && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className={`h-3.5 w-3.5 opacity-80 shrink-0 ${isRtl ? 'scale-x-[-1]' : ''}`}
            >
              <path d="M9.983 3v7.391c0 5.704-3.731 9.57-8.983 10.609l-.995-2.151c2.432-.917 3.995-3.638 3.995-5.849h-4v-10h9.983zm14.017 0v7.391c0 5.704-3.748 9.571-9 10.609l-.996-2.151c2.433-.917 3.996-3.638 3.996-5.849h-3.983v-10h9.983z" />
            </svg>
          )}
        </div>
      </header>

      {/* First-Time New User iOS 2026 Colored Liquid Glass Guide Tubes */}
      <NewUserGuideTubes />

      {/* Customizable / Uploadable Hero Header Banner (with tap-to-reveal controls & drag/slider/zoom crop) */}
      <input
        ref={bannerFileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleBannerFileSelected(e)}
        className="hidden"
        aria-label={t('رفع صورة الهيدر', 'Upload header image')}
      />

      <div ref={bannerContainerRef}>
        {heroBanner.mode === 'hidden' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-tour="dashboard-header"
              onClick={() => setBannerControlsOpen((v) => !v)}
              aria-expanded={bannerControlsOpen}
              className="inline-flex items-center gap-2 rounded-full ios-glass-subtle px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              <span>{t('الهيدر', 'Header')}</span>
            </button>

            {bannerControlsOpen && (
              <>
                <button
                  type="button"
                  disabled={bannerBusy}
                  onClick={() => {
                    setBannerControlsOpen(false);
                    bannerFileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-2 rounded-full ios-glass-floating px-4 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:opacity-90 transition-opacity"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {bannerBusy
                      ? t('جارٍ رفع الصورة...', 'Uploading...')
                      : t('اختيار صورة', 'Choose photo')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBannerControlsOpen(false);
                    updateHeroBanner({ mode: 'default', positionX: 50, positionY: 50, zoom: 1 });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full ios-glass-floating px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('عرض الهيدر الافتراضي', 'Show default header')}</span>
                </button>
              </>
            )}
          </div>
        ) : heroBanner.mode === 'custom' && heroBanner.dataUrl && !bannerImageError ? (
          <div
            ref={bannerFrameRef}
            data-tour="dashboard-header"
            role={isRepositioningBanner ? 'application' : 'button'}
            tabIndex={0}
            aria-expanded={isRepositioningBanner ? undefined : bannerControlsOpen}
            aria-label={
              isRepositioningBanner
                ? t('ضبط موضع صورة الهيدر', 'Reposition header image')
                : t('خيارات صورة الهيدر', 'Header image options')
            }
            onClick={() => {
              if (!isRepositioningBanner) {
                setBannerControlsOpen((prev) => !prev);
              }
            }}
            onKeyDown={(e) => {
              if (isRepositioningBanner) {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveBannerReposition();
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setBannerDraft((p) => ({ ...p, y: clampBannerPercent(p.y - 4) }));
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setBannerDraft((p) => ({ ...p, y: clampBannerPercent(p.y + 4) }));
                }
                return;
              }
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setBannerControlsOpen((prev) => !prev);
              }
            }}
            onPointerDown={handleBannerPointerDown}
            onPointerMove={handleBannerPointerMove}
            onPointerUp={handleBannerPointerEnd}
            onPointerCancel={handleBannerPointerEnd}
            className={`relative overflow-hidden rounded-[2rem] ios-glass select-none focus-visible:outline-none ${
              isRepositioningBanner
                ? `touch-none ring-2 ring-[var(--accent-primary)]/40 ${
                    isDraggingBanner ? 'cursor-grabbing' : 'cursor-grab'
                  }`
                : 'cursor-pointer'
            }`}
          >
            <img
              src={heroBanner.dataUrl}
              alt={t('هيدر المساحة الشخصية', 'Personal space header')}
              draggable={false}
              onError={() => {
                setBannerImageError(true);
                setIsRepositioningBanner(false);
                setIsDraggingBanner(false);
              }}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth && el.naturalHeight) {
                  bannerNaturalRef.current = {
                    width: el.naturalWidth,
                    height: el.naturalHeight,
                  };
                }
              }}
              style={{
                objectPosition: `${displayBannerX}% ${displayBannerY}%`,
                transform: displayBannerZoom > 1 ? `scale(${displayBannerZoom})` : undefined,
                transformOrigin: `${displayBannerX}% ${displayBannerY}%`,
              }}
              className="w-full h-44 sm:h-56 md:h-64 lg:h-72 object-cover block will-change-transform"
            />

            {/* Subtle iOS Rule-of-Thirds Overlay during Reposition Mode */}
            {isRepositioningBanner && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
                    isDraggingBanner ? 'opacity-80' : 'opacity-45'
                  }`}
                >
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/60 shadow-[0_0_2px_rgba(0,0,0,0.45)]" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/60 shadow-[0_0_2px_rgba(0,0,0,0.45)]" />
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/60 shadow-[0_0_2px_rgba(0,0,0,0.45)]" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/60 shadow-[0_0_2px_rgba(0,0,0,0.45)]" />
                </div>

                {/* Top Floating Glass Instruction Pill */}
                <div className="pointer-events-none absolute top-3 inset-x-0 flex justify-center px-3">
                  <span className="ios-glass-floating inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-bold text-[var(--text-primary)]">
                    <Move className="h-3 w-3 shrink-0" />
                    <span>
                      {t('اسحب الصورة لاختيار الجزء الظاهر', 'Drag image to choose visible area')}
                    </span>
                  </span>
                </div>

                {/* Bottom Floating Glass Reposition & Zoom Toolbar */}
                <div
                  data-banner-toolbar="true"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute bottom-2.5 inset-x-2.5 sm:inset-x-4 flex justify-center"
                >
                  <div className="ios-glass-floating flex flex-wrap items-center justify-center gap-2 rounded-[1.5rem] sm:rounded-full px-3 py-1.5 max-w-full">
                    {/* Vertical Framing Slider */}
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-secondary)]">
                      <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-primary)]" />
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={Math.round(bannerDraft.y)}
                        onChange={(e) =>
                          setBannerDraft((p) => ({
                            ...p,
                            y: clampBannerPercent(Number(e.target.value)),
                          }))
                        }
                        aria-label={t('الموضع الرأسي للصورة', 'Vertical image position')}
                        className="mindra-range w-20 sm:w-28"
                      />
                    </label>

                    <span
                      className="hidden sm:block h-4 w-px bg-[var(--border-strong)]"
                      aria-hidden="true"
                    />

                    {/* Zoom Controls */}
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setBannerDraft((p) => ({
                            ...p,
                            zoom: clampBannerZoom(p.zoom - 0.15),
                          }))
                        }
                        disabled={bannerDraft.zoom <= 1}
                        aria-label={t('تصغير', 'Zoom out')}
                        className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35 transition-colors"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="text-[11px] font-bold tabular-nums text-[var(--text-primary)] min-w-[32px] text-center">
                        {bannerDraft.zoom.toFixed(1)}×
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBannerDraft((p) => ({
                            ...p,
                            zoom: clampBannerZoom(p.zoom + 0.15),
                          }))
                        }
                        disabled={bannerDraft.zoom >= 2}
                        aria-label={t('تكبير', 'Zoom in')}
                        className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35 transition-colors"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Reset to Center */}
                    <button
                      type="button"
                      onClick={() => setBannerDraft({ x: 50, y: 50, zoom: 1 })}
                      title={t('توسيط الصورة', 'Center photo')}
                      aria-label={t('توسيط الصورة', 'Center photo')}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>

                    {/* Cancel & Done */}
                    <button
                      type="button"
                      onClick={cancelBannerReposition}
                      aria-label={t('إلغاء', 'Cancel')}
                      title={t('إلغاء', 'Cancel')}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={saveBannerReposition}
                      className="inline-flex items-center gap-1 rounded-full mindra-gradient-bg px-3.5 py-1 text-xs font-bold hover:opacity-95 active:scale-95 transition-all"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                      <span>{t('حفظ', 'Done')}</span>
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Standard Tap-to-Reveal Floating Glass Controls */}
            {bannerControlsOpen && !isRepositioningBanner && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute bottom-3 flex flex-wrap items-center gap-2 ${
                  isRtl ? 'left-3' : 'right-3'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    enterBannerReposition();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full ios-glass-floating px-3.5 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:scale-[1.03] transition-transform"
                >
                  <Move className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>{t('ضبط الصورة', 'Reposition')}</span>
                </button>

                <button
                  type="button"
                  disabled={bannerBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    setBannerControlsOpen(false);
                    bannerFileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full ios-glass-floating px-3.5 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:scale-[1.03] transition-transform"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>
                    {bannerBusy
                      ? t('جارٍ الرفع...', 'Uploading...')
                      : t('تغيير الهيدر', 'Change photo')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBannerControlsOpen(false);
                    void updateHeroBanner({ mode: 'default', positionX: 50, positionY: 50, zoom: 1 });
                  }}
                  title={t('استعادة المساحة الافتراضية', 'Restore default banner')}
                  aria-label={t('استعادة المساحة الافتراضية', 'Restore default banner')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full ios-glass-floating text-[var(--text-primary)] hover:scale-105 transition-transform"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBannerControlsOpen(false);
                    void updateHeroBanner({ mode: 'hidden' });
                  }}
                  title={t('إزالة الهيدر', 'Hide header')}
                  aria-label={t('إزالة الهيدر', 'Hide header')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full ios-glass-floating text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:scale-105 transition-transform"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            data-tour="dashboard-header"
            role="button"
            tabIndex={0}
            aria-expanded={bannerControlsOpen}
            aria-label={t('مساحة الهيدر والثيم', 'Header & theme space')}
            onClick={() => setBannerControlsOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setBannerControlsOpen((prev) => !prev);
              }
            }}
            className="relative overflow-hidden rounded-[2rem] h-44 sm:h-56 md:h-64 lg:h-72 bg-[#ECEEF1] dark:bg-[#191A1E] border border-black/[0.06] dark:border-white/[0.08] flex flex-col items-center justify-center text-center px-6 cursor-pointer select-none focus-visible:outline-none transition-colors hover:bg-[#E4E7EC] dark:hover:bg-[#1F2127]"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black/[0.05] dark:bg-white/[0.07] text-[var(--text-secondary)] mb-3">
              <ImagePlus className="h-5 w-5" />
            </div>
            <p className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
              {t('هنا صورة الهيدر والثيم', 'Header & Theme Banner')}
            </p>
            <p className="mt-1 text-xs sm:text-[13px] font-medium text-[var(--text-secondary)] max-w-md">
              {t(
                'اضغط هنا لاختيار صورة أو ثيم يناسب مساحتك الشخصية',
                'Tap here to choose a header image or theme for your space'
              )}
            </p>

            {bannerControlsOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute bottom-3 flex flex-wrap items-center gap-2 ${
                  isRtl ? 'left-3' : 'right-3'
                }`}
              >
                <button
                  type="button"
                  disabled={bannerBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    setBannerControlsOpen(false);
                    bannerFileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full ios-glass-floating px-3.5 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:scale-[1.03] transition-transform"
                >
                  <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  <span>
                    {bannerBusy
                      ? t('جارٍ الرفع...', 'Uploading...')
                      : t('رفع صورة', 'Choose photo')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setBannerControlsOpen(false);
                    void updateHeroBanner({ mode: 'hidden' });
                  }}
                  title={t('إخفاء الهيدر', 'Hide header')}
                  aria-label={t('إخفاء الهيدر', 'Hide header')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full ios-glass-floating text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:scale-105 transition-transform"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {bannerError && (
        <p
          role="alert"
          className="rounded-2xl bg-[var(--status-danger-soft)] px-4 py-2 text-xs font-medium text-[var(--status-danger)]"
        >
          {bannerError}
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)] px-5 py-3.5 text-sm text-[var(--status-danger)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void reloadAll()}
            className="font-bold underline"
          >
            {t('إعادة المحاولة', 'Try again')}
          </button>
        </div>
      )}

      {/* 1. Positive Habits Matrix Table */}
      {renderHabitTableCard({
        type: 'positive',
        title: t('جدول العادات الإيجابية', 'Positive Habits'),
        barBackground: '#BCDF45',
        addLabel: t('إضافة عادة إيجابية', 'Add positive habit'),
        gradientClass: 'mindra-positive-gradient',
        habitsList: positiveHabits,
        scrollRef: positiveScrollRef,
        tourId: 'positive-habits',
      })}

      {/* 2. Negative Habits Matrix Table */}
      {renderHabitTableCard({
        type: 'negative',
        title: t('جدول العادات السلبية', 'Negative Habits'),
        barBackground: '#FA757A',
        addLabel: t('إضافة عادة سلبية', 'Add negative habit'),
        gradientClass: 'mindra-negative-gradient',
        habitsList: negativeHabits,
        scrollRef: negativeScrollRef,
        tourId: 'negative-habits',
      })}

      {/* 3. Daily Reflection Sheet */}
      <section
        ref={journalSectionRef}
        className="ios-glass rounded-[2.25rem] p-4 sm:p-7 space-y-4 sm:space-y-5"
      >
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
            {formatBulletArabicDate(selectedJournalDateKey, locale)}
          </h2>
        </div>

        {/* Balanced Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
          <div className="lg:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch min-w-0">
            {/* Notes & Thoughts Inner Card */}
            <div
              data-tour="daily-notes"
              className="min-w-0 rounded-[2rem] bg-[#F8F8F8] dark:bg-[#262629] border border-black/[0.04] dark:border-white/[0.09] p-4 sm:p-5 flex flex-col gap-3.5 transition-colors"
            >
              <h3
                className="text-base sm:text-lg font-extrabold"
                style={{ color: isDark ? '#76DDFF' : '#0A6F91' }}
              >
                {t('الملاحظات والأفكار', 'Notes & Thoughts')}
              </h3>
              <textarea
                ref={noteTextareaRef}
                rows={4}
                maxLength={8000}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                onBlur={() => void flushNoteSave(noteContent)}
                placeholder={t(
                  'اكتب ملاحظاتك، أفكارك، أو أي تفاصيل تود حفظها عن يومك...',
                  'Write your notes, thoughts, or anything worth remembering about today...'
                )}
                aria-label={t('الملاحظات والأفكار', 'Notes & Thoughts')}
                className="w-full min-w-0 flex-1 min-h-[126px] rounded-[28px] ios-input px-5 py-4 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none"
              />
            </div>

            {/* 3 Numbered Gratitude Rows Inner Card */}
            <div className="min-w-0 rounded-[2rem] bg-[#F8F8F8] dark:bg-[#262629] border border-black/[0.04] dark:border-white/[0.09] p-4 sm:p-5 flex flex-col gap-3.5 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <h3
                  className="text-base sm:text-lg font-extrabold"
                  style={{ color: isDark ? '#FFDAE1' : '#C73940' }}
                >
                  {t('أشياء أمتنّ لها اليوم', 'Grateful For Today')}
                </h3>
                {reflectionSaveState !== 'idle' && (
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    {reflectionSaveState === 'saving'
                      ? t('جارٍ الحفظ...', 'Saving...')
                      : reflectionSaveState === 'saved'
                        ? t('تم الحفظ', 'Saved')
                        : t('تعذر الحفظ', 'Save failed')}
                  </span>
                )}
              </div>

              <div className="space-y-2.5 min-w-0">
                {gratitudeLines.map((line, idx) => (
                  <div key={idx} className="flex items-center gap-2.5 w-full min-w-0">
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-extrabold tabular-nums shrink-0"
                      style={getLiquidGlassOrbStyle({
                        lightHex: '#FFDAE1',
                        swatchHex: '#FA757A',
                        selected: false,
                        isDark,
                        idleIconHex: '#C73940',
                      })}
                    >
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      maxLength={240}
                      value={line}
                      onChange={(e) => {
                        const next = [...gratitudeLines];
                        next[idx] = e.target.value;
                        setGratitudeLines(next);
                      }}
                      onBlur={() => commitGratitudeLines(gratitudeLines)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitGratitudeLines(gratitudeLines);
                        }
                      }}
                      placeholder={t('أمتنّ اليوم لـ...', 'Today I am grateful for...')}
                      aria-label={t(`امتنان رقم ${idx + 1}`, `Gratitude item ${idx + 1}`)}
                      className="w-full min-w-0 flex-1 rounded-full ios-input px-4 sm:px-5 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Memorable Moment Single-Line Inner Card */}
            <div className="lg:col-span-2 min-w-0 rounded-[2rem] bg-[#F8F8F8] dark:bg-[#262629] border border-black/[0.04] dark:border-white/[0.09] p-4 sm:p-5 space-y-3 transition-colors">
              <h3
                className="text-base sm:text-lg font-extrabold"
                style={{ color: isDark ? '#D1BFF3' : '#593D94' }}
              >
                {t('لحظة لا تُنسى', 'Memorable Moment')} (
                {formatArabicShortDate(selectedJournalDateKey, locale)})
              </h3>
              <input
                type="text"
                maxLength={240}
                value={momentText}
                onChange={(e) => setMomentText(e.target.value)}
                onBlur={() => commitMomentText(momentText)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitMomentText(momentText);
                  }
                }}
                placeholder={t(
                  'سطر واحد يخلّد أجمل لحظة في هذا اليوم...',
                  'One line to capture the best moment of today...'
                )}
                aria-label={t('لحظة لا تُنسى', 'Memorable Moment')}
                className="w-full min-w-0 rounded-full ios-input px-4 sm:px-5 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none"
              />
            </div>
          </div>

          {/* Unified Smart Single-Space iOS Wellbeing Card (Mood · Energy · Stress) */}
          <div
            data-tour="daily-wellness"
            className="lg:col-span-2 rounded-[1.75rem] bg-[#F9F9F9] dark:bg-[#262629] border border-black/[0.045] dark:border-white/[0.10] p-3.5 sm:px-5 sm:py-4 transition-colors"
          >
            {/* Refined Native Apple iOS Single-Line Segmented Control for iPhone, Fold & iPad Portrait */}
            <div className="lg:hidden space-y-4">
              <div
                role="tablist"
                aria-label={t('حالة اليوم', 'Daily check-in')}
                className="relative grid grid-cols-3 items-center h-10 rounded-full p-[3px] bg-black/[0.045] dark:bg-white/[0.14]"
              >
                {(
                  [
                    {
                      key: 'mood' as const,
                      label: t('المزاج', 'Mood'),
                      dotHex: activeMoodObj?.swatchHex,
                    },
                    {
                      key: 'energy' as const,
                      label: t('الطاقة', 'Energy'),
                      dotHex: activeEnergyObj?.swatchHex,
                    },
                    {
                      key: 'stress' as const,
                      label: t('التوتر', 'Stress'),
                      dotHex: activeStressObj?.swatchHex,
                    },
                  ] as const
                ).map((tab, idx, arr) => {
                  const isActive = activeWellbeingTab === tab.key;
                  const nextTab = arr[idx + 1];
                  const showDivider =
                    Boolean(nextTab) &&
                    !isActive &&
                    activeWellbeingTab !== nextTab?.key;

                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveWellbeingTab(tab.key)}
                      className={`relative flex h-full w-full items-center justify-center rounded-full px-2 text-[13px] leading-none whitespace-nowrap transition-colors duration-150 ${
                        isActive
                          ? 'font-bold text-black'
                          : 'font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="mindra-wellbeing-segment-thumb"
                          transition={{
                            type: 'spring',
                            stiffness: 480,
                            damping: 36,
                            mass: 0.78,
                          }}
                          aria-hidden="true"
                          className="absolute inset-0 z-0 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.10),0_0.5px_1.5px_rgba(0,0,0,0.06)] dark:shadow-[0_2px_10px_rgba(0,0,0,0.45)]"
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
                        {tab.dotHex && (
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0 transition-transform"
                            style={{ backgroundColor: tab.dotHex }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{tab.label}</span>
                      </span>
                      {showDivider && (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute z-10 top-1/2 -translate-y-1/2 h-3.5 w-px bg-[var(--border-strong)] opacity-55 ${
                            isRtl ? 'left-0' : 'right-0'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <motion.div
                key={activeWellbeingTab}
                initial={{ opacity: 0.4, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="min-h-[68px] flex items-center"
              >
                {activeWellbeingTab === 'mood' && (
                  <div className="grid w-full grid-cols-5 gap-1">
                    {MOOD_CIRCLES.map((card) => {
                      const selected = metricForDate.mood === card.value;
                      return (
                        <button
                          key={card.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            void persistReflection({ mood: selected ? '' : card.value })
                          }
                          className="flex min-w-0 flex-col items-center justify-center gap-1.5 py-0.5 group active:scale-95 transition-transform"
                        >
                          <span
                            className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-150 ${
                              selected ? 'scale-108' : 'group-hover:scale-105'
                            }`}
                            style={getLiquidGlassOrbStyle({
                              lightHex: card.lightHex,
                              swatchHex: card.swatchHex,
                              selected,
                              isDark,
                              selectedIconHex: card.contrastIconHex,
                              idleIconHex: card.textLightHex,
                            })}
                          >
                            {card.icon === 'smile' ? (
                              <Smile className="h-[18px] w-[18px]" />
                            ) : card.icon === 'meh' ? (
                              <Meh className="h-[18px] w-[18px]" />
                            ) : (
                              <Frown className="h-[18px] w-[18px]" />
                            )}
                          </span>
                          <span
                            className={`max-w-full truncate text-[10.5px] sm:text-[11px] leading-tight whitespace-nowrap ${
                              selected
                                ? 'font-extrabold'
                                : 'font-medium text-[var(--text-secondary)]'
                            }`}
                            style={
                              selected
                                ? { color: isDark ? card.textDarkHex : card.textLightHex }
                                : undefined
                            }
                          >
                            {t(card.label, card.labelEn)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeWellbeingTab === 'energy' && (
                  <div className="grid w-full grid-cols-3 gap-2">
                    {ENERGY_META.map((opt) => {
                      const selected = metricForDate.energyLevel === opt.value;
                      const levelTextColor = isDark ? opt.textDark : opt.textLight;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            void persistReflection({ energyLevel: selected ? '' : opt.value })
                          }
                          className="flex min-w-0 flex-col items-center justify-center gap-1.5 py-0.5 group active:scale-95 transition-transform"
                        >
                          <span
                            className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-150 ${
                              selected ? 'scale-108' : 'group-hover:scale-105'
                            }`}
                            style={getLiquidGlassOrbStyle({
                              lightHex: opt.lightHex,
                              swatchHex: opt.swatchHex,
                              selected,
                              isDark,
                              selectedIconHex: opt.contrastIconHex,
                              idleIconHex: opt.textLight,
                            })}
                          >
                            {opt.value === 'high' ? (
                              <SignalHigh className="h-[18px] w-[18px]" />
                            ) : opt.value === 'medium' ? (
                              <SignalMedium className="h-[18px] w-[18px]" />
                            ) : (
                              <SignalLow className="h-[18px] w-[18px]" />
                            )}
                          </span>
                          <span
                            className={`max-w-full truncate text-[11px] leading-tight whitespace-nowrap ${
                              selected
                                ? 'font-extrabold'
                                : 'font-medium text-[var(--text-secondary)]'
                            }`}
                            style={selected ? { color: levelTextColor } : undefined}
                          >
                            {t(opt.label, opt.labelEn)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeWellbeingTab === 'stress' && (
                  <div className="grid w-full grid-cols-3 gap-2">
                    {STRESS_META.map((opt) => {
                      const selected = metricForDate.stressLevel === opt.value;
                      const levelTextColor = isDark ? opt.textDark : opt.textLight;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            void persistReflection({ stressLevel: selected ? '' : opt.value })
                          }
                          className="flex min-w-0 flex-col items-center justify-center gap-1.5 py-0.5 group active:scale-95 transition-transform"
                        >
                          <span
                            className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-150 ${
                              selected ? 'scale-108' : 'group-hover:scale-105'
                            }`}
                            style={getLiquidGlassOrbStyle({
                              lightHex: opt.lightHex,
                              swatchHex: opt.swatchHex,
                              selected,
                              isDark,
                              selectedIconHex: opt.contrastIconHex,
                              idleIconHex: opt.textLight,
                            })}
                          >
                            {opt.value === 'low' && selected ? (
                              <Minus className="h-[18px] w-[18px]" />
                            ) : (
                              <Activity className="h-[18px] w-[18px]" />
                            )}
                          </span>
                          <span
                            className={`max-w-full truncate text-[11px] leading-tight whitespace-nowrap ${
                              selected
                                ? 'font-extrabold'
                                : 'font-medium text-[var(--text-secondary)]'
                            }`}
                            style={selected ? { color: levelTextColor } : undefined}
                          >
                            {t(opt.label, opt.labelEn)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            </div>

            {/* Unified Single-Row Horizontal iOS Bar for iPad Landscape & Mac */}
            <div className="hidden lg:grid lg:grid-cols-[5fr_auto_3fr_auto_3fr] lg:items-center lg:gap-5">
              {/* Mood */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-xs font-extrabold text-[var(--text-secondary)]">
                    {t('المزاج', 'Mood')}
                  </h3>
                  {activeMoodObj && (
                    <span
                      className="text-[11px] font-extrabold"
                      style={{
                        color: isDark ? activeMoodObj.textDarkHex : activeMoodObj.textLightHex,
                      }}
                    >
                      {t(activeMoodObj.label, activeMoodObj.labelEn)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {MOOD_CIRCLES.map((card) => {
                    const selected = metricForDate.mood === card.value;
                    return (
                      <button
                        key={card.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          void persistReflection({ mood: selected ? '' : card.value })
                        }
                        className="flex flex-col items-center justify-center gap-1.5 group active:scale-95 transition-transform"
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 ${
                            selected ? 'scale-110' : 'group-hover:scale-105'
                          }`}
                          style={getLiquidGlassOrbStyle({
                            lightHex: card.lightHex,
                            swatchHex: card.swatchHex,
                            selected,
                            isDark,
                            selectedIconHex: card.contrastIconHex,
                            idleIconHex: card.textLightHex,
                          })}
                        >
                          {card.icon === 'smile' ? (
                            <Smile className="h-[18px] w-[18px]" />
                          ) : card.icon === 'meh' ? (
                            <Meh className="h-[18px] w-[18px]" />
                          ) : (
                            <Frown className="h-[18px] w-[18px]" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] leading-tight whitespace-nowrap ${
                            selected
                              ? 'font-extrabold'
                              : 'font-medium text-[var(--text-secondary)]'
                          }`}
                          style={
                            selected
                              ? { color: isDark ? card.textDarkHex : card.textLightHex }
                              : undefined
                          }
                        >
                          {t(card.label, card.labelEn)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <span className="h-14 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

              {/* Energy */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-xs font-extrabold text-[var(--text-secondary)]">
                    {t('الطاقة', 'Energy')}
                  </h3>
                  {activeEnergyObj && (
                    <span
                      className="text-[11px] font-extrabold"
                      style={{
                        color: isDark ? activeEnergyObj.textDark : activeEnergyObj.textLight,
                      }}
                    >
                      {t(activeEnergyObj.label, activeEnergyObj.labelEn)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {ENERGY_META.map((opt) => {
                    const selected = metricForDate.energyLevel === opt.value;
                    const levelTextColor = isDark ? opt.textDark : opt.textLight;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          void persistReflection({ energyLevel: selected ? '' : opt.value })
                        }
                        className="flex flex-col items-center justify-center gap-1.5 group active:scale-95 transition-transform"
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 ${
                            selected ? 'scale-110' : 'group-hover:scale-105'
                          }`}
                          style={getLiquidGlassOrbStyle({
                            lightHex: opt.lightHex,
                            swatchHex: opt.swatchHex,
                            selected,
                            isDark,
                            selectedIconHex: opt.contrastIconHex,
                            idleIconHex: opt.textLight,
                          })}
                        >
                          {opt.value === 'high' ? (
                            <SignalHigh className="h-[18px] w-[18px]" />
                          ) : opt.value === 'medium' ? (
                            <SignalMedium className="h-[18px] w-[18px]" />
                          ) : (
                            <SignalLow className="h-[18px] w-[18px]" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] leading-tight whitespace-nowrap ${
                            selected
                              ? 'font-extrabold'
                              : 'font-medium text-[var(--text-secondary)]'
                          }`}
                          style={selected ? { color: levelTextColor } : undefined}
                        >
                          {t(opt.label, opt.labelEn)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <span className="h-14 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

              {/* Stress */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h3 className="text-xs font-extrabold text-[var(--text-secondary)]">
                    {t('التوتر', 'Stress')}
                  </h3>
                  {activeStressObj && (
                    <span
                      className="text-[11px] font-extrabold"
                      style={{
                        color: isDark ? activeStressObj.textDark : activeStressObj.textLight,
                      }}
                    >
                      {t(activeStressObj.label, activeStressObj.labelEn)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {STRESS_META.map((opt) => {
                    const selected = metricForDate.stressLevel === opt.value;
                    const levelTextColor = isDark ? opt.textDark : opt.textLight;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          void persistReflection({ stressLevel: selected ? '' : opt.value })
                        }
                        className="flex flex-col items-center justify-center gap-1.5 group active:scale-95 transition-transform"
                      >
                        <span
                          className={`flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 ${
                            selected ? 'scale-110' : 'group-hover:scale-105'
                          }`}
                          style={getLiquidGlassOrbStyle({
                            lightHex: opt.lightHex,
                            swatchHex: opt.swatchHex,
                            selected,
                            isDark,
                            selectedIconHex: opt.contrastIconHex,
                            idleIconHex: opt.textLight,
                          })}
                        >
                          {opt.value === 'low' && selected ? (
                            <Minus className="h-[18px] w-[18px]" />
                          ) : (
                            <Activity className="h-[18px] w-[18px]" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] leading-tight whitespace-nowrap ${
                            selected
                              ? 'font-extrabold'
                              : 'font-medium text-[var(--text-secondary)]'
                          }`}
                          style={selected ? { color: levelTextColor } : undefined}
                        >
                          {t(opt.label, opt.labelEn)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Portal: Habit Row Context Menu */}
      {habitMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={habitMenuRef}
            data-habit-menu-portal="true"
            role="menu"
            aria-label={t(`خيارات ${habitMenu.habit.title}`, `Options for ${habitMenu.habit.title}`)}
            style={{
              position: 'fixed',
              top: `${habitMenu.top}px`,
              left: `${habitMenu.left}px`,
              width: '182px',
            }}
            className="z-[120] rounded-2xl ios-glass-floating p-2 text-xs space-y-0.5"
          >
            <button
              type="button"
              onClick={() => {
                const targetHabit = habitMenu.habit;
                setHabitMenu(null);
                setEditingHabit(targetHabit);
                setHabitModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              <Edit3 className="h-4 w-4" />
              <span>{t('تعديل', 'Edit')}</span>
            </button>
            <button
              type="button"
              disabled={habitMenu.index === 0}
              onClick={() => {
                const targetId = habitMenu.habit.id;
                setHabitMenu(null);
                void moveHabitOrder(targetId, 'up');
              }}
              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35"
            >
              <ArrowUp className="h-4 w-4" />
              <span>{t('تحريك للأعلى', 'Move up')}</span>
            </button>
            <button
              type="button"
              disabled={habitMenu.index >= habitMenu.total - 1}
              onClick={() => {
                const targetId = habitMenu.habit.id;
                setHabitMenu(null);
                void moveHabitOrder(targetId, 'down');
              }}
              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-35"
            >
              <ArrowDown className="h-4 w-4" />
              <span>{t('تحريك للأسفل', 'Move down')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targetId = habitMenu.habit.id;
                setHabitMenu(null);
                void setHabitArchived(targetId, true);
              }}
              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              <Archive className="h-4 w-4" />
              <span>{t('أرشفة', 'Archive')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const targetHabit = habitMenu.habit;
                setHabitMenu(null);
                setDeletingHabit(targetHabit);
              }}
              className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
            >
              <Trash2 className="h-4 w-4" />
              <span>{t('حذف', 'Delete')}</span>
            </button>
          </div>,
          document.body
        )}

      <HabitStatusScrollPicker
        open={Boolean(selectedCell)}
        habit={selectedCell?.habit ?? null}
        dateKey={selectedCell?.dateKey ?? ''}
        currentStatus={
          selectedCell
            ? entryMap.get(`${selectedCell.habit.id}_${selectedCell.dateKey}`)?.status
            : undefined
        }
        anchorRect={selectedCell?.anchorRect ?? null}
        isDark={isDark}
        onConfirm={handleConfirmSelectedCellStatus}
        onClose={() => setSelectedCell(null)}
      />

      <HabitModal
        open={habitModalOpen}
        initialHabit={editingHabit}
        defaultType={habitModalType}
        weekStartsOn={weekStartsOn}
        onClose={() => {
          setHabitModalOpen(false);
          setEditingHabit(null);
        }}
        onSubmit={handleSaveHabit}
      />

      <ConfirmDialog
        open={Boolean(deletingHabit)}
        title={t('حذف العادة', 'Delete habit')}
        description={t(
          `هل تريد حذف عادة «${deletingHabit?.title ?? ''}» وسجل إنجازها بالكامل؟ لا يمكن التراجع عن هذا الإجراء.`,
          `Delete "${deletingHabit?.title ?? ''}" and its entire history? This cannot be undone.`
        )}
        confirmLabel={t('حذف نهائي', 'Delete permanently')}
        danger
        onConfirm={async () => {
          if (deletingHabit) {
            await removeHabit(deletingHabit.id);
            setDeletingHabit(null);
          }
        }}
        onCancel={() => setDeletingHabit(null)}
      />
    </div>
  );
};

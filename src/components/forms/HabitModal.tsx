import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import { useTheme } from '../../contexts/ThemeContext';
import { getOrderedWeekdays } from '../../lib/dateUtils';
import { PASTEL_COLOR_LIST } from '../../lib/pastelPalette';
import type {
  Habit,
  HabitColor,
  HabitFormValues,
  HabitFrequencyType,
  HabitType,
} from '../../types/habit';
import type { WeekStartDay } from '../../types/user';

interface HabitModalProps {
  open: boolean;
  initialHabit?: Habit | null;
  defaultType?: HabitType;
  weekStartsOn: WeekStartDay;
  onClose: () => void;
  onSubmit: (values: HabitFormValues) => Promise<void>;
}

const DEFAULT_VALUES: HabitFormValues = {
  title: '',
  description: '',
  type: 'positive',
  color: 'mistyBlue',
  frequencyType: 'daily',
  targetDays: [6, 0, 1, 2, 3],
  weeklyTarget: 2,
  isMain: false,
};

export const HabitModal: React.FC<HabitModalProps> = ({
  open,
  initialHabit,
  defaultType = 'positive',
  weekStartsOn,
  onClose,
  onSubmit,
}) => {
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const isDark = theme === 'dark';
  const [values, setValues] = useState<HabitFormValues>(DEFAULT_VALUES);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const orderedWeekdays = getOrderedWeekdays(weekStartsOn, locale);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);
    if (initialHabit) {
      setValues({
        title: initialHabit.title,
        description: initialHabit.description,
        type: initialHabit.type,
        color: initialHabit.color,
        frequencyType: initialHabit.frequencyType,
        targetDays:
          initialHabit.targetDays.length > 0 ? initialHabit.targetDays : [6, 0, 1, 2, 3],
        weeklyTarget: initialHabit.weeklyTarget || 2,
        isMain: initialHabit.isMain,
      });
    } else {
      setValues({
        ...DEFAULT_VALUES,
        type: defaultType,
        color: defaultType === 'negative' ? 'rose' : 'mistyBlue',
      });
    }
  }, [defaultType, initialHabit, open]);

  if (!open) return null;

  const toggleDay = (dayIndex: number) => {
    setValues((prev) => {
      const exists = prev.targetDays.includes(dayIndex);
      const next = exists
        ? prev.targetDays.filter((d) => d !== dayIndex)
        : [...prev.targetDays, dayIndex];
      return { ...prev, targetDays: next };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanTitle = values.title.trim();
    if (!cleanTitle) {
      setError(t('يرجى كتابة اسم العادة.', 'Please enter a habit name.'));
      return;
    }
    if (values.frequencyType === 'specific_days' && values.targetDays.length === 0) {
      setError(
        t(
          'اختر يومًا واحدًا على الأقل عند تحديد أيام مخصصة.',
          'Choose at least one day for custom schedules.'
        )
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        ...values,
        title: cleanTitle,
        description: values.description.trim(),
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('تعذر حفظ العادة.', 'Could not save habit.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const knobTransform = isRtl
    ? values.isMain
      ? '-translate-x-[22px]'
      : '-translate-x-[3px]'
    : values.isMain
      ? 'translate-x-[22px]'
      : 'translate-x-[3px]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="habit-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-[420px] sm:max-w-[480px] max-h-[82dvh] sm:max-h-[86dvh] flex flex-col overflow-hidden rounded-[2rem] bg-white dark:bg-[#161618] ring-1 ring-black/[0.06] dark:ring-white/10 shadow-[0_24px_64px_rgba(0,0,0,0.16)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.68)]">
        {/* Compact Sticky Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-3 bg-white dark:bg-[#161618] border-b border-black/[0.05] dark:border-white/[0.08] shrink-0">
          <h2
            id="habit-modal-title"
            className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]"
          >
            {initialHabit
              ? t('تعديل العادة', 'Edit habit')
              : t('إضافة عادة جديدة', 'Add new habit')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('إغلاق النافذة', 'Close modal')}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F5F5F5] dark:bg-white/[0.08] text-[var(--accent-primary)] hover:scale-105 transition-transform shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 bg-white dark:bg-[#161618]"
        >
          {/* Habit Name */}
          <div>
            <label
              htmlFor="habit-title"
              className="block text-xs sm:text-sm font-bold text-[var(--text-primary)] mb-1.5"
            >
              {t('اسم العادة', 'Habit name')}
            </label>
            <input
              id="habit-title"
              type="text"
              maxLength={100}
              required
              autoFocus
              value={values.title}
              onChange={(e) => setValues((p) => ({ ...p, title: e.target.value }))}
              placeholder={t(
                'مثال: القراءة ٢٠ دقيقة أو تمرين المقاومة',
                'e.g. Read 20 minutes or strength workout'
              )}
              className="w-full min-w-0 rounded-2xl ios-input px-3.5 py-2.5 text-sm font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none"
            />
          </div>

          {/* Habit Type */}
          <div>
            <span className="block text-xs sm:text-sm font-bold text-[var(--text-primary)] mb-1.5">
              {t('نوع العادة', 'Habit type')}
            </span>
            <div className="relative grid grid-cols-2 p-1 rounded-full ios-segment-track">
              {(
                [
                  { value: 'positive' as HabitType, label: t('إيجابية', 'Positive') },
                  { value: 'negative' as HabitType, label: t('سلبية', 'Negative') },
                ] as const
              ).map((opt) => {
                const active = values.type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setValues((p) => ({ ...p, type: opt.value }))}
                    className={`relative min-h-[38px] rounded-full px-2.5 py-1.5 text-xs sm:text-sm font-bold transition-colors duration-200 whitespace-nowrap truncate ${
                      active
                        ? 'text-[var(--accent-gradient-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="habit-modal-type-thumb"
                        transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
                        aria-hidden="true"
                        className="absolute inset-0 z-0 rounded-full mindra-gradient-bg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Frequency Type */}
          <div>
            <span className="block text-xs sm:text-sm font-bold text-[var(--text-primary)] mb-1.5">
              {t('تكرار العادة', 'Frequency')}
            </span>
            <div className="relative grid grid-cols-3 p-1 rounded-full ios-segment-track">
              {(
                [
                  { value: 'daily', label: t('يوميًا', 'Daily') },
                  { value: 'weekly_target', label: t('أسبوعيًا', 'Weekly') },
                  { value: 'specific_days', label: t('أيام محددة', 'Custom') },
                ] as Array<{ value: HabitFrequencyType; label: string }>
              ).map((opt) => {
                const active = values.frequencyType === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setValues((p) => ({
                        ...p,
                        frequencyType: opt.value,
                        weeklyTarget:
                          opt.value === 'weekly_target' ? p.weeklyTarget || 2 : p.weeklyTarget,
                      }))
                    }
                    className={`relative min-h-[36px] rounded-full px-1.5 py-1.5 text-[11px] sm:text-xs font-bold transition-colors duration-200 whitespace-nowrap truncate ${
                      active
                        ? 'text-[var(--accent-gradient-fg)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="habit-modal-freq-thumb"
                        transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.72 }}
                        aria-hidden="true"
                        className="absolute inset-0 z-0 rounded-full mindra-gradient-bg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {values.frequencyType === 'specific_days' && (
              <div className="mt-2.5 grid grid-cols-7 gap-1">
                {orderedWeekdays.map((wd) => {
                  const selected = values.targetDays.includes(wd.dayIndex);
                  return (
                    <button
                      key={wd.dayIndex}
                      type="button"
                      onClick={() => toggleDay(wd.dayIndex)}
                      aria-pressed={selected}
                      title={wd.label}
                      className={`min-h-[36px] rounded-xl text-[11px] font-bold transition-all ${
                        selected
                          ? 'mindra-gradient-bg shadow-xs'
                          : 'ios-glass-subtle text-[var(--text-secondary)]'
                      }`}
                    >
                      {wd.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {values.frequencyType === 'weekly_target' && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl ios-glass-subtle px-3 py-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {t('عدد المرات أسبوعيًا:', 'Times per week:')}
                </span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5, 6, 7].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setValues((p) => ({ ...p, weeklyTarget: num }))}
                      className={`h-7 w-7 rounded-full text-xs font-bold tabular-nums transition-all ${
                        values.weeklyTarget === num
                          ? 'mindra-gradient-bg shadow-xs'
                          : 'ios-glass-subtle text-[var(--text-secondary)]'
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 8 Curated Color Orbs */}
          <div>
            <span className="block text-xs sm:text-sm font-bold text-[var(--text-primary)] mb-2.5">
              {t('لون التمييز', 'Color')}
            </span>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 justify-items-center sm:justify-items-start">
              {PASTEL_COLOR_LIST.map((c) => {
                const active = values.color === c.key;
                const colorLabel = locale === 'en' ? c.key : c.labelAr;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setValues((p) => ({ ...p, color: c.key as HabitColor }))}
                    aria-label={colorLabel}
                    aria-pressed={active}
                    title={colorLabel}
                    className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
                      active ? 'scale-105' : 'hover:scale-105 active:scale-95'
                    }`}
                    style={{
                      backgroundColor: c.swatchHex,
                      boxShadow: active
                        ? `0 0 0 2px ${isDark ? '#161618' : '#FFFFFF'}, 0 0 0 4px ${c.swatchHex}, 0 4px 12px ${c.swatchHex}55`
                        : 'inset 0 0 0 1px rgba(0, 0, 0, 0.08)',
                    }}
                  >
                    {active && (
                      <Check
                        className="h-4 w-4 sm:h-[18px] sm:w-[18px]"
                        style={{ color: c.contrastTextHex }}
                        strokeWidth={3}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Native iOS Pill Toggle Switch */}
          <div className="flex items-center justify-between gap-3 rounded-2xl px-1 py-1">
            <span
              id="habit-main-toggle-label"
              className="text-xs sm:text-sm font-bold text-[var(--text-primary)]"
            >
              {t(
                'تمييز كعادة رئيسية في صفحة العادات',
                'Highlight as a core habit'
              )}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={values.isMain}
              aria-labelledby="habit-main-toggle-label"
              onClick={() => setValues((p) => ({ ...p, isMain: !p.isMain }))}
              className={`relative inline-flex h-[28px] w-[48px] shrink-0 items-center rounded-full transition-colors duration-200 ${
                values.isMain ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-[22px] w-[22px] rounded-full bg-[var(--bg-surface)] shadow-sm transition-transform duration-200 ${knobTransform}`}
              />
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-2xl bg-[var(--status-danger-soft)] px-3.5 py-2 text-xs text-[var(--status-danger)]"
            >
              {error}
            </p>
          )}

          {/* Submit & Cancel Buttons */}
          <div className="grid grid-cols-3 gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="col-span-2 min-h-[42px] rounded-full mindra-positive-gradient px-5 py-2 text-xs sm:text-sm font-bold shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity whitespace-nowrap"
            >
              {submitting
                ? t('جارٍ الحفظ...', 'Saving...')
                : initialHabit
                  ? t('حفظ التعديلات', 'Save changes')
                  : t('إضافة العادة', 'Add habit')}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[42px] rounded-full ios-glass-subtle px-3 py-2 text-xs sm:text-sm font-bold text-[var(--text-primary)] hover:opacity-90 transition-all whitespace-nowrap"
            >
              {t('إلغاء', 'Cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

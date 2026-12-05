import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Flame,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { BrandLoader } from '../components/common/BrandLoader';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState } from '../components/common/EmptyState';
import { HabitModal } from '../components/forms/HabitModal';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { useHabits } from '../hooks/useHabits';
import {
  formatArabicMonthYear,
  getMonthDateKeys,
  shiftMonthKey,
  toLocalDateKey,
  toLocalMonthKey,
} from '../lib/dateUtils';
import { formatHabitFrequencyLabel } from '../lib/habitSchedule';
import { getLiquidGlassOrbStyle, getLiquidGlassPillStyle } from '../lib/liquidGlass';
import { PASTEL_PALETTE } from '../lib/pastelPalette';
import type { Habit, HabitFormValues, HabitType } from '../types/habit';

export const HabitsPage: React.FC = () => {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const { loading } = useMindraData();
  const isDark = theme === 'dark';
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;
  const todayKey = toLocalDateKey();
  const currentMonthKey = toLocalMonthKey();

  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const monthDates = useMemo(() => getMonthDateKeys(monthKey), [monthKey]);
  const monthStartKey = monthDates[0];
  const monthEndKey = monthDates[monthDates.length - 1];

  const {
    habits,
    activeHabits,
    archivedHabits,
    addHabit,
    editHabit,
    setHabitArchived,
    setHabitMain,
    moveHabitOrder,
    removeHabit,
    getHabitStreak,
    getHabitAdherence,
  } = useHabits(todayKey);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDefaultType, setModalDefaultType] = useState<HabitType>('positive');
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [deletingHabit, setDeletingHabit] = useState<Habit | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const positiveHabits = useMemo(
    () => activeHabits.filter((h) => h.type === 'positive'),
    [activeHabits]
  );
  const negativeHabits = useMemo(
    () => activeHabits.filter((h) => h.type === 'negative'),
    [activeHabits]
  );

  const handleOpenNew = (type: HabitType) => {
    setEditingHabit(null);
    setModalDefaultType(type);
    setModalOpen(true);
  };

  const handleSaveHabit = async (values: HabitFormValues) => {
    if (editingHabit) {
      await editHabit(editingHabit.id, values);
    } else {
      await addHabit(values);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingHabit || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await removeHabit(deletingHabit.id);
      setDeletingHabit(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loading && habits.length === 0) {
    return <BrandLoader label={t('جارٍ تحميل العادات...', 'Loading habits...')} />;
  }

  const renderHabitCard = (habit: Habit, index: number, listLength: number) => {
    const palette = PASTEL_PALETTE[habit.color];
    const streak = getHabitStreak(habit.id);
    const adherence = getHabitAdherence(habit.id, monthStartKey, monthEndKey);
    const rate = adherence.adherenceRate ?? 0;
    const canReorder = !habit.archived;

    return (
      <article
        key={habit.id}
        className="ios-glass rounded-[2rem] p-5 sm:p-6 flex flex-col justify-between gap-4"
      >
        {/* Top Row: Habit Title + Frequency + Main pill and % */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2.5">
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
              <h3 className="text-lg font-extrabold text-[var(--text-primary)] truncate">
                {habit.title}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span>{formatHabitFrequencyLabel(habit, locale)}</span>
              {habit.isMain && (
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={getLiquidGlassPillStyle(
                    palette.bgHex,
                    palette.swatchHex,
                    palette.accessibleTextLightHex,
                    isDark,
                    true
                  )}
                >
                  {t('رئيسية', 'Core')}
                </span>
              )}
            </div>
          </div>

          <p
            className="text-2xl font-extrabold leading-none tabular-nums shrink-0"
            style={{
              color: isDark ? palette.accessibleTextDarkHex : palette.accessibleTextLightHex,
            }}
          >
            {adherence.adherenceRate !== null ? `${rate}%` : '0%'}
          </p>
        </div>

        {/* Full-Width Clean Apple iOS Progress Bar */}
        <div className="space-y-2.5">
          <div
            className="h-2.5 w-full rounded-full overflow-hidden"
            style={{
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : `${palette.bgHex}88`,
            }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${adherence.adherenceRate !== null ? rate : 0}%`,
                background: `linear-gradient(90deg, ${palette.gradientStops[0]} 0%, ${palette.gradientStops[1]} 50%, ${palette.gradientStops[2]} 100%)`,
              }}
            />
          </div>

          <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] tabular-nums">
            <span>
              {adherence.completedDays} / {adherence.dueDays} {t('يوم', 'days')}
            </span>
            <span className="inline-flex items-center gap-1">
              <Flame className="h-4 w-4 text-[var(--status-warning)]" />
              <span>
                {streak.currentStreak} {t('أيام', 'd')}
              </span>
            </span>
          </div>
        </div>

        {/* Divider & Actions */}
        <div className="pt-3.5 border-t border-[var(--glass-border)] space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void setHabitMain(habit.id, !habit.isMain)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-all whitespace-nowrap ${
                habit.isMain
                  ? 'mindra-positive-gradient shadow-xs'
                  : 'ios-glass-subtle text-[var(--text-primary)] hover:opacity-90'
              }`}
            >
              <Star className="h-3.5 w-3.5" />
              <span>{habit.isMain ? t('رئيسية', 'Core') : t('تعيين كرئيسية', 'Mark as core')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingHabit(habit);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full ios-glass-subtle px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:opacity-90 transition-all whitespace-nowrap"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{t('تعديل', 'Edit')}</span>
            </button>
          </div>

          <div className="flex items-center justify-end gap-2">
            {canReorder && (
              <>
                <button
                  type="button"
                  onClick={() => void moveHabitOrder(habit.id, 'up')}
                  disabled={index === 0}
                  aria-label={t('نقل للأعلى', 'Move up')}
                  className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-30 transition-colors"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void moveHabitOrder(habit.id, 'down')}
                  disabled={index === listLength - 1}
                  aria-label={t('نقل للأسفل', 'Move down')}
                  className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-subtle)] disabled:opacity-30 transition-colors"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void setHabitArchived(habit.id, !habit.archived)}
              aria-label={
                habit.archived
                  ? t('إلغاء الأرشفة', 'Unarchive habit')
                  : t('أرشفة العادة', 'Archive habit')
              }
              title={habit.archived ? t('إلغاء الأرشفة', 'Unarchive') : t('أرشفة', 'Archive')}
              className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--accent-primary)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
            >
              {habit.archived ? (
                <ArchiveRestore className="h-4 w-4" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setDeletingHabit(habit)}
              aria-label={t(`حذف ${habit.title}`, `Delete ${habit.title}`)}
              className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)] transition-colors"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
            {t('العادات', 'Habits')}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
            {t(
              'تنظيم العادات بتكرار مرن يناسب أسبوعك مع نسب إنجاز تحفزك للاستمرار',
              'Organize flexible habits around your week with encouraging completion insights'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleOpenNew('positive')}
              className="touch-target inline-flex items-center gap-2 rounded-full mindra-positive-gradient px-5 py-2.5 text-sm font-bold shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{t('عادة إيجابية', 'Positive habit')}</span>
            </button>

            <button
              type="button"
              onClick={() => handleOpenNew('negative')}
              className="touch-target inline-flex items-center gap-2 rounded-full mindra-negative-gradient px-5 py-2.5 text-sm font-bold shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>{t('عادة سلبية', 'Negative habit')}</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1 rounded-full ios-glass-floating p-1">
            <button
              type="button"
              onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))}
              aria-label={t('الشهر السابق', 'Previous month')}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              {isRtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
            <span className="px-2 text-xs font-bold text-[var(--text-secondary)] whitespace-nowrap">
              {formatArabicMonthYear(monthKey, locale)}
            </span>
            <button
              type="button"
              onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))}
              aria-label={t('الشهر التالي', 'Next month')}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
            >
              {isRtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* All Habits Grouped into Positive & Negative */}
      {habits.length === 0 ? (
        <EmptyState
          icon={<Plus className="h-6 w-6" />}
          title={t('لا توجد عادات مضافة بعد', 'No habits added yet')}
          description={t(
            'ابدأ بعادة واحدة واضحة وممكنة يوميًا أو في أيام محددة من الأسبوع.',
            'Start with one clear, realistic habit daily or on chosen days of the week.'
          )}
          actionLabel={t('إضافة أول عادة', 'Add your first habit')}
          onAction={() => handleOpenNew('positive')}
        />
      ) : (
        <div className="space-y-8">
          <section className="space-y-3.5">
            <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
              {t('العادات الإيجابية', 'Positive habits')} ({positiveHabits.length})
            </h2>
            {positiveHabits.length === 0 ? (
              <div className="ios-glass rounded-[2rem] px-6 py-7 text-center text-sm text-[var(--text-muted)]">
                {t('لا توجد عادات إيجابية مضافة حاليًا.', 'No positive habits added yet.')}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {positiveHabits.map((h, i) => renderHabitCard(h, i, positiveHabits.length))}
              </div>
            )}
          </section>

          <section className="space-y-3.5">
            <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
              {t('العادات السلبية', 'Negative habits')} ({negativeHabits.length})
            </h2>
            {negativeHabits.length === 0 ? (
              <div className="ios-glass rounded-[2rem] px-6 py-7 text-center text-sm text-[var(--text-muted)]">
                {t('لا توجد عادات سلبية مضافة حاليًا.', 'No negative habits added yet.')}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {negativeHabits.map((h, i) => renderHabitCard(h, i, negativeHabits.length))}
              </div>
            )}
          </section>

          {archivedHabits.length > 0 && (
            <section className="space-y-3.5">
              <h2 className="text-lg font-extrabold text-[var(--text-secondary)]">
                {t('العادات المؤرشفة', 'Archived habits')} ({archivedHabits.length})
              </h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {archivedHabits.map((h, i) => renderHabitCard(h, i, archivedHabits.length))}
              </div>
            </section>
          )}
        </div>
      )}

      <HabitModal
        open={modalOpen}
        initialHabit={editingHabit}
        defaultType={modalDefaultType}
        weekStartsOn={weekStartsOn}
        onClose={() => {
          setModalOpen(false);
          setEditingHabit(null);
        }}
        onSubmit={handleSaveHabit}
      />

      <ConfirmDialog
        open={Boolean(deletingHabit)}
        title={t('حذف العادة', 'Delete habit')}
        description={t(
          `هل تريد حذف عادة «${deletingHabit?.title ?? ''}» وسجل إنجازها بالكامل؟ لا يمكن التراجع عن هذا الإجراء.`,
          `Delete "${deletingHabit?.title ?? ''}" and its entire history? This action cannot be undone.`
        )}
        confirmLabel={t('حذف نهائي', 'Delete permanently')}
        danger
        busy={deleteBusy}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeletingHabit(null)}
      />
    </div>
  );
};

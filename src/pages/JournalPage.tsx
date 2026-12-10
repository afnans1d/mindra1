import React, { useMemo, useState } from 'react';
import { Edit3, Search, Sparkles, Trash2 } from 'lucide-react';
import { BrandLoader } from '../components/common/BrandLoader';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useLocale } from '../contexts/LocaleContext';
import { useMindraData } from '../contexts/MindraDataContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../hooks/useAuth';
import { useJournal } from '../hooks/useJournal';
import {
  formatArabicFullDate,
  formatArabicMonthYear,
  getWeekDateKeys,
  toLocalDateKey,
  toLocalMonthKey,
} from '../lib/dateUtils';
import { getLiquidGlassPillStyle } from '../lib/liquidGlass';
import type { GratitudeItem, JournalNote, MomentItem } from '../types/journal';

type ArchivePeriodFilter = 'day' | 'week' | 'month' | 'year';
type ArchiveCategoryFilter = 'all' | 'gratitude' | 'notes' | 'moments';

interface JournalPageProps {
  onWriteOnHome?: (dateKey?: string) => void;
}

export const JournalPage: React.FC<JournalPageProps> = ({ onWriteOnHome }) => {
  const { profile } = useAuth();
  const { theme } = useTheme();
  const { locale, isRtl, t } = useLocale();
  const { loading } = useMindraData();
  const isDark = theme === 'dark';
  const todayKey = toLocalDateKey();
  const currentMonthKey = toLocalMonthKey();
  const weekStartsOn = profile?.preferences.weekStartsOn ?? 6;

  const { notes, dailyMetrics, removeNote } = useJournal(todayKey);

  const [periodFilter, setPeriodFilter] = useState<ArchivePeriodFilter>('month');
  const [categoryFilter, setCategoryFilter] = useState<ArchiveCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deletingNote, setDeletingNote] = useState<JournalNote | null>(null);

  const archiveItems = useMemo(() => {
    const weekKeys = new Set(getWeekDateKeys(todayKey, weekStartsOn));
    const curYear = todayKey.slice(0, 4);
    const matchesPeriod = (dk: string) => {
      if (periodFilter === 'day') return dk === todayKey;
      if (periodFilter === 'week') return weekKeys.has(dk);
      if (periodFilter === 'month') return dk.startsWith(currentMonthKey);
      return dk.startsWith(curYear);
    };

    const q = searchQuery.trim().toLowerCase();

    type ArchiveEntry =
      | {
          kind: 'note';
          id: string;
          dateKey: string;
          note: JournalNote;
        }
      | {
          kind: 'gratitude';
          id: string;
          dateKey: string;
          items: GratitudeItem[];
        }
      | {
          kind: 'moment';
          id: string;
          dateKey: string;
          moments: MomentItem[];
        };

    const list: ArchiveEntry[] = [];

    if (categoryFilter === 'all' || categoryFilter === 'notes') {
      for (const n of notes) {
        if (!matchesPeriod(n.dateKey)) continue;
        if (q && !n.content.toLowerCase().includes(q) && !n.title.toLowerCase().includes(q)) {
          continue;
        }
        list.push({ kind: 'note', id: `n-${n.id}`, dateKey: n.dateKey, note: n });
      }
    }

    if (categoryFilter === 'all' || categoryFilter === 'gratitude') {
      for (const m of dailyMetrics) {
        if (m.gratitudeItems.length === 0 || !matchesPeriod(m.dateKey)) continue;
        if (q && !m.gratitudeItems.some((item) => item.text.toLowerCase().includes(q))) {
          continue;
        }
        list.push({
          kind: 'gratitude',
          id: `g-${m.dateKey}`,
          dateKey: m.dateKey,
          items: m.gratitudeItems,
        });
      }
    }

    if (categoryFilter === 'all' || categoryFilter === 'moments') {
      for (const m of dailyMetrics) {
        if (m.moments.length === 0 || !matchesPeriod(m.dateKey)) continue;
        if (q && !m.moments.some((item) => item.text.toLowerCase().includes(q))) {
          continue;
        }
        list.push({
          kind: 'moment',
          id: `m-${m.dateKey}`,
          dateKey: m.dateKey,
          moments: m.moments,
        });
      }
    }

    return list.sort((a, b) => (a.dateKey === b.dateKey ? 0 : a.dateKey > b.dateKey ? -1 : 1));
  }, [
    categoryFilter,
    currentMonthKey,
    dailyMetrics,
    notes,
    periodFilter,
    searchQuery,
    todayKey,
    weekStartsOn,
  ]);

  if (loading && notes.length === 0 && dailyMetrics.length === 0) {
    return <BrandLoader label={t('جارٍ تحميل الملاحظات...', 'Loading journal...')} />;
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold mindra-gradient-text">
            {t('الملاحظات والامتنان', 'Journal & Gratitude')}
          </h1>
          <p className="mt-1 text-xs sm:text-sm font-semibold text-[var(--text-secondary)]">
            {formatArabicMonthYear(currentMonthKey, locale)}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-full ios-glass-floating self-start">
          {(
            [
              { key: 'day', label: t('يوم', 'Day') },
              { key: 'week', label: t('أسبوع', 'Week') },
              { key: 'month', label: t('شهر', 'Month') },
              { key: 'year', label: t('سنة', 'Year') },
            ] as Array<{ key: ArchivePeriodFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setPeriodFilter(tab.key)}
              className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                periodFilter === tab.key
                  ? 'mindra-gradient-bg shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category Filter Pills & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-full ios-glass-floating overflow-x-auto">
          {(
            [
              { key: 'all', label: t('الكل', 'All') },
              { key: 'gratitude', label: t('الامتنان', 'Gratitude') },
              { key: 'notes', label: t('الملاحظات والأفكار', 'Notes & Thoughts') },
              { key: 'moments', label: t('لحظات لا تُنسى', 'Moments') },
            ] as Array<{ key: ArchiveCategoryFilter; label: string }>
          ).map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => setCategoryFilter(cat.key)}
              className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all ${
                categoryFilter === cat.key
                  ? 'mindra-gradient-bg shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        <div className="relative md:w-72">
          <Search
            className={`h-4 w-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 pointer-events-none ${
              isRtl ? 'right-4' : 'left-4'
            }`}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(
              'ابحث في الملاحظات والامتنان...',
              'Search notes and gratitude...'
            )}
            aria-label={t('ابحث في الملاحظات والامتنان', 'Search notes and gratitude')}
            className={`w-full min-w-0 rounded-full ios-input py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus-visible:outline-none ${
              isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'
            }`}
          />
        </div>
      </div>

      {/* Archive List or Empty Card */}
      {archiveItems.length === 0 ? (
        <div className="ios-glass rounded-[2rem] px-6 py-12 text-center space-y-5">
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {t(
              'لا توجد ملاحظات أو تدوينات امتنان مسجلة في هذه الفترة بعد.',
              'No notes or gratitude entries recorded for this period yet.'
            )}
          </p>
          <button
            type="button"
            onClick={() => onWriteOnHome?.(todayKey)}
            className="touch-target inline-flex items-center justify-center rounded-full mindra-gradient-bg px-7 py-3 text-sm font-bold shadow-sm hover:opacity-95 transition-opacity"
          >
            {t('كتابة تدوينة لليوم', "Write today's entry")}
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {archiveItems.map((entry) => {
            if (entry.kind === 'note') {
              return (
                <article
                  key={entry.id}
                  className="ios-glass rounded-[2rem] p-5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span
                        className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={getLiquidGlassPillStyle(
                          '#B4E3E9',
                          '#76DDFF',
                          '#064B63',
                          isDark,
                          true
                        )}
                      >
                        {t('الملاحظات والأفكار', 'Notes & Thoughts')}
                      </span>
                      <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                        {formatArabicFullDate(entry.dateKey, locale)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onWriteOnHome?.(entry.dateKey)}
                        aria-label={t('تعديل الملاحظة', 'Edit note')}
                        className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)]"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingNote(entry.note)}
                        aria-label={t('حذف الملاحظة', 'Delete note')}
                        className="h-8 w-8 flex items-center justify-center rounded-xl text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                    {entry.note.content}
                  </p>
                </article>
              );
            }

            if (entry.kind === 'gratitude') {
              return (
                <article
                  key={entry.id}
                  className="ios-glass rounded-[2rem] p-5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                      style={getLiquidGlassPillStyle(
                        '#FFDAE1',
                        '#FA757A',
                        '#9C2730',
                        isDark,
                        true
                      )}
                    >
                      {t('الامتنان', 'Gratitude')}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">
                      {formatArabicFullDate(entry.dateKey, locale)}
                    </span>
                  </div>
                  <ol className="space-y-1.5 text-sm text-[var(--text-primary)]">
                    {entry.items.map((item, i) => (
                      <li key={item.id} className="flex items-start gap-2">
                        <span className="text-xs font-bold text-[var(--text-muted)] tabular-nums mt-0.5">
                          {i + 1}.
                        </span>
                        <span>{item.text}</span>
                      </li>
                    ))}
                  </ol>
                </article>
              );
            }

            return (
              <article
                key={entry.id}
                className="ios-glass rounded-[2rem] p-5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                    style={getLiquidGlassPillStyle(
                      '#D1BFF3',
                      '#D1BFF3',
                      '#3D286B',
                      isDark,
                      true
                    )}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{t('لحظة لا تُنسى', 'Memorable Moment')}</span>
                  </span>
                  <span className="text-xs text-[var(--text-muted)]">
                    {formatArabicFullDate(entry.dateKey, locale)}
                  </span>
                </div>
                <div className="space-y-1">
                  {entry.moments.map((m) => (
                    <p
                      key={m.id}
                      className="text-sm font-medium text-[var(--text-primary)] leading-relaxed"
                    >
                      {isRtl ? `«${m.text}»` : `“${m.text}”`}
                    </p>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingNote)}
        title={t('حذف الملاحظة', 'Delete note')}
        description={t(
          'هل تريد حذف هذه الملاحظة نهائيًا؟',
          'Are you sure you want to permanently delete this note?'
        )}
        confirmLabel={t('حذف', 'Delete')}
        danger
        onConfirm={async () => {
          if (deletingNote) {
            await removeNote(deletingNote.id);
            setDeletingNote(null);
          }
        }}
        onCancel={() => setDeletingNote(null)}
      />
    </div>
  );
};

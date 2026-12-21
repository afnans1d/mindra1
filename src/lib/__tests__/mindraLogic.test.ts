import { afterEach, describe, expect, it } from 'vitest';
import {
  getDaysInMonth,
  getMonthCalendarCells,
  getWeekDateKeys,
  shiftMonthKey,
  toLocalDateKey,
} from '../dateUtils';
import {
  buildEntryMap,
  calculateHabitAdherence,
  calculateHabitStreak,
  calculateMonthlyGoalsSummary,
  isHabitDueOnDate,
} from '../habitSchedule';
import {
  clearAllCalendarPlannerStores,
  loadCalendarPlannerStore,
  saveCalendarPlannerStore,
} from '../calendarPlannerStorage';
import {
  createInitialSyncStatus,
  enqueueMutation,
  getPendingMutations,
  removeMutation,
} from '../sync/syncEngine';
import {
  clearAllMindraBrowserData,
  clearAllTourSeenFlags,
  clearAllUserStores,
  clearAndVerifyAllLocalBrowserData,
  clearMindraIndexedDbAndCaches,
  clearUserLocalStore,
  deleteIndexedDbByNameVerified,
  hasSeenTourOnce,
  markTourSeenOnce,
  readUserStore,
  setActiveStorageUid,
  writeUserStore,
} from '../sync/offlineStore';
import {
  AccountDeletionStageError,
  clearAccountDeletionState,
  createInitialAccountDeletionState,
  findPendingLocalCleanupDeletionState,
  findRecoverableAccountDeletionState,
  getDeletionStateStorageKey,
  getAccountDeletionLockDocPath,
  readAccountDeletionState,
  toAccountDeletionStateFromLock,
  writeAccountDeletionState,
} from '../accountDeletionState';
import {
  MINDRA_FIRESTORE_DATABASE_ID,
  MINDRA_PROJECT_ID,
  assertNoLegacyStorageReferences,
  classifyFirestoreProbeError,
  findLegacyStorageReferences,
  hasUserStorageFileReference,
  isFirebaseStorageUrl,
  testFirestoreConnectionWithDeps,
} from '../firebase';
import { toArabicErrorMessage } from '../firestoreError';
import type { User } from 'firebase/auth';
import { resolveCloudAppStateSnapshot } from '../../contexts/MindraDataContext';
import {
  applyVerifiedAuthRecoveryOutcome,
  completeLocalCleanupAfterConfirmedSignedOutAuth,
  executeAccountDeletionPipeline,
  getPendingAccountDeletionState,
  inspectAccountLegacyStorageReferences,
  mapDocToUserProfile,
  recoverInterruptedAccountDeletionWithDeps,
  retryPendingLocalCleanup,
  signUpWithEmail,
  verifyAuthAccountDuringRecoveryWithDeps,
} from '../../services/authService';
import { buildMissingLegacyUserFieldsPatch } from '../../services/legacyProfileHelper';
import type { MonthlyGoal } from '../../types/goals';
import type { Habit, HabitEntry } from '../../types/habit';
import {
  hasDirectPrimaryOwnerAccess,
  hasFullAppAccess,
  isProfileApprovedAndLicensed,
} from '../../types/user';

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'h1',
    userId: 'u1',
    title: 'قراءة',
    description: '',
    type: 'positive',
    color: 'lavender',
    frequencyType: 'daily',
    targetDays: [],
    weeklyTarget: 3,
    isMain: false,
    archived: false,
    sortOrder: 0,
    createdAtKey: '2026-11-01',
    ...overrides,
  };
}

describe('dateUtils & months', () => {
  it('handles months with 28, 29 (leap), 30, and 31 days', () => {
    expect(getDaysInMonth('2025-02')).toBe(28);
    expect(getDaysInMonth('2024-02')).toBe(29);
    expect(getDaysInMonth('2026-11')).toBe(30);
    expect(getDaysInMonth('2026-12')).toBe(31);
  });

  it('shifts months across year boundaries accurately', () => {
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
  });

  it('aligns calendar grids and weeks with weekStartsOn', () => {
    const weekSat = getWeekDateKeys('2026-11-30', 6); // 2026-11-30 is Monday
    expect(weekSat).toHaveLength(7);
    expect(weekSat[0]).toBe('2026-11-28'); // Saturday
    expect(weekSat[6]).toBe('2026-12-04'); // Friday

    const cells = getMonthCalendarCells('2026-11', 6);
    expect(cells.length % 7).toBe(0);
    expect(cells.filter(Boolean)).toHaveLength(30);
  });

  it('formats local dateKey without UTC shift', () => {
    const lateNight = new Date(2026, 10, 30, 23, 55, 0); // Nov 30, 23:55 local
    expect(toLocalDateKey(lateNight)).toBe('2026-11-30');
  });
});

describe('habitSchedule & adherence', () => {
  it('identifies scheduled days and excludes non-target days from failures', () => {
    // 2026-11-30 is Monday (1), 2026-12-01 is Tuesday (2)
    const habit = makeHabit({
      frequencyType: 'specific_days',
      targetDays: [1, 3], // Monday & Wednesday
      createdAtKey: '2026-11-28',
    });

    expect(isHabitDueOnDate(habit, '2026-11-30')).toBe(true); // Monday
    expect(isHabitDueOnDate(habit, '2026-12-01')).toBe(false); // Tuesday

    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-30', userId: 'u1', habitId: 'h1', dateKey: '2026-11-30', status: 'done' },
    ];
    // Range 2026-11-28..2026-12-05 has 2 scheduled Mon/Wed days (11-30 and 12-02)
    const res = calculateHabitAdherence(habit, entries, '2026-11-28', '2026-12-05', '2026-12-01');
    expect(res.dueDays).toBe(2);
    expect(res.completedDays).toBe(1);
    expect(res.missedDays).toBe(0);
    expect(res.adherenceRate).toBe(50);
  });

  it('deduplicates entries for the same habit and day and evaluates full-period scheduled days', () => {
    const habit = makeHabit({ createdAtKey: '2026-11-28' });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
    ];
    const map = buildEntryMap(entries);
    expect(map.size).toBe(1);

    // Full 3-day range (2026-11-28..2026-11-30) has 3 scheduled days; 1 done entry => 1/3 = 33%
    const res = calculateHabitAdherence(habit, entries, '2026-11-28', '2026-11-30', '2026-11-30');
    expect(res.dueDays).toBe(3);
    expect(res.completedDays).toBe(1);
    expect(res.adherenceRate).toBe(33);

    // Completely unlogged range yields null adherenceRate instead of 0%
    const emptyRes = calculateHabitAdherence(habit, [], '2026-11-28', '2026-11-30', '2026-11-30');
    expect(emptyRes.dueDays).toBe(0);
    expect(emptyRes.adherenceRate).toBeNull();

    // Explicit missed entry is tracked alongside the full scheduled denominator
    const withMissed = calculateHabitAdherence(
      habit,
      [
        ...entries,
        { id: 'h1_2026-11-30', userId: 'u1', habitId: 'h1', dateKey: '2026-11-30', status: 'missed' },
      ],
      '2026-11-28',
      '2026-11-30',
      '2026-11-30'
    );
    expect(withMissed.dueDays).toBe(3);
    expect(withMissed.completedDays).toBe(1);
    expect(withMissed.missedDays).toBe(1);
    expect(withMissed.adherenceRate).toBe(33);
  });

  it('calculates current and best streak without breaking on unscheduled days or in-progress today', () => {
    const habit = makeHabit({
      frequencyType: 'specific_days',
      targetDays: [6, 1], // Sat & Mon
      createdAtKey: '2026-11-21',
    });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-21', userId: 'u1', habitId: 'h1', dateKey: '2026-11-21', status: 'done' }, // Sat
      { id: 'h1_2026-11-23', userId: 'u1', habitId: 'h1', dateKey: '2026-11-23', status: 'done' }, // Mon
      { id: 'h1_2026-11-28', userId: 'u1', habitId: 'h1', dateKey: '2026-11-28', status: 'done' }, // Sat
    ];
    // Today is Mon 2026-11-30 (not yet marked done) -> streak from 21, 23, 28 is still 3!
    const streak = calculateHabitStreak(habit, entries, '2026-11-30');
    expect(streak.currentStreak).toBe(3);
    expect(streak.bestStreak).toBe(3);
  });

  it('evaluates weekly_target habits fairly', () => {
    const habit = makeHabit({
      frequencyType: 'weekly_target',
      weeklyTarget: 3,
      createdAtKey: '2026-11-28', // Sat
    });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-28', userId: 'u1', habitId: 'h1', dateKey: '2026-11-28', status: 'done' },
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
      { id: 'h1_2026-11-30', userId: 'u1', habitId: 'h1', dateKey: '2026-11-30', status: 'done' },
    ];
    const res = calculateHabitAdherence(habit, entries, '2026-11-28', '2026-11-30', '2026-11-30', 6);
    expect(res.adherenceRate).toBe(100);
  });

  it('supports 4-state entries (done, half, missed, skipped) in adherence and streaks', () => {
    const habit = makeHabit({ createdAtKey: '2026-11-26' });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-26', userId: 'u1', habitId: 'h1', dateKey: '2026-11-26', status: 'done' },
      { id: 'h1_2026-11-27', userId: 'u1', habitId: 'h1', dateKey: '2026-11-27', status: 'half' },
      { id: 'h1_2026-11-28', userId: 'u1', habitId: 'h1', dateKey: '2026-11-28', status: 'skipped' },
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
      { id: 'h1_2026-11-30', userId: 'u1', habitId: 'h1', dateKey: '2026-11-30', status: 'missed' },
    ];
    // 5 days total, 1 skipped => 4 dueDays; 1 + 0.5 + 1 + 0 = 2.5 => 63%
    const res = calculateHabitAdherence(habit, entries, '2026-11-26', '2026-11-30', '2026-11-30');
    expect(res.dueDays).toBe(4);
    expect(res.skippedDays).toBe(1);
    expect(res.completedDays).toBe(2.5);
    expect(res.adherenceRate).toBe(63);

    // On 2026-11-29 (before missed on 30), half & skipped preserve streak of 2 done days
    const streakBeforeMiss = calculateHabitStreak(habit, entries.slice(0, 4), '2026-11-29');
    expect(streakBeforeMiss.currentStreak).toBe(2);

    // Explicit missed on today=2026-11-30 (or yesterday) resets streak when not skipped
    const streakOnMiss = calculateHabitStreak(habit, entries, '2026-11-30');
    expect(streakOnMiss.bestStreak).toBe(2);
  });

  it('evaluates adherence against full 31-day month so 1 done day equals 3% (never 100%)', async () => {
    const { computeStatsReport } = await import('../../services/statsService');
    const habit = makeHabit({ createdAtKey: '2026-12-01' });

    const singleEntry: HabitEntry[] = [
      { id: 'h1_2026-12-01', userId: 'u1', habitId: 'h1', dateKey: '2026-12-01', status: 'done' },
    ];
    const singleAdherence = calculateHabitAdherence(
      habit,
      singleEntry,
      '2026-12-01',
      '2026-12-31',
      '2026-12-01'
    );
    expect(singleAdherence.dueDays).toBe(31);
    expect(singleAdherence.completedDays).toBe(1);
    expect(singleAdherence.adherenceRate).toBe(3);

    const entries: HabitEntry[] = [
      { id: 'h1_2026-12-01', userId: 'u1', habitId: 'h1', dateKey: '2026-12-01', status: 'done' },
      { id: 'h1_2026-12-02', userId: 'u1', habitId: 'h1', dateKey: '2026-12-02', status: 'done' },
      { id: 'h1_2026-12-03', userId: 'u1', habitId: 'h1', dateKey: '2026-12-03', status: 'done' },
    ];

    const adherence = calculateHabitAdherence(habit, entries, '2026-12-01', '2026-12-31', '2026-12-01');
    expect(adherence.dueDays).toBe(31);
    expect(adherence.completedDays).toBe(3);
    expect(adherence.adherenceRate).toBe(10);

    const streak = calculateHabitStreak(habit, entries, '2026-12-01');
    expect(streak.currentStreak).toBe(3);
    expect(streak.bestStreak).toBe(3);

    const report = computeStatsReport({
      period: 'month',
      habits: [habit],
      entries,
      notes: [],
      dailyMetrics: [],
      monthlyGoals: [],
      weekStartsOn: 6,
      todayKey: '2026-12-01',
    });
    expect(report.overallAdherence).toBe(10);
    expect(report.positiveAdherence).toBe(10);
    expect(report.habitBreakdown[0].dueDays).toBe(31);
    expect(report.habitBreakdown[0].completedDays).toBe(3);
    expect(report.habitBreakdown[0].currentStreak).toBe(3);
    expect(report.bestHabit?.adherenceRate).toBe(10);
  });
});

describe('monthly goals & UID isolation / sync queue', () => {
  it('computes monthly goals strictly per monthKey', () => {
    const goals: MonthlyGoal[] = [
      { id: '1', userId: 'u1', title: 'A', monthKey: '2026-11', completed: true },
      { id: '2', userId: 'u1', title: 'B', monthKey: '2026-11', completed: false },
      { id: '3', userId: 'u1', title: 'C', monthKey: '2026-12', completed: true },
    ];
    const nov = calculateMonthlyGoalsSummary(goals, '2026-11');
    expect(nov).toEqual({ total: 2, completed: 1, percentage: 50 });

    const jan = calculateMonthlyGoalsSummary(goals, '2026-01');
    expect(jan).toEqual({ total: 0, completed: 0, percentage: null });
  });

  it('isolates offline store per UID and resolves pending queue deterministically', () => {
    const memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
      },
      configurable: true,
    });

    setActiveStorageUid('uid_A');
    writeUserStore('uid_A', 'note_draft_2026-11-30', { title: 'A', content: 'secret' });
    enqueueMutation('uid_A', {
      id: 'entry:h1_2026-11-30',
      kind: 'habit_entry_set',
      payload: { status: 'done' },
      clientUpdatedAt: 100,
    });
    enqueueMutation('uid_A', {
      id: 'entry:h1_2026-11-30',
      kind: 'habit_entry_delete',
      payload: {},
      clientUpdatedAt: 200,
    });

    expect(getPendingMutations('uid_A')).toHaveLength(1);
    expect(getPendingMutations('uid_A')[0].kind).toBe('habit_entry_delete');
    expect(createInitialSyncStatus('uid_A').pendingCount).toBe(1);

    removeMutation('uid_A', 'entry:h1_2026-11-30');
    expect(getPendingMutations('uid_A')).toHaveLength(0);

    // Switching UID clears previous user's local storage completely
    setActiveStorageUid('uid_B');
    expect(readUserStore('uid_A', 'note_draft_2026-11-30', null)).toBeNull();
    clearUserLocalStore('uid_B');

    saveCalendarPlannerStore('uid_B', {
      mode: 'both',
      days: {
        '2026-12-10': {
          text: 'اختبار',
          stickers: [],
          strokes: [],
          updatedAt: 1,
        },
      },
      months: {},
    });
    markTourSeenOnce('uid_B');
    writeUserStore('uid_B', 'hero_banner_v1', { mode: 'custom', dataUrl: 'data:image/jpeg;base64,abc' });

    clearAllMindraBrowserData();
    setActiveStorageUid(null);

    expect(readUserStore('uid_B', 'hero_banner_v1', null)).toBeNull();
    expect(loadCalendarPlannerStore('uid_B').days).toEqual({});
    expect(hasSeenTourOnce('uid_B')).toBe(false);
  });
});

describe('statsService 4-state, energy/stress, and year period', () => {
  it('computes mood, energy, and stress averages and supports year period', async () => {
    const { computeStatsReport } = await import('../../services/statsService');
    const habit = makeHabit({ createdAtKey: '2026-11-01' });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
      { id: 'h1_2026-11-30', userId: 'u1', habitId: 'h1', dateKey: '2026-11-30', status: 'half' },
    ];
    const report = computeStatsReport({
      period: 'year',
      habits: [habit],
      entries,
      notes: [],
      dailyMetrics: [
        {
          id: '2026-11-29',
          userId: 'u1',
          dateKey: '2026-11-29',
          mood: 'optimistic',
          energyLevel: 'high',
          stressLevel: 'low',
          gratitudeItems: [],
          moments: [],
        },
        {
          id: '2026-11-30',
          userId: 'u1',
          dateKey: '2026-11-30',
          mood: 'calm',
          energyLevel: 'low',
          stressLevel: 'high',
          gratitudeItems: [],
          moments: [],
        },
      ],
      monthlyGoals: [],
      weekStartsOn: 6,
      todayKey: '2026-11-30',
    });

    expect(report.period).toBe('year');
    expect(report.periodTotalDays).toBe(365);
    expect(report.moodCount).toBe(2);
    expect(report.energyCount).toBe(2);
    expect(report.stressCount).toBe(2);
    // Full year period (365 days in 2026): mood 175/365=0%, energy 130/365=0%, stress 110/365=0%
    expect(report.moodAverageRate).toBe(0);
    expect(report.energyAverageRate).toBe(0);
    expect(report.stressAverageRate).toBe(0);
    // Full year period (365 scheduled days in 2026): 1.5 completed / 365 due = 0%
    expect(report.totalDue).toBe(365);
    expect(report.positiveLoggedDays).toBe(2);
    expect(report.negativeLoggedDays).toBe(0);
    expect(report.overallAdherence).toBe(0);
    expect(report.positiveAdherence).toBe(0);
    expect(report.negativeAdherence).toBeNull();
    const loggedOverview = report.overviewTrend.filter(
      (p) => p.positive !== null || p.negative !== null || p.mood !== null
    );
    const unloggedDay = report.overviewTrend.find((p) => p.dateKey === '2026-11-28');
    expect(unloggedDay).toMatchObject({
      dateKey: '2026-11-28',
      positive: null,
      negative: null,
      mood: null,
    });
    expect(loggedOverview).toHaveLength(2);
    expect(loggedOverview[0]).toMatchObject({
      dateKey: '2026-11-29',
      positive: 100,
      negative: null,
      mood: 100,
    });
    expect(loggedOverview[1]).toMatchObject({
      dateKey: '2026-11-30',
      positive: 50,
      negative: null,
      mood: 75,
    });
    expect(
      report.wellnessTrend.filter(
        (p) => p.mood !== null || p.energy !== null || p.stress !== null
      )
    ).toHaveLength(2);

    // Monthly wellness check: 1 logged day in December (31 days) must NOT show 100% / 55%
    const monthlyReport = computeStatsReport({
      period: 'month',
      habits: [habit],
      entries: [],
      notes: [],
      dailyMetrics: [
        {
          id: '2026-12-01',
          userId: 'u1',
          dateKey: '2026-12-01',
          mood: 'optimistic', // 100 -> 100/31 = 3%
          energyLevel: 'high', // 100 -> 100/31 = 3%
          stressLevel: 'medium', // 55 -> 55/31 = 2%
          gratitudeItems: [],
          moments: [],
        },
      ],
      monthlyGoals: [],
      weekStartsOn: 6,
      todayKey: '2026-12-01',
    });
    expect(monthlyReport.periodTotalDays).toBe(31);
    expect(monthlyReport.moodAverageRate).toBe(3);
    expect(monthlyReport.energyAverageRate).toBe(3);
    expect(monthlyReport.stressAverageRate).toBe(2);
  });
});

describe('dailyQuotes interleaving & daily color rotation', () => {
  it('never places two Quranic verses or same-category quotes back-to-back', async () => {
    const {
      DAILY_QUOTES,
      DAILY_QUOTES_EN,
      getDailyQuoteForDate,
      getDailyNameColorForDate,
      getDailyQuoteColorForDate,
    } = await import('../dailyQuotes');

    expect(DAILY_QUOTES.length).toBeGreaterThanOrEqual(50);
    expect(DAILY_QUOTES_EN.length).toBe(DAILY_QUOTES.length);

    for (let i = 0; i < DAILY_QUOTES.length; i += 1) {
      expect(DAILY_QUOTES_EN[i].category).toBe(DAILY_QUOTES[i].category);
      expect(DAILY_QUOTES_EN[i].text.length).toBeGreaterThan(10);
      if (i > 0) {
        expect(DAILY_QUOTES[i].category).not.toBe(DAILY_QUOTES[i - 1].category);
      }
    }
    // Check wrap-around as well
    expect(DAILY_QUOTES[0].category).not.toBe(DAILY_QUOTES[DAILY_QUOTES.length - 1].category);

    // Consecutive days get distinct quotes and rotating name/quote colors
    const q1 = getDailyQuoteForDate('2026-12-01');
    const q2 = getDailyQuoteForDate('2026-12-02');
    expect(q1.text).not.toBe(q2.text);

    // Matching Arabic & English category on any date
    const qEn = getDailyQuoteForDate('2026-12-01', 'en');
    expect(qEn.category).toBe(q1.category);

    const n1 = getDailyNameColorForDate('2026-12-01');
    const n2 = getDailyNameColorForDate('2026-12-02');
    expect(n1.swatchHex).not.toBe(n2.swatchHex);

    const c1 = getDailyQuoteColorForDate('2026-12-01');
    const c2 = getDailyQuoteColorForDate('2026-12-02');
    expect(c1.swatchHex).not.toBe(c2.swatchHex);
  });
});

describe('themePalettes & single monochrome black and white theme', () => {
  it('uses a single monochrome black and white theme on crisp light/dark canvases', async () => {
    const {
      DEFAULT_COLOR_THEME,
      THEME_PALETTES,
      getThemePalette,
      isValidColorThemeId,
    } = await import('../themePalettes');

    expect(THEME_PALETTES).toHaveLength(1);
    expect(isValidColorThemeId('sky_mist')).toBe(true);
    expect(isValidColorThemeId('unknown_theme')).toBe(false);
    expect(getThemePalette('dawn_rose').id).toBe(DEFAULT_COLOR_THEME);
    expect(getThemePalette(undefined).id).toBe(DEFAULT_COLOR_THEME);

    // Supports all 7 days for weekStartsOn
    const tuesdayWeek = getWeekDateKeys('2026-12-02', 2);
    expect(tuesdayWeek[0]).toBe('2026-12-01');

    const p = THEME_PALETTES[0];
    expect(p.light.canvas).toBe('#FAFAFA');
    expect(p.dark.canvas).toBe('#000000');
    expect(p.light.accent).toBe('#000000');
    expect(p.dark.accent).toBe('#FFFFFF');
    expect(p.light.gradientFg).toBe('#FFFFFF');
    expect(p.dark.gradientFg).toBe('#000000');
    expect(p.light.aura1).toBe('transparent');
    expect(p.dark.aura1).toBe('transparent');
    expect(p.uiRoles).toHaveLength(3);
    expect(p.light.textPrimary).toBe('#000000');
    expect(p.dark.textPrimary).toBe('#FFFFFF');
    expect(p.light.nameColor).toBe('#000000');
    expect(p.dark.nameColor).toBe('#FFFFFF');
    expect(p.light.quoteBg).toBeTruthy();
    expect(p.dark.quoteBg).toBeTruthy();
    expect(Object.keys(p.navColors)).toEqual([
      'dashboard',
      'stats',
      'journal',
      'habits',
      'settings',
    ]);
  });
});

describe('licensing, waiting access gate, legacy migration, and freeze preservation', () => {
  it('allows app access only when accountStatus is approved, licenseStatus is active, and licenseType is lifetime', () => {
    expect(isProfileApprovedAndLicensed(null)).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'pending',
        licenseStatus: 'inactive',
        licenseType: 'none',
      })
    ).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'rejected',
        licenseStatus: 'inactive',
        licenseType: 'none',
      })
    ).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'suspended',
        licenseStatus: 'active',
        licenseType: 'lifetime',
      })
    ).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'approved',
        licenseStatus: 'revoked',
        licenseType: 'lifetime',
      })
    ).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'approved',
        licenseStatus: 'inactive',
        licenseType: 'lifetime',
      })
    ).toBe(false);
    expect(
      isProfileApprovedAndLicensed({
        accountStatus: 'approved',
        licenseStatus: 'active',
        licenseType: 'lifetime',
      })
    ).toBe(true);
  });

  it('grants direct app access to verified primary owner afnanva59@gmail.com while keeping regular buyers gated until approved', () => {
    const verifiedPrimary = {
      uid: 'u_primary',
      displayName: 'أفنان',
      email: 'afnanva59@gmail.com',
      photoURL: '',
      emailVerified: true,
    } as unknown as User;

    const unverifiedPrimary = {
      uid: 'u_primary',
      displayName: 'أفنان',
      email: 'afnanva59@gmail.com',
      photoURL: '',
      emailVerified: false,
    } as unknown as User;

    const pendingBuyer = {
      uid: 'u_buyer',
      displayName: 'Buyer',
      email: 'buyer@example.com',
      photoURL: '',
      emailVerified: true,
    } as unknown as User;

    const pendingProfile = mapDocToUserProfile(verifiedPrimary, {
      uid: 'u_primary',
      displayName: 'أفنان',
      email: 'afnanva59@gmail.com',
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
      preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6 },
    });

    expect(isProfileApprovedAndLicensed(pendingProfile)).toBe(false);
    expect(hasDirectPrimaryOwnerAccess(verifiedPrimary)).toBe(true);
    expect(hasDirectPrimaryOwnerAccess(unverifiedPrimary)).toBe(false);
    expect(hasDirectPrimaryOwnerAccess(pendingBuyer)).toBe(false);

    expect(hasFullAppAccess(verifiedPrimary, pendingProfile)).toBe(true);
    expect(hasFullAppAccess(verifiedPrimary, null)).toBe(true);
    expect(hasFullAppAccess(unverifiedPrimary, pendingProfile)).toBe(false);
    expect(hasFullAppAccess(pendingBuyer, pendingProfile)).toBe(false);
  });

  it('maps legacy user docs missing accountStatus to pending/inactive without auto-licensing', () => {
    const fakeUser = {
      uid: 'legacy_uid_1',
      displayName: 'Old User',
      email: 'old@example.com',
      photoURL: '',
      emailVerified: true,
    } as unknown as User;

    const mapped = mapDocToUserProfile(fakeUser, {
      uid: 'legacy_uid_1',
      displayName: 'Old User',
      email: 'old@example.com',
      preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6 },
    });

    expect(mapped.accountStatus).toBe('pending');
    expect(mapped.licenseType).toBe('none');
    expect(mapped.licenseStatus).toBe('inactive');
    expect('maxDevices' in mapped).toBe(false);
    expect(mapped.isLegacyUnmigrated).toBe(true);
    expect(isProfileApprovedAndLicensed(mapped)).toBe(false);
  });

  it('preserves local cache and pending_mutations when the same user is frozen (no accidental wipe)', () => {
    const memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
      },
      configurable: true,
    });

    setActiveStorageUid('uid_frozen');
    writeUserStore('uid_frozen', 'cache_habits', [{ id: 'h1', title: 'قراءة' }]);
    writeUserStore('uid_frozen', 'hero_banner_v1', { mode: 'custom', dataUrl: 'banner' });
    saveCalendarPlannerStore('uid_frozen', {
      mode: 'both',
      days: { '2026-12-09': { text: 'مهمة محفوظة', stickers: [], strokes: [], updatedAt: 1 } },
      months: {},
    });
    enqueueMutation('uid_frozen', {
      id: 'entry:h1_2026-12-09',
      kind: 'habit_entry_set',
      payload: { status: 'done' },
      clientUpdatedAt: 999,
    });

    // Re-setting same UID during session reload or freeze keeps all local user data intact
    setActiveStorageUid('uid_frozen');

    expect(readUserStore('uid_frozen', 'cache_habits', [])).toHaveLength(1);
    expect(readUserStore<{ mode: string }>('uid_frozen', 'hero_banner_v1', { mode: '' }).mode).toBe(
      'custom'
    );
    expect(getPendingMutations('uid_frozen')).toHaveLength(1);
    expect(loadCalendarPlannerStore('uid_frozen').days['2026-12-09']?.text).toBe('مهمة محفوظة');
  });

  it('repairs only missing structural legacy user fields without overwriting original data', () => {
    const fakeTs = { toDate: () => new Date(1700000000000) };
    const patch = buildMissingLegacyUserFieldsPatch({
      uid: 'u_legacy_partial',
      rawData: {
        displayName: 'اسمي القديم',
        email: 'legacy@example.com',
        preferences: { theme: 'dark', locale: 'en' }, // missing weekStartsOn
        updatedAt: fakeTs, // missing createdAt, photoURL, uid
      },
      fallbackDisplayName: 'Fallback Should Not Apply',
      fallbackEmail: 'fallback@example.com',
      fallbackPhotoURL: '',
    });

    expect(patch.uid).toBe('u_legacy_partial');
    expect(patch.photoURL).toBe('');
    expect(patch.createdAt).toBe(fakeTs);
    expect('displayName' in patch).toBe(false);
    expect('email' in patch).toBe(false);
    expect(patch.preferences).toMatchObject({
      theme: 'dark',
      locale: 'en',
      weekStartsOn: 6,
    });
  });

  it('completes full freeze -> reactivation cycle preserving cache_* & pending_mutations without duplicate flushes', async () => {
    const memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
      },
      configurable: true,
    });

    const uid = 'uid_cycle';
    setActiveStorageUid(uid);
    writeUserStore(uid, 'cache_habits', [{ id: 'h1', title: 'رياضة' }]);
    writeUserStore(uid, 'cache_entries', [{ id: 'h1_2026-12-09', habitId: 'h1', dateKey: '2026-12-09', status: 'done' }]);
    enqueueMutation(uid, {
      id: 'entry:h1_2026-12-09',
      kind: 'habit_entry_set',
      payload: { habitId: 'h1', dateKey: '2026-12-09', status: 'done', alreadyExists: false },
      clientUpdatedAt: 1000,
    });
    enqueueMutation(uid, {
      id: 'metric:2026-12-09',
      kind: 'daily_metric_upsert',
      payload: { dateKey: '2026-12-09', mood: 'calm', gratitudeItems: [], moments: [], alreadyExists: false },
      clientUpdatedAt: 1001,
    });

    // Step 1: Account suspended/rejected -> effectiveUid becomes null, UI clears memory only
    let canAccess = isProfileApprovedAndLicensed({
      accountStatus: 'suspended',
      licenseStatus: 'active',
      licenseType: 'lifetime',
    });
    let effectiveUid = canAccess ? uid : null;
    let visibleHabits = effectiveUid ? readUserStore(effectiveUid, 'cache_habits', []) : [];
    expect(canAccess).toBe(false);
    expect(visibleHabits).toHaveLength(0);

    // Verify local cache_* and pending_mutations remain untouched on disk while frozen
    expect(readUserStore(uid, 'cache_habits', [])).toHaveLength(1);
    expect(readUserStore(uid, 'cache_entries', [])).toHaveLength(1);
    expect(getPendingMutations(uid)).toHaveLength(2);

    // Step 2: Admin reactivates -> effectiveUid restores, cached data returns, flush executes each mutation ONCE
    canAccess = isProfileApprovedAndLicensed({
      accountStatus: 'approved',
      licenseStatus: 'active',
      licenseType: 'lifetime',
    });
    effectiveUid = canAccess ? uid : null;
    visibleHabits = effectiveUid ? readUserStore(effectiveUid, 'cache_habits', []) : [];
    expect(visibleHabits).toHaveLength(1);

    const flushedIds: string[] = [];
    for (const mut of getPendingMutations(uid)) {
      flushedIds.push(mut.id);
      removeMutation(uid, mut.id);
    }

    expect(flushedIds).toEqual(['entry:h1_2026-12-09', 'metric:2026-12-09']);
    expect(getPendingMutations(uid)).toHaveLength(0);
    expect(readUserStore(uid, 'cache_habits', [])).toHaveLength(1);
  });

  it('removes all in-app admin UI, routes, and queries while preserving single waiting screen', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    expect(fs.existsSync(path.join(root, 'src/pages/AdminPage.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/services/adminService.ts'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/lib/adminConfig.ts'))).toBe(false);

    const routesSrc = fs.readFileSync(path.join(root, 'src/app/routes.tsx'), 'utf8');
    const appShellSrc = fs.readFileSync(
      path.join(root, 'src/components/navigation/AppShell.tsx'),
      'utf8'
    );
    const authCtxSrc = fs.readFileSync(path.join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
    const statusPageSrc = fs.readFileSync(
      path.join(root, 'src/pages/AccountStatusPage.tsx'),
      'utf8'
    );

    expect(routesSrc).not.toContain('AdminPage');
    expect(routesSrc).not.toContain('isAdmin');
    expect(routesSrc).toContain('AccountStatusPage');

    expect(appShellSrc).not.toContain('admin');
    expect(appShellSrc).not.toContain('isAdmin');

    expect(authCtxSrc).not.toContain('isAdmin');
    expect(authCtxSrc).not.toContain('adminConfig');

    expect(statusPageSrc).not.toContain('onOpenAdmin');
    expect(statusPageSrc).not.toContain('reviewNote');
    expect(statusPageSrc).not.toContain('deviceVerification.slots');
    expect(statusPageSrc).not.toContain('Admin-managed');
    expect(statusPageSrc).not.toContain('limit_reached');
  });

  it('prevents cross-account cache bleed when switching accounts or creating a new account on the same device', () => {
    const memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
      },
      configurable: true,
    });

    // Previous account left cached banner, habits, calendar & orphan keys
    writeUserStore('uid_prev_1', 'hero_banner_v1', { mode: 'custom', dataUrl: 'data:image/jpeg;base64,OLD' });
    writeUserStore('uid_prev_1', 'cache_habits', [{ id: 'h_old', title: 'عادة قديمة' }]);
    saveCalendarPlannerStore('uid_prev_1', {
      mode: 'both',
      days: { '2026-12-09': { text: 'خطة حساب آخر', stickers: [], strokes: [], updatedAt: 1 } },
      months: {},
    });
    writeUserStore('uid_orphan_2', 'hero_banner_v1', { mode: 'custom', dataUrl: 'data:image/jpeg;base64,ORPHAN' });

    // New account signs in on same browser
    setActiveStorageUid('uid_brand_new');

    expect(readUserStore('uid_prev_1', 'cache_habits', [])).toHaveLength(0);
    expect(readUserStore('uid_prev_1', 'hero_banner_v1', null)).toBeNull();
    expect(readUserStore('uid_orphan_2', 'hero_banner_v1', null)).toBeNull();
    expect(loadCalendarPlannerStore('uid_prev_1').days).toEqual({});
    expect(readUserStore('uid_brand_new', 'hero_banner_v1', { mode: 'default' })).toEqual({
      mode: 'default',
    });
  });

  it('resolves missing Firestore Hero Banner to light-gray default without auto-uploading or restoring stale local banner', () => {
    // Missing in Firestore & confirmed from server -> must reset to default placeholder
    expect(
      resolveCloudAppStateSnapshot({
        exists: false,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
      })
    ).toBe('reset_to_default');

    // Missing only in cold cache while waiting for server -> ignore until server confirms
    expect(
      resolveCloudAppStateSnapshot({
        exists: false,
        fromCache: true,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
      })
    ).toBe('ignore');

    // Remote banner from another device (even with older client clock) applies cleanly when no local save is pending
    expect(
      resolveCloudAppStateSnapshot({
        exists: true,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
      })
    ).toBe('apply');

    // Pending offline mutation or active in-flight save protects local optimistic state
    expect(
      resolveCloudAppStateSnapshot({
        exists: true,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: true,
        inFlightSaveCount: 0,
      })
    ).toBe('ignore');
    expect(
      resolveCloudAppStateSnapshot({
        exists: false,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 1,
      })
    ).toBe('ignore');
  });

  it('aborts account deletion BEFORE Firebase Auth deletion or local wipe if Firestore deletion fails (e.g. permission-denied)', async () => {
    const calls: string[] = [];
    const dispatchedEvents: string[] = [];
    const memoryStorage = new Map<string, string>([
      ['mindra:v1:user:u_fail:cache_habits', '[{"id":"h1"}]'],
    ]);

    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent(ev: { type?: string }) {
          if (ev?.type) dispatchedEvents.push(ev.type);
          return true;
        },
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
      },
      configurable: true,
    });

    await expect(
      executeAccountDeletionPipeline({
        uid: 'u_fail',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {
          calls.push('reauth');
        },
        deleteCloudCollectionsAndProfile: async () => {
          calls.push('deleteCloud');
          const err = new Error('Missing or insufficient permissions.') as Error & { code: string };
          err.code = 'permission-denied';
          throw err;
        },
        deleteStorageFiles: async () => {
          calls.push('deleteStorage');
        },
        deleteAuthAccount: async () => {
          calls.push('deleteAuth');
        },
        clearLocalData: async () => {
          calls.push('clearLocal');
        },
        signOutAfterDelete: async () => {
          calls.push('signOut');
        },
      })
    ).rejects.toThrow('Missing or insufficient permissions.');

    expect(dispatchedEvents).toEqual(['mindra:before-account-delete']);
    expect(calls).toEqual(['reauth', 'deleteCloud']);
    expect(calls).not.toContain('deleteAuth');
    expect(calls).not.toContain('clearLocal');
    expect(calls).not.toContain('signOut');
    expect(memoryStorage.has('mindra:v1:user:u_fail:cache_habits')).toBe(true);
  });

  it('deletes cloud data, storage, Firebase Auth, LocalStorage, SessionStorage, IndexedDB, and CacheStorage in strict order on success', async () => {
    const calls: string[] = [];
    const deletedIndexedDbs: string[] = [];
    const deletedCaches: string[] = [];
    const memoryStorage = new Map<string, string>([
      ['mindra:v1:active_uid', 'u_del'],
      ['mindra:v1:user:u_del:hero_banner_v1', '{"mode":"custom"}'],
      ['mindra:device_id:v1', 'dev_12345678'],
      ['mindra_theme', 'dark'],
    ]);
    const sessionMap = new Map<string, string>([['temp_draft', 'abc']]);

    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent() {
          return true;
        },
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key(i: number) {
            return Array.from(memoryStorage.keys())[i] ?? null;
          },
          getItem(k: string) {
            return memoryStorage.get(k) ?? null;
          },
          setItem(k: string, v: string) {
            memoryStorage.set(k, v);
          },
          removeItem(k: string) {
            memoryStorage.delete(k);
          },
        },
        sessionStorage: {
          clear() {
            sessionMap.clear();
          },
        },
      },
      configurable: true,
    });

    Object.defineProperty(globalThis, 'indexedDB', {
      value: {
        async databases() {
          return [{ name: 'mindra_offline_db' }, { name: 'firebaseLocalStorageDb' }, { name: 'unrelated_app_db' }];
        },
        deleteDatabase(name: string) {
          deletedIndexedDbs.push(name);
          const req: Record<string, unknown> = {};
          queueMicrotask(() => {
            if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
          });
          return req;
        },
      },
      configurable: true,
    });

    Object.defineProperty(globalThis, 'caches', {
      value: {
        async keys() {
          return ['mindra-precache-v1', 'workbox-runtime-v1', 'other-site-cache'];
        },
        async delete(key: string) {
          deletedCaches.push(key);
          return true;
        },
      },
      configurable: true,
    });

    await executeAccountDeletionPipeline({
      uid: 'u_del',
      shouldDeleteCloudData: true,
      reauthenticateFirst: async () => {
        calls.push('reauth');
      },
      deleteCloudCollectionsAndProfile: async () => {
        calls.push('deleteCloud');
      },
      deleteStorageFiles: async () => {
        calls.push('deleteStorage');
      },
      deleteAuthAccount: async () => {
        calls.push('deleteAuth');
      },
      clearLocalData: async () => {
        calls.push('clearLocal');
        clearAllMindraBrowserData();
        setActiveStorageUid(null);
        await clearMindraIndexedDbAndCaches();
        clearAccountDeletionState('u_del');
      },
      signOutAfterDelete: async () => {
        calls.push('signOut');
      },
    });

    expect(calls).toEqual([
      'reauth',
      'deleteCloud',
      'deleteStorage',
      'deleteAuth',
      'clearLocal',
      'signOut',
    ]);
    expect(memoryStorage.size).toBe(0);
    expect(sessionMap.size).toBe(0);
    expect(deletedIndexedDbs).toEqual(['mindra_offline_db', 'firebaseLocalStorageDb']);
    expect(deletedCaches).toEqual(['mindra-precache-v1', 'workbox-runtime-v1']);
  });

  it('keeps regression guards: no migratedLocalBannerOnce, no maxDevices on UserProfile, no ignored permission-denied in authService', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const mindraDataSrc = fs.readFileSync(
      path.join(root, 'src/contexts/MindraDataContext.tsx'),
      'utf8'
    );
    const authSvcSrc = fs.readFileSync(path.join(root, 'src/services/authService.ts'), 'utf8');
    const userTypesSrc = fs.readFileSync(path.join(root, 'src/types/user.ts'), 'utf8');
    const deviceSvcSrc = fs.readFileSync(
      path.join(root, 'src/services/licenseDeviceService.ts'),
      'utf8'
    );

    expect(mindraDataSrc).not.toContain('migratedLocalBannerOnce');
    expect(mindraDataSrc).not.toContain('migratedLocalCalendarOnce');
    expect(authSvcSrc).not.toContain('!code.includes(\'permission-denied\')');
    expect(authSvcSrc).not.toContain('maxDevices');
    expect(userTypesSrc).not.toContain('maxDevices');
    expect(deviceSvcSrc).not.toContain('limit_reached');
  });
});

function setupMockBrowserEnv(options?: {
  initialLocal?: Record<string, string>;
  initialSession?: Record<string, string>;
  initialDbs?: string[];
  blockedDbs?: string[];
  errorDbs?: string[];
  residualDbsAfterDelete?: string[];
  initialCaches?: string[];
  failingCaches?: string[];
}) {
  const localMap = new Map<string, string>(Object.entries(options?.initialLocal ?? {}));
  const sessionMap = new Map<string, string>(Object.entries(options?.initialSession ?? {}));
  const currentDbs = new Set<string>(options?.initialDbs ?? []);
  const blockedSet = new Set<string>(options?.blockedDbs ?? []);
  const errorSet = new Set<string>(options?.errorDbs ?? []);
  const residualSet = new Set<string>(options?.residualDbsAfterDelete ?? []);
  const currentCaches = new Set<string>(options?.initialCaches ?? []);
  const failingCachesSet = new Set<string>(options?.failingCaches ?? []);
  const deletedDbs: string[] = [];
  const deletedCaches: string[] = [];

  Object.defineProperty(globalThis, 'window', {
    value: {
      dispatchEvent() {
        return true;
      },
      localStorage: {
        get length() {
          return localMap.size;
        },
        key(i: number) {
          return Array.from(localMap.keys())[i] ?? null;
        },
        getItem(k: string) {
          return localMap.get(k) ?? null;
        },
        setItem(k: string, v: string) {
          localMap.set(k, v);
        },
        removeItem(k: string) {
          localMap.delete(k);
        },
      },
      sessionStorage: {
        get length() {
          return sessionMap.size;
        },
        clear() {
          sessionMap.clear();
        },
      },
    },
    configurable: true,
  });

  Object.defineProperty(globalThis, 'indexedDB', {
    value: {
      async databases() {
        return Array.from(currentDbs).map((name) => ({ name }));
      },
      deleteDatabase(name: string) {
        const req: Record<string, unknown> = {};
        queueMicrotask(() => {
          if (blockedSet.has(name)) {
            if (typeof req.onblocked === 'function') (req.onblocked as () => void)();
            return;
          }
          if (errorSet.has(name)) {
            req.error = { name: 'UnknownError', message: `Failed to delete ${name}` };
            if (typeof req.onerror === 'function') (req.onerror as () => void)();
            return;
          }
          deletedDbs.push(name);
          if (!residualSet.has(name)) {
            currentDbs.delete(name);
          }
          if (typeof req.onsuccess === 'function') (req.onsuccess as () => void)();
        });
        return req;
      },
    },
    configurable: true,
  });

  Object.defineProperty(globalThis, 'caches', {
    value: {
      async keys() {
        return Array.from(currentCaches);
      },
      async delete(key: string) {
        if (failingCachesSet.has(key)) return false;
        deletedCaches.push(key);
        currentCaches.delete(key);
        return true;
      },
    },
    configurable: true,
  });

  return {
    localMap,
    sessionMap,
    currentDbs,
    currentCaches,
    deletedDbs,
    deletedCaches,
  };
}

describe('Account deletion hardening: Legacy Storage fail-closed check, IndexedDB, Resume, Isolation, and Rejected Accounts', () => {
  it('3 & 8. Fails closed if any legacy Firebase Storage URL exists without ever claiming deletion succeeded, while allowing OAuth avatars & Firestore inline banners', async () => {
    expect(isFirebaseStorageUrl('https://firebasestorage.googleapis.com/v0/b/mindra/o/users%2Fu1%2Fbanner.jpg')).toBe(true);
    expect(isFirebaseStorageUrl('https://mindra-490a6.firebasestorage.app/o/banner.jpg')).toBe(true);
    expect(isFirebaseStorageUrl('gs://mindra-490a6.firebasestorage.app/users/u1/banner.jpg')).toBe(true);
    expect(isFirebaseStorageUrl('https://lh3.googleusercontent.com/a/ACg8ocK123=s96-c')).toBe(false);
    expect(isFirebaseStorageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(false);

    expect(
      hasUserStorageFileReference(
        'https://firebasestorage.googleapis.com/v0/b/bucket/o/users%2Fuid_other%2Favatar.jpg',
        'uid_owner'
      )
    ).toBe(false);

    // Inline Firestore hero banner + Google OAuth photoURL must produce zero legacy Storage matches
    const cleanMatches = inspectAccountLegacyStorageReferences({
      authPhotoUrl: 'https://lh3.googleusercontent.com/a/photo=s96-c',
      userDocData: { photoURL: 'https://lh3.googleusercontent.com/a/photo=s96-c' },
      bannerDocData: { mode: 'custom', dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' },
    });
    expect(cleanMatches).toEqual([]);
    expect(() => assertNoLegacyStorageReferences(cleanMatches)).not.toThrow();

    // Legacy Firebase Storage URL in auth.photoURL or heroBanner MUST halt account deletion fail-closed
    const legacyBannerMatches = inspectAccountLegacyStorageReferences({
      authPhotoUrl: 'https://lh3.googleusercontent.com/a/photo=s96-c',
      userDocData: { photoURL: '' },
      bannerDocData: {
        mode: 'custom',
        dataUrl: 'https://firebasestorage.googleapis.com/v0/b/mindra-490a6/o/users%2Fu1%2Fhero.jpg',
      },
    });
    expect(legacyBannerMatches).toHaveLength(1);
    expect(() => assertNoLegacyStorageReferences(legacyBannerMatches, 'storage')).toThrowError(
      AccountDeletionStageError
    );

    try {
      assertNoLegacyStorageReferences(
        findLegacyStorageReferences([
          { field: 'auth.photoURL', value: 'gs://mindra-490a6.appspot.com/users/u1/avatar.jpg' },
        ]),
        'storage'
      );
      expect.unreachable('Expected legacy Storage URL to fail closed');
    } catch (err) {
      expect(err).toMatchObject({
        name: 'AccountDeletionStageError',
        stage: 'storage',
        code: 'storage/legacy-files-present-spark',
      });
      expect(toArabicErrorMessage(err)).toContain('روابط Firebase Storage قديمة');
    }

    // Verify pipeline NEVER deletes Auth or marks completed when legacy Storage check throws
    const uid = 'u_legacy_storage_blocked';
    setupMockBrowserEnv();
    let authDeleted = false;
    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'legacy@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {},
        deleteCloudCollectionsAndProfile: async () => {
          assertNoLegacyStorageReferences(legacyBannerMatches, 'storage');
        },
        deleteStorageFiles: async () => {},
        deleteAuthAccount: async () => {
          authDeleted = true;
        },
        clearLocalData: async () => {},
        signOutAfterDelete: async () => {},
      })
    ).rejects.toMatchObject({
      stage: 'storage',
      code: 'storage/legacy-files-present-spark',
    });

    expect(authDeleted).toBe(false);
    const failedState = getPendingAccountDeletionState(uid);
    expect(failedState?.status).toBe('failed');
    expect(failedState?.failedStage).toBe('storage');
    expect(failedState?.stages.firestore).toBe('pending');
    expect(failedState?.stages.auth).toBe('pending');
  });

  it('4. IndexedDB deletion fails cleanly on onblocked, onerror, and residual databases without claiming local cleanup success', async () => {
    // onblocked case
    setupMockBrowserEnv({
      initialLocal: { 'mindra:v1:user:u_idb:cache_habits': '[]' },
      initialDbs: ['mindra_offline_db', 'firebaseLocalStorageDb'],
      blockedDbs: ['firebaseLocalStorageDb'],
    });
    const blockedAttempt = await deleteIndexedDbByNameVerified(
      globalThis.indexedDB,
      'firebaseLocalStorageDb',
      { blockedGraceMs: 5, timeoutMs: 200 }
    );
    expect(blockedAttempt.status).toBe('blocked');

    await expect(
      clearAndVerifyAllLocalBrowserData({ blockedGraceMs: 5, timeoutMs: 200 })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'localCleanup',
      code: 'indexeddb/blocked',
    });

    // onerror case
    setupMockBrowserEnv({
      initialDbs: ['mindra_corrupt_db'],
      errorDbs: ['mindra_corrupt_db'],
    });
    await expect(
      clearAndVerifyAllLocalBrowserData({ blockedGraceMs: 5, timeoutMs: 200 })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'localCleanup',
    });

    // residual database still returned by indexedDB.databases() after onsuccess
    setupMockBrowserEnv({
      initialDbs: ['mindra_sticky_db'],
      residualDbsAfterDelete: ['mindra_sticky_db'],
    });
    await expect(
      clearAndVerifyAllLocalBrowserData({ blockedGraceMs: 5, timeoutMs: 200 })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'localCleanup',
    });
  });

  it('5 & 6. Fails at Auth stage without wiping local data, and resumes cleanly from failed stage without re-running completed Firestore/Storage stages', async () => {
    const uid = 'u_resume';
    const env = setupMockBrowserEnv({
      initialLocal: {
        [`mindra:v1:user:${uid}:cache_habits`]: '[{"id":"h1"}]',
        'mindra:v1:active_uid': uid,
      },
      initialSession: { draft: '1' },
      initialDbs: ['firebaseLocalStorageDb'],
      initialCaches: ['mindra-precache-v1'],
    });

    const firstCalls: string[] = [];
    // Simulate Auth failure after Firestore + Storage succeeded
    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'resume@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {
          firstCalls.push('reauth');
        },
        verifyDeletePermissions: async () => {
          firstCalls.push('permissionCheck');
        },
        deleteCloudCollectionsAndProfile: async () => {
          firstCalls.push('firestore');
        },
        deleteStorageFiles: async () => {
          firstCalls.push('storage');
        },
        deleteAuthAccount: async () => {
          firstCalls.push('auth');
          const err = new Error('auth/requires-recent-login') as Error & { code: string };
          err.code = 'auth/requires-recent-login';
          throw err;
        },
        clearLocalData: async () => {
          firstCalls.push('localCleanup');
        },
        signOutAfterDelete: async () => {
          firstCalls.push('signOut');
        },
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'auth',
      code: 'auth/requires-recent-login',
    });

    expect(firstCalls).toEqual(['reauth', 'permissionCheck', 'firestore', 'storage', 'auth']);
    expect(env.localMap.has(`mindra:v1:user:${uid}:cache_habits`)).toBe(true);

    // Persisted deletion checkpoint reflects exact stage statuses
    const savedCheckpoint = getPendingAccountDeletionState(uid);
    expect(savedCheckpoint).not.toBeNull();
    expect(savedCheckpoint?.status).toBe('failed');
    expect(savedCheckpoint?.failedStage).toBe('auth');
    expect(savedCheckpoint?.stages).toEqual({
      reauth: 'succeeded',
      permissionCheck: 'succeeded',
      firestore: 'succeeded',
      storage: 'succeeded',
      auth: 'failed',
      localCleanup: 'pending',
    });
    expect(toArabicErrorMessage(new AccountDeletionStageError('auth', 'auth/requires-recent-login', 'need reauth'))).toContain(
      'حذف حساب المصادقة'
    );

    // Resume from checkpoint -> skips firestore & storage, runs auth -> localCleanup -> signOut
    const resumeCalls: string[] = [];
    let isResumeFlagSeen = false;
    const completedState = await executeAccountDeletionPipeline({
      uid,
      email: 'resume@example.com',
      shouldDeleteCloudData: true,
      initialState: savedCheckpoint,
      reauthenticateFirst: async () => {
        resumeCalls.push('reauth');
      },
      verifyDeletePermissions: async ({ isResumeAfterFirestore }) => {
        isResumeFlagSeen = isResumeAfterFirestore;
        resumeCalls.push('permissionCheck');
      },
      deleteCloudCollectionsAndProfile: async () => {
        resumeCalls.push('firestore');
      },
      deleteStorageFiles: async () => {
        resumeCalls.push('storage');
      },
      deleteAuthAccount: async () => {
        resumeCalls.push('auth');
      },
      clearLocalData: async () => {
        resumeCalls.push('localCleanup');
        const stateKey = getDeletionStateStorageKey(uid);
        await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
        env.localMap.delete(stateKey);
      },
      signOutAfterDelete: async () => {
        resumeCalls.push('signOut');
      },
    });

    expect(isResumeFlagSeen).toBe(true);
    expect(resumeCalls).toEqual(['reauth', 'permissionCheck', 'auth', 'localCleanup', 'signOut']);
    expect(completedState.status).toBe('completed');
    expect(env.localMap.size).toBe(0);
    expect(env.sessionMap.size).toBe(0);
    expect(env.currentDbs.size).toBe(0);
    expect(env.currentCaches.size).toBe(0);
    expect(readAccountDeletionState(uid)).toBeNull();
  });

  it('4 & 6b. Recovers interrupted post-Auth localCleanup checkpoint even after signed-out page reload', async () => {
    const uid = 'u_post_auth_cleanup';
    const env = setupMockBrowserEnv({
      initialLocal: {
        [`mindra:v1:user:${uid}:cache_habits`]: '[{"id":"h1"}]',
      },
      initialDbs: ['mindra_locked_db'],
      blockedDbs: ['mindra_locked_db'],
    });

    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'postauth@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {},
        deleteCloudCollectionsAndProfile: async () => {},
        deleteStorageFiles: async () => {},
        deleteAuthAccount: async () => {},
        clearLocalData: async () => {
          const stateKey = getDeletionStateStorageKey(uid);
          await clearAndVerifyAllLocalBrowserData({
            preserveKey: stateKey,
            blockedGraceMs: 5,
            timeoutMs: 150,
          });
        },
        signOutAfterDelete: async () => {},
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'localCleanup',
      code: 'indexeddb/blocked',
    });

    const recovered = findPendingLocalCleanupDeletionState();
    expect(recovered).not.toBeNull();
    expect(recovered?.uid).toBe(uid);
    expect(recovered?.stages.auth).toBe('succeeded');
    expect(recovered?.stages.localCleanup).toBe('failed');
    expect(env.localMap.has(getDeletionStateStorageKey(uid))).toBe(true);
  });

  it('9. Re-registering after account deletion never restores old habits, banner, calendar, or tour state', () => {
    const oldUid = 'uid_deleted_before';
    const newUid = 'uid_reregistered_new';
    const env = setupMockBrowserEnv();

    writeUserStore(oldUid, 'cache_habits', [{ id: 'h_old', title: 'عادة محذوفة' }]);
    writeUserStore(oldUid, 'hero_banner_v1', { mode: 'custom', dataUrl: 'data:image/jpeg;base64,OLD' });
    saveCalendarPlannerStore(oldUid, {
      mode: 'both',
      days: { '2026-12-10': { text: 'خطة قديمة', stickers: [], strokes: [], updatedAt: 1 } },
      months: {},
    });
    markTourSeenOnce(oldUid);

    clearAllMindraBrowserData();
    setActiveStorageUid(newUid);

    expect(env.localMap.get(`mindra:v1:user:${oldUid}:cache_habits`)).toBeUndefined();
    expect(readUserStore(newUid, 'cache_habits', [])).toEqual([]);
    expect(readUserStore(newUid, 'hero_banner_v1', { mode: 'default' })).toEqual({
      mode: 'default',
    });
    expect(loadCalendarPlannerStore(newUid).days).toEqual({});
    expect(hasSeenTourOnce(newUid)).toBe(false);
  });

  it('10. Rejected account is blocked at permissionCheck stage so cloud data, Storage, Auth, and local state remain intact', async () => {
    const uid = 'u_rejected_keep';
    const env = setupMockBrowserEnv({
      initialLocal: {
        [`mindra:v1:user:${uid}:cache_habits`]: '[{"id":"h_keep"}]',
      },
    });
    const calls: string[] = [];

    const rejectedUser = {
      uid,
      email: 'rejected@example.com',
      emailVerified: true,
      displayName: 'مرفوض',
      photoURL: '',
    } as unknown as User;
    const rejectedProfile = mapDocToUserProfile(rejectedUser, {
      uid,
      accountStatus: 'rejected',
      licenseType: 'none',
      licenseStatus: 'inactive',
      preferences: { theme: 'light', locale: 'ar', weekStartsOn: 6 },
    });

    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'rejected@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {
          calls.push('reauth');
        },
        verifyDeletePermissions: async () => {
          calls.push('permissionCheck');
          if (!hasFullAppAccess(rejectedUser, rejectedProfile)) {
            throw new AccountDeletionStageError(
              'permissionCheck',
              'permission-denied',
              'الحساب مرفوض ولا يملك صلاحية حذف البيانات السحابية'
            );
          }
        },
        deleteCloudCollectionsAndProfile: async () => {
          calls.push('firestore');
        },
        deleteStorageFiles: async () => {
          calls.push('storage');
        },
        deleteAuthAccount: async () => {
          calls.push('auth');
        },
        clearLocalData: async () => {
          calls.push('localCleanup');
        },
        signOutAfterDelete: async () => {
          calls.push('signOut');
        },
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'permissionCheck',
      code: 'permission-denied',
    });

    expect(calls).toEqual(['reauth', 'permissionCheck']);
    expect(calls).not.toContain('firestore');
    expect(calls).not.toContain('storage');
    expect(calls).not.toContain('auth');
    expect(calls).not.toContain('localCleanup');
    expect(env.localMap.get(`mindra:v1:user:${uid}:cache_habits`)).toBe('[{"id":"h_keep"}]');
    expect(hasFullAppAccess(rejectedUser, rejectedProfile)).toBe(false);
  });

  it('11. Aborts account deletion BEFORE Firestore/Storage/Auth when LocalStorage fails or throws QuotaExceededError', async () => {
    const uid = 'u_quota_fail';
    const calls: string[] = [];
    const dispatchedEvents: string[] = [];

    // Case A: QuotaExceededError on setItem
    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent(ev: { type?: string }) {
          if (ev?.type) dispatchedEvents.push(ev.type);
          return true;
        },
        localStorage: {
          length: 0,
          key: () => null,
          getItem: () => null,
          setItem() {
            const err = new Error('Storage quota exceeded') as Error & { name: string };
            err.name = 'QuotaExceededError';
            throw err;
          },
          removeItem() {},
        },
      },
      configurable: true,
    });

    const initialState = createInitialAccountDeletionState(uid, 'quota@example.com');
    expect(() => writeAccountDeletionState(initialState)).toThrowError(AccountDeletionStageError);
    expect(() => writeAccountDeletionState(initialState)).toThrowError(/QuotaExceededError/);

    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'quota@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {
          calls.push('reauth');
        },
        verifyDeletePermissions: async () => {
          calls.push('permissionCheck');
        },
        deleteCloudCollectionsAndProfile: async () => {
          calls.push('firestore');
        },
        deleteStorageFiles: async () => {
          calls.push('storage');
        },
        deleteAuthAccount: async () => {
          calls.push('auth');
        },
        clearLocalData: async () => {
          calls.push('localCleanup');
        },
        signOutAfterDelete: async () => {
          calls.push('signOut');
        },
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      code: 'deletion-state/quota-exceeded',
    });

    expect(calls).toEqual([]);
    expect(dispatchedEvents).toEqual([]);

    // Case B: Silent write drop (setItem doesn't throw, but getItem read-back returns null/mismatch)
    const silentStore = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent(ev: { type?: string }) {
          if (ev?.type) dispatchedEvents.push(ev.type);
          return true;
        },
        localStorage: {
          get length() {
            return silentStore.size;
          },
          key: (i: number) => Array.from(silentStore.keys())[i] ?? null,
          getItem: () => null, // Read-back fails!
          setItem(k: string, v: string) {
            silentStore.set(k, v);
          },
          removeItem(k: string) {
            silentStore.delete(k);
          },
        },
      },
      configurable: true,
    });

    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'readback@example.com',
        shouldDeleteCloudData: true,
        reauthenticateFirst: async () => {
          calls.push('reauth');
        },
        deleteCloudCollectionsAndProfile: async () => {
          calls.push('firestore');
        },
        deleteStorageFiles: async () => {
          calls.push('storage');
        },
        deleteAuthAccount: async () => {
          calls.push('auth');
        },
        clearLocalData: async () => {
          calls.push('localCleanup');
        },
        signOutAfterDelete: async () => {
          calls.push('signOut');
        },
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      code: 'deletion-state/readback-missing',
    });

    expect(calls).toEqual([]);
    expect(dispatchedEvents).toEqual([]);
  });

  it('12. Preserves account deletion state key if clearAndVerifyAllLocalBrowserData fails even without preserveKey', async () => {
    const uid = 'u_keep_state_on_fail';
    const stateKey = getDeletionStateStorageKey(uid);
    const env = setupMockBrowserEnv({
      initialLocal: {
        [`mindra:v1:user:${uid}:cache_habits`]: '[{"id":"h1"}]',
        [stateKey]: JSON.stringify(createInitialAccountDeletionState(uid, 'keep@example.com')),
      },
      initialDbs: ['mindra_blocked_db'],
      blockedDbs: ['mindra_blocked_db'],
    });

    await expect(
      clearAndVerifyAllLocalBrowserData({ blockedGraceMs: 5, timeoutMs: 150 })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'localCleanup',
    });

    // User cache wiped, but deletion state checkpoint remains intact for retry
    expect(env.localMap.has(`mindra:v1:user:${uid}:cache_habits`)).toBe(false);
    expect(env.localMap.has(stateKey)).toBe(true);
  });
});

describe('testFirestoreConnection & error classification (7 required cases)', () => {
  it('1. Connects successfully on first attempt without error logging', async () => {
    let probes = 0;
    const waits: number[] = [];
    const loggedErrors: string[] = [];

    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        probes += 1;
      },
      wait: async (ms) => {
        waits.push(ms);
      },
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('online');
    expect(probes).toBe(1);
    expect(waits).toEqual([]);
    expect(loggedErrors).toEqual([]);
  });

  it('2. Retries after first transient failure and succeeds on second attempt', async () => {
    let probes = 0;
    const waits: number[] = [];
    const loggedErrors: string[] = [];

    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      retryDelaysMs: [900, 1800],
      probeServer: async () => {
        probes += 1;
        if (probes === 1) {
          const err = new Error('client is offline') as Error & { code: string };
          err.code = 'unavailable';
          throw err;
        }
      },
      wait: async (ms) => {
        waits.push(ms);
      },
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('online');
    expect(probes).toBe(2);
    expect(waits).toEqual([900]);
    expect(loggedErrors).toEqual([]);
  });

  it('3. Exhausts all 3 attempts on persistent network/unavailable error and returns offline', async () => {
    let probes = 0;
    const waits: number[] = [];
    const loggedErrors: string[] = [];

    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      retryDelaysMs: [900, 1800],
      probeServer: async () => {
        probes += 1;
        const err = new Error('The service is currently unavailable.') as Error & { code: string };
        err.code = 'unavailable';
        throw err;
      },
      wait: async (ms) => {
        waits.push(ms);
      },
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('offline');
    expect(probes).toBe(3);
    expect(waits).toEqual([900, 1800]);
    // Expected transient offline errors must not spam console.error
    expect(loggedErrors).toEqual([]);
  });

  it('4. Treats permission-denied strictly as server reachability proof (online), not user authorization', async () => {
    const err = Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    });
    const classification = classifyFirestoreProbeError(err);
    expect(classification.category).toBe('server_reachable');
    expect(classification.connectionStatus).toBe('online');

    let probes = 0;
    const loggedErrors: string[] = [];
    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        probes += 1;
        throw err;
      },
      wait: async () => {},
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('online');
    expect(probes).toBe(1);
    expect(loggedErrors).toEqual([]);
  });

  it('5. Treats unauthenticated strictly as server reachability proof (online), not user authorization', async () => {
    const err = Object.assign(new Error('Authentication required'), {
      code: 'unauthenticated',
    });
    const classification = classifyFirestoreProbeError(err);
    expect(classification.category).toBe('server_reachable');
    expect(classification.connectionStatus).toBe('online');

    let probes = 0;
    const loggedErrors: string[] = [];
    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        probes += 1;
        throw err;
      },
      wait: async () => {},
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('online');
    expect(probes).toBe(1);
    expect(loggedErrors).toEqual([]);
  });

  it('6. Classifies unavailable as retryable network_transient and returns offline cleanly', async () => {
    const err = Object.assign(new Error('unavailable'), { code: 'firestore/unavailable' });
    const classification = classifyFirestoreProbeError(err);
    expect(classification.category).toBe('network_transient');
    expect(classification.connectionStatus).toBe('offline');
    expect(classification.retryable).toBe(true);
    expect(classification.isExpectedTransient).toBe(true);

    const loggedErrors: string[] = [];
    const result = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        throw err;
      },
      wait: async () => {},
      onErrorLog: (msg) => loggedErrors.push(msg),
    });

    expect(result).toBe('offline');
    expect(loggedErrors).toEqual([]);
  });

  it('7. Never classifies unknown or Firebase internal errors as online and logs real errors', async () => {
    const unknownErr = new Error('Unexpected malformed response');
    const unknownClass = classifyFirestoreProbeError(unknownErr);
    expect(unknownClass.category).toBe('unknown');
    expect(unknownClass.connectionStatus).toBe('offline');
    expect(unknownClass.isExpectedTransient).toBe(false);

    const unknownLogs: string[] = [];
    const unknownResult = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        throw unknownErr;
      },
      wait: async () => {},
      onErrorLog: (msg) => unknownLogs.push(msg),
    });

    expect(unknownResult).toBe('offline');
    expect(unknownLogs).toHaveLength(1);
    expect(unknownLogs[0]).toContain('unknown');

    // Also verify Firebase internal error classification
    const internalErr = Object.assign(new Error('Internal assertion'), { code: 'internal' });
    const internalClass = classifyFirestoreProbeError(internalErr);
    expect(internalClass.category).toBe('firebase_internal');
    expect(internalClass.connectionStatus).toBe('offline');

    const internalLogs: string[] = [];
    const internalResult = await testFirestoreConnectionWithDeps({
      isConfigured: true,
      probeServer: async () => {
        throw internalErr;
      },
      wait: async () => {},
      onErrorLog: (msg) => internalLogs.push(msg),
    });

    expect(internalResult).toBe('offline');
    expect(internalLogs).toHaveLength(1);
    expect(internalLogs[0]).toContain('firebase_internal');
  });
});

describe('Interrupted Auth (auth: running) account deletion recovery', () => {
  it('13. Preserves in-memory auth:succeeded if checkpoint write fails AFTER deleteUser succeeds, leaving recoverable auth:running on disk', async () => {
    const uid = 'u_auth_persist_fail';
    const memoryStorage = new Map<string, string>();
    let failAuthSucceededPersist = true;

    Object.defineProperty(globalThis, 'window', {
      value: {
        dispatchEvent: () => true,
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key: (i: number) => Array.from(memoryStorage.keys())[i] ?? null,
          getItem: (k: string) => memoryStorage.get(k) ?? null,
          setItem(k: string, v: string) {
            if (failAuthSucceededPersist && v.includes('"auth":"succeeded"')) {
              const err = new Error('Simulated crash writing auth:succeeded') as Error & { name: string };
              err.name = 'QuotaExceededError';
              throw err;
            }
            memoryStorage.set(k, v);
          },
          removeItem: (k: string) => memoryStorage.delete(k),
        },
        sessionStorage: { length: 0, clear() {} },
      },
      configurable: true,
    });

    const observedStates: Array<{ auth: string; status: string }> = [];

    await expect(
      executeAccountDeletionPipeline({
        uid,
        email: 'crash@example.com',
        shouldDeleteCloudData: true,
        onStateChange: (s) => observedStates.push({ auth: s.stages.auth, status: s.status }),
        reauthenticateFirst: async () => {},
        deleteCloudCollectionsAndProfile: async () => {},
        deleteStorageFiles: async () => {},
        deleteAuthAccount: async () => {},
        clearLocalData: async () => {},
        signOutAfterDelete: async () => {},
      })
    ).rejects.toMatchObject({
      stage: 'auth',
      code: 'deletion-state/quota-exceeded',
    });

    // In-memory callback must NOT downgrade auth to 'failed' when deleteAuthAccount already succeeded
    const lastObserved = observedStates[observedStates.length - 1];
    expect(lastObserved?.auth).toBe('succeeded');

    // Disk checkpoint still holds auth:running
    const diskState = readAccountDeletionState(uid);
    expect(diskState?.stages.firestore).toBe('succeeded');
    expect(diskState?.stages.storage).toBe('succeeded');
    expect(diskState?.stages.auth).toBe('running');

    // findRecoverableAccountDeletionState MUST detect auth:running after reload
    const recoverable = findRecoverableAccountDeletionState();
    expect(recoverable?.uid).toBe(uid);
    expect(recoverable?.stages.auth).toBe('running');

    // Signed-out probe without active session stays unverified (cannot verify Auth state on Spark without backend)
    const signedOutProbe = await verifyAuthAccountDuringRecoveryWithDeps({
      targetUid: uid,
      currentUser: null,
      reloadUser: async () => null,
    });
    expect(signedOutProbe.outcome).toBe('unknown_unauthenticated');
    expect(signedOutProbe.verificationSource).toBeNull();

    // Active session probe detecting auth/user-not-found returns client_sdk verification & runs localCleanup without reauth
    failAuthSucceededPersist = false;
    const mockUser = { uid } as unknown as User;
    const actions: string[] = [];

    const finished = await recoverInterruptedAccountDeletionWithDeps({
      pendingState: recoverable!,
      probeAuthAccount: () =>
        verifyAuthAccountDuringRecoveryWithDeps({
          targetUid: uid,
          currentUser: mockUser,
          reloadUser: async () => {
            const err = new Error('user not found') as Error & { code: string };
            err.code = 'auth/user-not-found';
            throw err;
          },
        }),
      runLocalCleanupOnly: async (resolvedState) => {
        actions.push(`localCleanup:${resolvedState.stages.auth}:${resolvedState.authVerificationSource}`);
        clearAccountDeletionState(uid);
        return {
          ...resolvedState,
          status: 'completed',
          stages: { ...resolvedState.stages, localCleanup: 'succeeded' },
        };
      },
      runRemainingDeletionPipeline: async () => {
        actions.push('fullPipeline');
        throw new Error('Should NOT ask for reauth when Auth user is already deleted');
      },
    });

    expect(actions).toEqual(['localCleanup:succeeded:client_sdk']);
    expect(finished.status).toBe('completed');
    expect(findRecoverableAccountDeletionState()).toBeNull();
  });

  it('14. Requires reauth and completes Auth deletion when recovery probe confirms auth:running account STILL EXISTS', async () => {
    const uid = 'u_auth_still_exists';
    const initial = createInitialAccountDeletionState(uid, 'exists@example.com');
    initial.stages = {
      reauth: 'succeeded',
      permissionCheck: 'succeeded',
      firestore: 'succeeded',
      storage: 'succeeded',
      auth: 'running',
      localCleanup: 'pending',
    };
    const mockUser = { uid } as unknown as User;
    const actions: string[] = [];

    const finished = await recoverInterruptedAccountDeletionWithDeps({
      pendingState: initial,
      persistResolvedState: () => {},
      probeAuthAccount: () =>
        verifyAuthAccountDuringRecoveryWithDeps({
          targetUid: uid,
          currentUser: mockUser,
          reloadUser: async (u) => {
            actions.push('reloadSucceeded');
            return u;
          },
        }),
      runLocalCleanupOnly: async () => {
        actions.push('skipAuthCleanup');
        throw new Error('Must NOT skip Auth deletion when user still exists');
      },
      runRemainingDeletionPipeline: async (resolvedState, activeUser) => {
        actions.push(`reauthAndDeleteAuth:${resolvedState.stages.auth}:${activeUser.uid}`);
        return {
          ...resolvedState,
          status: 'completed',
          stages: { ...resolvedState.stages, auth: 'succeeded', localCleanup: 'succeeded' },
        };
      },
    });

    expect(actions).toEqual(['reloadSucceeded', `reauthAndDeleteAuth:failed:${uid}`]);
    expect(finished.status).toBe('completed');
  });

  it('15. Does NOT assume deleted or failed when auth:running is recovered while signed out (user === null) and preserves checkpoint', async () => {
    const uid = 'u_signed_out_ambiguous';
    const memoryStorage = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          get length() {
            return memoryStorage.size;
          },
          key: (i: number) => Array.from(memoryStorage.keys())[i] ?? null,
          getItem: (k: string) => memoryStorage.get(k) ?? null,
          setItem: (k: string, v: string) => memoryStorage.set(k, v),
          removeItem: (k: string) => memoryStorage.delete(k),
        },
      },
      configurable: true,
    });

    const interrupted = createInitialAccountDeletionState(uid, 'signedout@example.com');
    interrupted.stages = {
      reauth: 'succeeded',
      permissionCheck: 'succeeded',
      firestore: 'succeeded',
      storage: 'succeeded',
      auth: 'running',
      localCleanup: 'pending',
    };
    writeAccountDeletionState(interrupted);

    const detected = findRecoverableAccountDeletionState();
    expect(detected?.uid).toBe(uid);
    expect(detected?.stages.auth).toBe('running');

    const probe = await verifyAuthAccountDuringRecoveryWithDeps({
      targetUid: uid,
      currentUser: null,
      reloadUser: async () => null,
    });
    expect(probe.outcome).toBe('unknown_unauthenticated');
    expect(probe.verificationSource).toBeNull();

    const sideEffects: string[] = [];
    await expect(
      recoverInterruptedAccountDeletionWithDeps({
        pendingState: detected!,
        probeAuthAccount: async () => probe,
        runLocalCleanupOnly: async () => {
          sideEffects.push('localCleanup');
          return detected!;
        },
        runRemainingDeletionPipeline: async () => {
          sideEffects.push('fullPipeline');
          return detected!;
        },
      })
    ).rejects.toMatchObject({
      stage: 'auth',
      code: 'auth/verification-required-signed-out',
    });

    // Neither assumed deleted nor failed; state stays preserved on disk
    expect(sideEffects).toEqual([]);
    expect(readAccountDeletionState(uid)?.stages.auth).toBe('running');
  });

  it('16. Manual browser cleanup clears app caches but NEVER marks Auth succeeded or removes deletion state, and signOut cleanup preserves unresolved state', async () => {
    const uid = 'u_manual_cleanup_never_auth_succeeded';
    const stateKey = getDeletionStateStorageKey(uid);
    const cacheKey = `mindra:v1:user:${uid}:cache_habits`;
    const env = setupMockBrowserEnv({
      initialLocal: {
        [cacheKey]: '[{"id":"h1"}]',
        'mindra:v1:active_uid': uid,
      },
      initialSession: { temp_session_key: '123' },
      initialDbs: ['mindra_offline_db'],
      initialCaches: ['mindra-precache-v1'],
    });

    const interrupted = createInitialAccountDeletionState(uid, 'manual@example.com');
    interrupted.stages = {
      reauth: 'succeeded',
      permissionCheck: 'succeeded',
      firestore: 'succeeded',
      storage: 'succeeded',
      auth: 'running',
      localCleanup: 'pending',
    };
    writeAccountDeletionState(interrupted);

    // clearAllMindraBrowserData (used by signOutUser) must wipe user cache without deleting account deletion state
    clearAllMindraBrowserData();
    expect(env.localMap.has(cacheKey)).toBe(false);
    expect(env.localMap.has(stateKey)).toBe(true);

    // retryPendingLocalCleanup strictly refuses unverified Auth state while preserving checkpoints
    await expect(
      retryPendingLocalCleanup(interrupted)
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'auth',
      code: 'auth/verification-required-signed-out',
    });
    expect(env.localMap.has(stateKey)).toBe(true);

    // Explicit manual browser cleanup clears caches & local stateKey WITHOUT claiming Auth succeeded
    env.localMap.set(cacheKey, '[{"id":"h2"}]');
    const observed: Array<{ auth: string; status: string; localCleanup: string; src: unknown }> = [];

    const finalized = await completeLocalCleanupAfterConfirmedSignedOutAuth(
      interrupted,
      (nextState) => {
        observed.push({
          auth: nextState.stages.auth,
          status: nextState.status,
          localCleanup: nextState.stages.localCleanup,
          src: nextState.authVerificationSource,
        });
      }
    );

    expect(env.localMap.has(cacheKey)).toBe(false);
    expect(env.localMap.has(stateKey)).toBe(false);
    expect(finalized.stages.auth).toBe('running');
    expect(finalized.authVerificationSource).toBeNull();
    expect(finalized.stages.localCleanup).toBe('succeeded');
    expect(finalized.status).toBe('completed');
    expect(observed.at(-1)).toEqual({
      auth: 'running',
      status: 'completed',
      localCleanup: 'succeeded',
      src: null,
    });
  });

  it('17. Blocks re-registration (signUpWithEmail) while an unresolved Auth deletion checkpoint exists', async () => {
    const uid = 'u_block_resignup';
    setupMockBrowserEnv();

    const unresolved = createInitialAccountDeletionState(uid, 'blocked@example.com');
    unresolved.stages = {
      reauth: 'succeeded',
      permissionCheck: 'succeeded',
      firestore: 'succeeded',
      storage: 'succeeded',
      auth: 'running',
      localCleanup: 'pending',
    };
    unresolved.status = 'failed';
    unresolved.failedStage = 'auth';
    unresolved.lastErrorCode = 'auth/verification-required-signed-out';
    writeAccountDeletionState(unresolved);

    await expect(
      signUpWithEmail('blocked@example.com', 'Secret123!', 'Test User')
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'auth',
      code: 'auth/unresolved-deletion-state',
    });

    // Checkpoints remain intact
    expect(findRecoverableAccountDeletionState()?.uid).toBe(uid);
  });

  it('18. Unifies the named Firestore database across app config, firebase.json, vitest.rules.config.ts, and emulatorHelpers', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { loadEmulatorConfig } = await import('../../../tests/emulatorHelpers');
    const root = process.cwd();

    expect(MINDRA_PROJECT_ID).toBe('mindra-490a6');
    expect(MINDRA_FIRESTORE_DATABASE_ID).toBe('ai-studio-e4d41b65-50be-4a43-bb17-5d3c4f4bae01');

    const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')) as {
      firestore?: { database?: string };
    };
    expect(firebaseJson.firestore?.database).toBe(MINDRA_FIRESTORE_DATABASE_ID);

    const rulesConfigSrc = fs.readFileSync(path.join(root, 'vitest.rules.config.ts'), 'utf8');
    expect(rulesConfigSrc).toContain(MINDRA_FIRESTORE_DATABASE_ID);
    expect(rulesConfigSrc).toContain('fileParallelism: false');

    const emulatorCfg = loadEmulatorConfig();
    expect(emulatorCfg.projectId).toBe(MINDRA_PROJECT_ID);
    expect(emulatorCfg.databaseId).toBe(MINDRA_FIRESTORE_DATABASE_ID);
    expect(emulatorCfg.databaseId).not.toBe('(default)');

    const firestoreRulesTestSrc = fs.readFileSync(
      path.join(root, 'tests/firestore.rules.test.ts'),
      'utf8'
    );
    expect(firestoreRulesTestSrc).toContain('createNamedEmulatorHarness');
    expect(firestoreRulesTestSrc).not.toContain('testEnv.authenticatedContext(');
    expect(fs.existsSync(path.join(root, 'tests/storage.rules.test.ts'))).toBe(false);
  });
});

describe('Firebase Spark Client-SDK architecture, UID lock & cross-device sync', () => {
  it('19. Maps UID-scoped Firestore deletion lock into local AccountDeletionState accurately across devices', () => {
    const uid = 'u_lock_mirror';
    expect(getAccountDeletionLockDocPath(uid)).toBe('users/u_lock_mirror/accountDeletion/state');

    const cloudDeletedMirror = toAccountDeletionStateFromLock({
      uid,
      email: 'mirror@example.com',
      status: 'cloud_deleted',
      phase: 'auth',
      failedStage: 'auth',
      lastErrorCode: 'auth/requires-recent-login',
      lastErrorMessage: 'Reauth required',
    });

    expect(cloudDeletedMirror.uid).toBe(uid);
    expect(cloudDeletedMirror.lockPath).toBe('users/u_lock_mirror/accountDeletion/state');
    expect(cloudDeletedMirror.cloudLockStatus).toBe('cloud_deleted');
    expect(cloudDeletedMirror.stages.reauth).toBe('succeeded');
    expect(cloudDeletedMirror.stages.permissionCheck).toBe('succeeded');
    expect(cloudDeletedMirror.stages.firestore).toBe('succeeded');
    expect(cloudDeletedMirror.stages.storage).toBe('succeeded');
    expect(cloudDeletedMirror.stages.auth).toBe('failed');
    expect(cloudDeletedMirror.stages.localCleanup).toBe('pending');
  });

  it('20. Refuses unverified Auth outcome promotion without active client_sdk verification source', () => {
    const initial = createInitialAccountDeletionState('u_unver', 'unver@example.com');
    initial.stages.firestore = 'succeeded';
    initial.stages.storage = 'succeeded';
    initial.stages.auth = 'running';

    const refused = applyVerifiedAuthRecoveryOutcome(initial, 'deleted');
    expect(refused.stages.auth).toBe('running');
    expect(refused.authVerificationSource).toBeNull();
    expect(refused.lastErrorCode).toBe('auth/verification-required-signed-out');

    const promoted = applyVerifiedAuthRecoveryOutcome(initial, 'deleted', {
      verificationSource: 'client_sdk',
    });
    expect(promoted.stages.auth).toBe('succeeded');
    expect(promoted.authVerificationSource).toBe('client_sdk');
  });

  it('21. Security & Spark audit: zero Cloud Functions, Firebase Storage, httpsCallable, or firebase-admin references remain in codebase', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    expect(fs.existsSync(path.join(root, 'functions'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'src/services/accountDeletionServerService.ts'))).toBe(false);

    const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8')) as {
      firestore?: { database?: string };
      functions?: unknown;
      storage?: unknown;
      emulators?: { functions?: unknown; storage?: unknown };
    };
    expect(firebaseJson.functions).toBeUndefined();
    expect(firebaseJson.storage).toBeUndefined();
    expect(firebaseJson.emulators?.functions).toBeUndefined();
    expect(firebaseJson.emulators?.storage).toBeUndefined();
    expect(firebaseJson.firestore?.database).toBe(MINDRA_FIRESTORE_DATABASE_ID);

    const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkgJson.scripts?.['build:functions']).toBeUndefined();
    expect(pkgJson.scripts?.['test:functions']).toBeUndefined();
    expect(pkgJson.scripts?.['test:rules']).not.toContain('storage');
    expect(pkgJson.dependencies?.['firebase-functions']).toBeUndefined();
    expect(pkgJson.dependencies?.['firebase-admin']).toBeUndefined();
    expect(pkgJson.devDependencies?.['firebase-functions']).toBeUndefined();
    expect(pkgJson.devDependencies?.['firebase-admin']).toBeUndefined();

    const walk = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name === '__tests__') continue;
          files.push(...walk(full));
        } else if (e.name.endsWith('.ts') || e.name.endsWith('.tsx')) {
          files.push(full);
        }
      }
      return files;
    };

    const clientFiles = [...walk(path.join(root, 'src')), ...walk(path.join(root, 'tests'))];
    expect(clientFiles.length).toBeGreaterThan(10);
    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('firebase/functions');
      expect(content).not.toContain('firebase/storage');
      expect(content).not.toContain('getStorage(');
      expect(content).not.toContain('httpsCallable');
      expect(content).not.toContain('firebase-admin');
      expect(content).not.toContain('firebase-functions');
      expect(content).not.toContain('private_key');
    }
  });

  it('22. Spark storage.rules has no cross-DB (default) lookups or Admin-SDK locks', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const storageRulesSrc = fs.readFileSync(path.join(process.cwd(), 'storage.rules'), 'utf8');
    const storageRulesCode = storageRulesSrc.replace(/\/\/.*/g, '');
    expect(storageRulesCode).toContain("rules_version = '2';");
    expect(storageRulesCode).toContain('match /users/{userId}/{allPaths=**}');
    expect(storageRulesCode).not.toContain('(default)');
    expect(storageRulesCode).not.toContain('firestore.get');
    expect(storageRulesCode).not.toContain('firestore.exists');
    expect(storageRulesCode).not.toContain('accountDeletionLocks');
    expect(storageRulesCode).not.toContain('hasDeletionLockTokenClaim');
  });

  it('23. firestore.rules enforces UID-scoped deletion lock across all collections without central Admin collections', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const rules = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');

    expect(rules).toContain('function hasDeletionLock(userId)');
    expect(rules).toContain('function canReadOrDrainUserSubcollection(userId)');
    expect(rules).toContain('match /accountDeletion/{docId}');
    expect(rules).not.toContain('accountDeletionRecords');
    expect(rules).not.toContain('accountDeletionLocks');
    expect(rules).not.toContain('preAuthRateLimits');
    expect(rules).not.toContain('hasDeletionLockTokenClaim');

    expect(rules).toMatch(
      /function hasAppAccess\(userId\)\s*\{[\s\S]*?!hasDeletionLock\(userId\)/
    );
    expect(rules).toMatch(
      /function canUpdateUser\(userId\)\s*\{[\s\S]*?!hasDeletionLock\(userId\)/
    );
    for (const subcol of [
      'accountDeletion',
      'devices',
      'appState',
      'habits',
      'habitEntries',
      'notes',
      'dailyMetrics',
      'monthlyGoals',
    ]) {
      expect(rules).toContain(`match /${subcol}/`);
    }
  });

  it('24. Keeps every firestore.rules allow condition well below the 1000-expression limit without duplicating deletion-lock or admin checks', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const rulesRaw = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    const rules = rulesRaw.replace(/\/\/.*/g, '');

    const funcs = new Map<string, string>();
    const fnPat = /function\s+([A-Za-z_0-9]+)\s*\([^)]*\)\s*\{/g;
    let m: RegExpExecArray | null;
    while ((m = fnPat.exec(rules)) !== null) {
      let i = fnPat.lastIndex;
      let depth = 1;
      while (i < rules.length && depth > 0) {
        if (rules[i] === '{') depth++;
        else if (rules[i] === '}') depth--;
        i++;
      }
      funcs.set(m[1], rules.slice(fnPat.lastIndex, i - 1));
    }

    const celRawNodes = (expr: string): number => {
      const cleaned = expr
        .replace(/\blet\s+[A-Za-z_0-9]+\s*=/g, '')
        .replace(/\breturn\b/g, '')
        .replace(/\/databases\/\$\(database\)\/documents(?:\/[^\s)]+)+/g, ' __PATH__ ');
      const matches = cleaned.match(
        /"[^"]*"|'[^']*'|&&|\|\||==|!=|<=|>=|[+\-*/%!<>]|\bin\b|\bis\b|[A-Za-z_][A-Za-z_0-9]*|\d+|\[/g
      );
      return matches ? matches.length : 0;
    };

    const celExpanded = (expr: string, depth = 0): number => {
      expect(depth).toBeLessThan(20);
      let extra = 0;
      const callPat = /\b([A-Za-z_][A-Za-z_0-9]*)\s*\(/g;
      let cm: RegExpExecArray | null;
      while ((cm = callPat.exec(expr)) !== null) {
        const fnBody = funcs.get(cm[1]);
        if (fnBody !== undefined) {
          extra += celExpanded(fnBody, depth + 1);
        }
      }
      return celRawNodes(expr) + extra;
    };

    const allowPat = /allow\s+([^:]+):\s*if\s*([^;]+);/g;
    const counts: Array<{ ops: string; cel: number }> = [];
    let am: RegExpExecArray | null;
    while ((am = allowPat.exec(rules)) !== null) {
      const cel = celExpanded(am[2]);
      counts.push({ ops: am[1].trim(), cel });
      expect(cel).toBeLessThan(850);
    }
    expect(counts.length).toBeGreaterThan(20);

    const canUpdateUserBody = funcs.get('canUpdateUser') ?? '';
    const canUpdateUserAuthBody = funcs.get('canUpdateUserAuthorized') ?? '';
    expect(canUpdateUserBody.match(/hasDeletionLock\(/g)?.length).toBe(1);
    expect(canUpdateUserAuthBody.match(/hasDeletionLock\(/g)?.length).toBe(1);
    expect(canUpdateUserAuthBody.match(/isAdminEmail\(/g)?.length).toBe(1);

    const tierBranchIdx = canUpdateUserAuthBody.indexOf('canAdminOrLegacyBackfillUser(');
    const validProfileIdx = canUpdateUserAuthBody.indexOf('isValidUserProfile(');
    expect(tierBranchIdx).toBeGreaterThan(-1);
    expect(validProfileIdx).toBeGreaterThan(tierBranchIdx);
  });

  it('25. Resolves cross-device Hero Banner & Calendar Planner snapshots with LWW and waits for server sync confirmation', () => {
    setupMockBrowserEnv();
    expect(createInitialSyncStatus(null).status).toBe('idle');
    expect(createInitialSyncStatus('uid_fresh').status).toBe('syncing');

    // Older incoming timestamp must NOT clobber newer local change
    expect(
      resolveCloudAppStateSnapshot({
        exists: true,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
        incomingClientUpdatedAt: 1000,
        localUpdatedAt: 2000,
      })
    ).toBe('ignore');

    // Newer server timestamp applies cleanly across devices
    expect(
      resolveCloudAppStateSnapshot({
        exists: true,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
        incomingClientUpdatedAt: 3000,
        localUpdatedAt: 2000,
      })
    ).toBe('apply');

    // Clean mount (no pending local mutation => localUpdatedAt = 0) MUST accept server update even with clock skew
    expect(
      resolveCloudAppStateSnapshot({
        exists: true,
        fromCache: false,
        hasPendingWrites: false,
        hasPendingMutation: false,
        inFlightSaveCount: 0,
        incomingClientUpdatedAt: 1500,
        localUpdatedAt: 0,
      })
    ).toBe('apply');

    // removeMutation(uid, id, expectedClientUpdatedAt) preserves newer local edit queued during an earlier write
    const uidSync = 'u_sync_race';
    enqueueMutation(uidSync, {
      id: 'appState:heroBanner',
      kind: 'hero_banner_set',
      payload: { mode: 'custom', dataUrl: 'data:image/jpeg;base64,NEWER' },
      clientUpdatedAt: 5000,
    });
    const afterOlderAck = removeMutation(uidSync, 'appState:heroBanner', 4000);
    expect(afterOlderAck).toHaveLength(1);
    expect(afterOlderAck[0]?.clientUpdatedAt).toBe(5000);
    const afterMatchingAck = removeMutation(uidSync, 'appState:heroBanner', 5000);
    expect(afterMatchingAck).toHaveLength(0);
  });

  it('26. Maps permission errors cleanly without obsolete Cloud Functions wording', () => {
    const err = new AccountDeletionStageError(
      'permissionCheck',
      'permission-denied',
      'Missing or insufficient permissions'
    );
    const formatted = toArabicErrorMessage(err);
    expect(formatted).toContain('تفعيل قفل الحذف والتحقق من الملكية');
    expect(formatted).not.toContain('Cloud Functions');
  });

  it('27. Scans all user subcollections recursively for legacy Firebase Storage URLs and prevents stale local overwrites', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { findLegacyStorageReferencesInValue } = await import('../firebase');

    const root = process.cwd();
    const appStateSrc = fs.readFileSync(path.join(root, 'src/services/appStateService.ts'), 'utf8');
    const authSvcSrc = fs.readFileSync(path.join(root, 'src/services/authService.ts'), 'utf8');

    // Guard against TS 5 strict DocumentSnapshot.exists() -> never narrowing bug
    expect(appStateSrc).not.toMatch(/if\s*\(!snap\.exists\(\)\)[\s\S]{0,160}snap\.metadata/);
    expect(authSvcSrc).not.toMatch(/if\s*\(!snap\.exists\(\)\)[\s\S]{0,160}snap\.metadata/);

    // Server-side/transactional LWW protection on heroBanner & calendarPlanner
    expect(appStateSrc).toContain('runTransaction(');
    expect(appStateSrc).toContain('newerCloudBanner');
    expect(appStateSrc).toContain('newerCloudStore');

    // Unfiltered subcollection drain (no where('userId', '==', uid) dependency for legacy docs)
    expect(authSvcSrc).not.toContain("where('userId'");

    // Recursive subcollection scanner catches nested/embedded Firebase Storage URLs in notes, calendarPlanner, habits, etc.
    const nestedMatches = findLegacyStorageReferencesInValue('users/u1/notes/n1', {
      title: 'ملاحظة قديمة',
      content: 'شاهد https://firebasestorage.googleapis.com/v0/b/mindra-490a6/o/users%2Fu1%2Fclip.png?alt=media',
      attachments: ['data:image/png;base64,AAA'],
    });
    expect(nestedMatches).toHaveLength(1);
    expect(nestedMatches[0].field).toBe('users/u1/notes/n1.content');

    const subcollectionMatches = inspectAccountLegacyStorageReferences({
      authPhotoUrl: 'https://lh3.googleusercontent.com/a/avatar=s96-c',
      userDocData: { photoURL: '' },
      bannerDocData: { mode: 'custom', dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' },
      calendarDocData: {
        mode: 'both',
        payloadJson: JSON.stringify({
          days: {
            '2026-12-10': {
              stickerUrl: 'gs://mindra-490a6.firebasestorage.app/users/u1/sticker.png',
            },
          },
        }),
      },
      subcollectionDocs: [
        {
          path: 'users/u1/habits/h1',
          data: { title: 'عادة', legacyCover: 'https://mindra-490a6.firebasestorage.app/v0/b/mindra-490a6/o/old.webp' },
        },
      ],
    });
    expect(subcollectionMatches.length).toBeGreaterThanOrEqual(2);
    expect(() => assertNoLegacyStorageReferences(subcollectionMatches, 'storage')).toThrowError(
      AccountDeletionStageError
    );
  });
});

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
  readAccountDeletionState,
  toAccountDeletionStateFromServer,
  writeAccountDeletionState,
} from '../accountDeletionState';
import {
  MINDRA_FIRESTORE_DATABASE_ID,
  MINDRA_PROJECT_ID,
  classifyFirestoreProbeError,
  deleteUserStorageWithOps,
  isStorageNotFoundError,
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
  mapDocToUserProfile,
  recoverInterruptedAccountDeletionWithDeps,
  retryPendingLocalCleanup,
  signUpWithEmail,
  verifyAuthAccountDuringRecoveryWithDeps,
} from '../../services/authService';
import {
  getAccountDeletionServerClient,
  setAccountDeletionServerClientForTests,
  type AccountDeletionServerClient,
} from '../../services/accountDeletionServerService';
import {
  createServerDeletionService,
  type AccountDeletionLockDoc,
  type ServerAccountDeletionRecord,
  type ServerUserDocSummary,
} from '../../../functions/src/accountDeletionLogic';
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
    // Range 2026-11-28..2026-12-05 with today=2026-12-01: only Mon 11-30 was scheduled!
    const res = calculateHabitAdherence(habit, entries, '2026-11-28', '2026-12-05', '2026-12-01');
    expect(res.dueDays).toBe(1);
    expect(res.completedDays).toBe(1);
    expect(res.missedDays).toBe(0);
    expect(res.adherenceRate).toBe(100);
  });

  it('deduplicates entries for the same habit and day and ignores unlogged days', () => {
    const habit = makeHabit({ createdAtKey: '2026-11-28' });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
      { id: 'h1_2026-11-29', userId: 'u1', habitId: 'h1', dateKey: '2026-11-29', status: 'done' },
    ];
    const map = buildEntryMap(entries);
    expect(map.size).toBe(1);

    // 2026-11-28 and 2026-11-30 have no logged entry so only 2026-11-29 is counted
    const res = calculateHabitAdherence(habit, entries, '2026-11-28', '2026-11-30', '2026-11-30');
    expect(res.dueDays).toBe(1);
    expect(res.completedDays).toBe(1);
    expect(res.adherenceRate).toBe(100);

    // Completely unlogged range yields null adherenceRate instead of 0%
    const emptyRes = calculateHabitAdherence(habit, [], '2026-11-28', '2026-11-30', '2026-11-30');
    expect(emptyRes.dueDays).toBe(0);
    expect(emptyRes.adherenceRate).toBeNull();

    // Explicit missed entry IS counted in dueDays and lowers adherence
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
    expect(withMissed.dueDays).toBe(2);
    expect(withMissed.completedDays).toBe(1);
    expect(withMissed.missedDays).toBe(1);
    expect(withMissed.adherenceRate).toBe(50);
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

  it('counts entries logged on Day 2, Day 3, etc. ahead of todayKey in adherence, streak, and stats without penalizing unlogged future days', async () => {
    const { computeStatsReport } = await import('../../services/statsService');
    const habit = makeHabit({ createdAtKey: '2026-12-01' });
    const entries: HabitEntry[] = [
      { id: 'h1_2026-12-01', userId: 'u1', habitId: 'h1', dateKey: '2026-12-01', status: 'done' },
      { id: 'h1_2026-12-02', userId: 'u1', habitId: 'h1', dateKey: '2026-12-02', status: 'done' },
      { id: 'h1_2026-12-03', userId: 'u1', habitId: 'h1', dateKey: '2026-12-03', status: 'done' },
    ];

    const adherence = calculateHabitAdherence(habit, entries, '2026-12-01', '2026-12-31', '2026-12-01');
    expect(adherence.dueDays).toBe(3);
    expect(adherence.completedDays).toBe(3);
    expect(adherence.adherenceRate).toBe(100);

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
    expect(report.overallAdherence).toBe(100);
    expect(report.habitBreakdown[0].completedDays).toBe(3);
    expect(report.habitBreakdown[0].currentStreak).toBe(3);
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
    expect(report.moodCount).toBe(2);
    expect(report.energyCount).toBe(2);
    expect(report.stressCount).toBe(2);
    expect(report.moodAverageRate).toBe(88);
    expect(report.energyAverageRate).toBe(65);
    expect(report.stressAverageRate).toBe(55);
    // Only the 2 logged days (Nov 29 done=100%, Nov 30 half=50%) count -> 75% avg, not diluted by ~300 unlogged days
    expect(report.totalDue).toBe(2);
    expect(report.positiveLoggedDays).toBe(2);
    expect(report.negativeLoggedDays).toBe(0);
    expect(report.overallAdherence).toBe(75);
    expect(report.positiveAdherence).toBe(75);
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

describe('Account deletion hardening: Storage, IndexedDB, Resume, Isolation, and Rejected Accounts', () => {

  it('3 & 8. Fails Storage cleanup on storage/unauthorized, storage/unauthenticated, and bucket-not-found without treating them as missing; only object-not-found is safe', async () => {
    expect(isStorageNotFoundError({ code: 'storage/object-not-found' })).toBe(true);
    expect(isStorageNotFoundError({ code: 'storage/unauthorized' })).toBe(false);
    expect(isStorageNotFoundError({ code: 'storage/unauthenticated' })).toBe(false);
    expect(isStorageNotFoundError({ code: 'storage/bucket-not-found' })).toBe(false);

    // unauthorized during listAll MUST fail and halt deletion
    await expect(
      deleteUserStorageWithOps('u_perm', null, {
        createRef: (p) => p,
        listAll: async () => {
          const err = new Error('User is not authorized') as Error & { code: string };
          err.code = 'storage/unauthorized';
          throw err;
        },
        deleteObject: async () => {},
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'storage',
      code: 'storage/unauthorized',
    });

    // unauthenticated during deleteObject MUST fail and halt deletion
    await expect(
      deleteUserStorageWithOps('u_unauth', null, {
        createRef: (p) => p,
        listAll: async () => ({ items: ['users/u_unauth/header.jpg'], prefixes: [] }),
        deleteObject: async () => {
          const err = new Error('User is not authenticated') as Error & { code: string };
          err.code = 'storage/unauthenticated';
          throw err;
        },
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'storage',
      code: 'storage/unauthenticated',
    });

    // object-not-found means file is genuinely absent
    const missingRes = await deleteUserStorageWithOps('u_empty', null, {
      createRef: (p) => p,
      listAll: async () => {
        const err = new Error('Not found') as Error & { code: string };
        err.code = 'storage/object-not-found';
        throw err;
      },
      deleteObject: async () => {},
    });
    expect(missingRes.deletedCount).toBe(0);
  });

  it('7. Cross-account Storage protection: never deletes another user photoURL or prefix outside users/{uid}', async () => {
    const deletedTargets: string[] = [];
    const res = await deleteUserStorageWithOps(
      'uid_owner',
      'https://firebasestorage.googleapis.com/v0/b/bucket/o/users%2Fuid_other%2Favatar.jpg',
      {
        createRef: (p) => p,
        listAll: async (folder) => {
          expect(folder).toBe('users/uid_owner');
          return { items: ['users/uid_owner/banner.jpg'], prefixes: [] };
        },
        deleteObject: async (item) => {
          deletedTargets.push(item);
        },
      }
    );

    expect(res.deletedCount).toBe(1);
    expect(deletedTargets).toEqual(['users/uid_owner/banner.jpg']);
    expect(deletedTargets.some((t) => t.includes('uid_other'))).toBe(false);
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

    // Client-only auth/user-not-found WITHOUT server Admin SDK confirmation MUST stay unverified
    const clientOnlyProbe = await verifyAuthAccountDuringRecoveryWithDeps({
      targetUid: uid,
      currentUser: { uid } as unknown as User,
      reloadUser: async () => {
        const err = new Error('user not found') as Error & { code: string };
        err.code = 'auth/user-not-found';
        throw err;
      },
    });
    expect(clientOnlyProbe.outcome).toBe('unknown_unauthenticated');
    expect(clientOnlyProbe.requiresAdminSdkForAuthoritativeCheck).toBe(true);

    // Authoritative server Admin SDK check confirms deletion -> skips reauth & runs localCleanup only
    failAuthSucceededPersist = false;
    const mockUser = { uid } as unknown as User;
    const actions: string[] = [];

    const finished = await recoverInterruptedAccountDeletionWithDeps({
      pendingState: recoverable!,
      probeAuthAccount: () =>
        verifyAuthAccountDuringRecoveryWithDeps({
          targetUid: uid,
          currentUser: mockUser,
          reloadUser: async () => mockUser,
          verifyWithServer: async () => ({
            verifiedDeleted: true,
            authStillExists: false,
            authVerificationSource: 'admin_sdk',
          }),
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

    expect(actions).toEqual(['localCleanup:succeeded:admin_sdk']);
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
    expect(probe.requiresAdminSdkForAuthoritativeCheck).toBe(true);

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

    // Put cache back, then invoke completeLocalCleanupAfterConfirmedSignedOutAuth
    env.localMap.set(cacheKey, '[{"id":"h2"}]');
    const observed: Array<{ auth: string; status: string; localCleanup: string }> = [];

    await expect(
      completeLocalCleanupAfterConfirmedSignedOutAuth(interrupted, (nextState) => {
        observed.push({
          auth: nextState.stages.auth,
          status: nextState.status,
          localCleanup: nextState.stages.localCleanup,
        });
      })
    ).rejects.toMatchObject({
      name: 'AccountDeletionStageError',
      stage: 'auth',
      code: 'auth/verification-required-signed-out',
    });

    // App caches/DBs are cleared, but deletion state checkpoint stays preserved with auth still 'running' (NOT succeeded/completed)
    expect(env.localMap.has(cacheKey)).toBe(false);
    expect(env.localMap.has(stateKey)).toBe(true);
    const persisted = readAccountDeletionState(uid);
    expect(persisted?.stages.auth).toBe('running');
    expect(persisted?.stages.localCleanup).toBe('pending');
    expect(persisted?.status).toBe('failed');
    expect(persisted?.lastErrorCode).toBe('auth/verification-required-signed-out');
    expect(observed.at(-1)).toEqual({
      auth: 'running',
      status: 'failed',
      localCleanup: 'pending',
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
    const storageRulesTestSrc = fs.readFileSync(
      path.join(root, 'tests/storage.rules.test.ts'),
      'utf8'
    );
    expect(firestoreRulesTestSrc).toContain('createNamedEmulatorHarness');
    expect(storageRulesTestSrc).toContain('createNamedEmulatorHarness');
    expect(firestoreRulesTestSrc).not.toContain('testEnv.authenticatedContext(');
  });
});

function createInMemoryServerHarness() {
  const records = new Map<string, ServerAccountDeletionRecord>();
  const locks = new Map<string, AccountDeletionLockDoc>();
  const profiles = new Map<string, ServerUserDocSummary>();
  const authUsers = new Map<string, { uid: string; email: string; emailVerified: boolean }>();
  const storageFiles = new Map<string, string[]>();
  const cloudDeletedUids: string[] = [];
  const storageDeletedUids: string[] = [];

  const service = createServerDeletionService({
    store: {
      async getUserProfile(uid) {
        return profiles.get(uid) ?? null;
      },
      async deleteAllUserCloudData(uid) {
        cloudDeletedUids.push(uid);
        profiles.delete(uid);
      },
      async getLock(lockKey) {
        const l = locks.get(lockKey);
        return l ? { ...l } : null;
      },
      async getRecord(operationId) {
        const r = records.get(operationId);
        return r ? structuredClone(r) : null;
      },
      async runTransaction(fn) {
        const txRecords = new Map(records);
        const txLocks = new Map(locks);
        let hasWritten = false;
        const assertCanRead = () => {
          if (hasWritten) {
            throw new Error(
              'Firestore transactions require all reads to be executed before all writes.'
            );
          }
        };
        const result = await fn({
          async getRecord(operationId) {
            assertCanRead();
            const r = txRecords.get(operationId);
            return r ? structuredClone(r) : null;
          },
          async setRecord(record) {
            hasWritten = true;
            txRecords.set(record.operationId, structuredClone(record));
          },
          async getLock(lockKey) {
            assertCanRead();
            const l = txLocks.get(lockKey);
            return l ? { ...l } : null;
          },
          async setLock(lockKey, lock) {
            hasWritten = true;
            txLocks.set(lockKey, { ...lock });
          },
          async deleteLock(lockKey) {
            hasWritten = true;
            txLocks.delete(lockKey);
          },
        });
        records.clear();
        for (const [k, v] of txRecords) records.set(k, v);
        locks.clear();
        for (const [k, v] of txLocks) locks.set(k, v);
        return result;
      },
    },
    authAdmin: {
      async getUser(uid) {
        const u = authUsers.get(uid);
        return u ? { ...u } : null;
      },
      async getUserByEmail(email) {
        const norm = email.trim().toLowerCase();
        for (const u of authUsers.values()) {
          if (u.email.toLowerCase() === norm) {
            return { uid: u.uid, email: u.email };
          }
        }
        return null;
      },
      async deleteUser(uid) {
        authUsers.delete(uid);
      },
    },
    storageAdmin: {
      async deleteAllUserFiles(uid) {
        storageDeletedUids.push(uid);
        storageFiles.delete(uid);
      },
    },
  });

  const makeClientForCaller = (
    getCaller: () => { uid: string; email: string; emailVerified: boolean; authTimeSec?: number } | null
  ): AccountDeletionServerClient => ({
    isAvailable: () => true,
    startAccountDeletion: () => service.startAccountDeletion(getCaller()),
    executeServerCloudDataDeletion: (params) =>
      service.executeServerCloudDataDeletion(getCaller(), params),
    verifyAccountDeletionAuthStatus: (params) =>
      service.verifyAccountDeletionAuthStatus(getCaller(), params),
    finalizeAndCloseAccountDeletion: (params) =>
      service.finalizeAndCloseAccountDeletion(getCaller(), params),
    checkPreAuthDeletionLock: (params) => service.checkPreAuthDeletionLock(params),
    inspectAuthenticatedAccountDeletionStatus: () =>
      service.inspectAuthenticatedAccountDeletionStatus(getCaller()),
  });

  return {
    records,
    locks,
    profiles,
    authUsers,
    storageFiles,
    cloudDeletedUids,
    storageDeletedUids,
    service,
    makeClientForCaller,
  };
}

describe('Central server deletion records, cross-device locks & Admin SDK verification', () => {
  afterEach(() => {
    setAccountDeletionServerClientForTests(null);
  });

  it('19. Creates central server record & locks BEFORE deleting any data, and rejects unauthorized/rejected users upfront', async () => {
    const h = createInMemoryServerHarness();
    h.authUsers.set('u_rej', { uid: 'u_rej', email: 'rej@example.com', emailVerified: true });
    h.profiles.set('u_rej', {
      accountStatus: 'rejected',
      licenseType: 'none',
      licenseStatus: 'inactive',
    });

    await expect(
      h.service.startAccountDeletion({
        uid: 'u_rej',
        email: 'rej@example.com',
        emailVerified: true,
        authTimeSec: Math.floor(Date.now() / 1000),
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });

    expect(h.records.size).toBe(0);
    expect(h.locks.size).toBe(0);
    expect(h.profiles.has('u_rej')).toBe(true);

    // Approved user creates record + uid lock + email lock before touching cloud data
    h.authUsers.set('u_ok', { uid: 'u_ok', email: 'ok@example.com', emailVerified: true });
    h.profiles.set('u_ok', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });

    const started = await h.service.startAccountDeletion({
      uid: 'u_ok',
      email: 'ok@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    expect(started.record.operationId).toContain('del_u_ok_');
    expect(started.record.uid).toBe('u_ok');
    expect(started.record.status).toBe('in_progress');
    expect(started.record.stages.firestore).toBe('pending');
    expect(started.record.updatedAt).toBeTruthy();
    expect(h.locks.size).toBe(2);
    expect(h.cloudDeletedUids).toEqual([]);
    expect(h.profiles.has('u_ok')).toBe(true);
  });

  it('20. Cross-device re-registration lock blocks Email signup AND Google new-UID creation even with empty localStorage', async () => {
    const h = createInMemoryServerHarness();
    // Device A left an unresolved deletion operation on server (e.g. localStorage was wiped or Device B is a new browser)
    h.authUsers.set('u_orig', { uid: 'u_orig', email: 'owner@example.com', emailVerified: true });
    h.profiles.set('u_orig', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });

    const started = await h.service.startAccountDeletion({
      uid: 'u_orig',
      email: 'owner@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await h.service.executeServerCloudDataDeletion(
      { uid: 'u_orig', email: 'owner@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    // Simulate Auth deletion completed on Device A, but Device A crashed before closing server record!
    h.authUsers.delete('u_orig');

    // Switch to Device B (completely empty localStorage!)
    setupMockBrowserEnv();

    // Case A: Email signup on Device B is blocked via server checkPreAuthDeletionLock BEFORE auth user creation
    const client = h.makeClientForCaller(() => null);
    setAccountDeletionServerClientForTests(client);
    const lockRes = await getAccountDeletionServerClient().checkPreAuthDeletionLock({
      email: '  OWNER@example.com ',
    });
    expect(lockRes.blocked).toBe(true);
    expect(lockRes.message).toBeTruthy();
    expect('stages' in lockRes).toBe(false);
    expect('status' in lockRes).toBe(false);
    expect('updatedAt' in lockRes).toBe(false);

    // Note: even if signUpWithEmail receives empty localStorage, it queries checkPreAuthDeletionLock before createUser
    await expect(
      signUpWithEmail('OWNER@example.com', 'Password123!', 'Device B')
    ).rejects.toMatchObject({
      code: 'auth/unresolved-deletion-state',
    });

    // Case B: Google Sign-In on Device B auto-created a brand new Firebase Auth UID for the same email
    h.authUsers.set('u_google_device_b', {
      uid: 'u_google_device_b',
      email: 'owner@example.com',
      emailVerified: true,
    });
    const inspectRes = await h.service.inspectAuthenticatedAccountDeletionStatus({
      uid: 'u_google_device_b',
      email: 'owner@example.com',
      emailVerified: true,
    });

    expect(inspectRes.hasUnresolvedDeletion).toBe(true);
    expect(inspectRes.action).toBe('blocked_duplicate_account');
    expect(inspectRes.duplicateAuthDeleted).toBe(true);
    // Duplicate Google Auth account on Device B was immediately deleted on the server!
    expect(h.authUsers.has('u_google_device_b')).toBe(false);
    // Because original UID was already deleted (verified by Admin SDK), owner receives recoveryToken to close cleanly
    expect(inspectRes.record?.status).toBe('auth_verified_deleted');
    expect(inspectRes.record?.authVerificationSource).toBe('admin_sdk');
    expect(inspectRes.recoveryToken).toBeTruthy();

    // Syncing mirror and running retryPendingLocalCleanup finalizes & closes server record + deletes locks
    const mirror = toAccountDeletionStateFromServer(inspectRes.record!, inspectRes.recoveryToken);
    writeAccountDeletionState(mirror);
    const closed = await retryPendingLocalCleanup(mirror);
    expect(closed.status).toBe('completed');
    expect(closed.serverStatus).toBe('closed');
    expect(h.locks.size).toBe(0);
    expect(h.records.get(started.record.operationId)?.status).toBe('closed');
    expect(h.records.get(started.record.operationId)?.challengeTokenHash).toBe('');
  });

  it('21. Auth stage NEVER turns succeeded without Admin SDK verification, and closed records cannot be reopened or replayed', async () => {
    const h = createInMemoryServerHarness();
    h.authUsers.set('u_sec', { uid: 'u_sec', email: 'sec@example.com', emailVerified: true });
    h.profiles.set('u_sec', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });
    setupMockBrowserEnv();

    const started = await h.service.startAccountDeletion({
      uid: 'u_sec',
      email: 'sec@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await h.service.executeServerCloudDataDeletion(
      { uid: 'u_sec', email: 'sec@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );

    // Client attempting to promote auth:succeeded via outcome helper WITHOUT admin_sdk source is rejected
    const localMirror = toAccountDeletionStateFromServer(
      started.record,
      started.recoveryToken
    );
    const forgedPromo = applyVerifiedAuthRecoveryOutcome(localMirror, 'deleted');
    expect(forgedPromo.stages.auth).not.toBe('succeeded');
    expect(forgedPromo.lastErrorCode).toBe('auth/server-verification-required');

    // Trying to verify while Auth account STILL EXISTS marks auth failed on server & refuses closure
    const checkWhileExists = await h.service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(checkWhileExists.verifiedDeleted).toBe(false);
    expect(checkWhileExists.authStillExists).toBe(true);
    expect(checkWhileExists.record.stages.auth).toBe('failed');

    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });

    // Unrelated user or forged recovery token rejected
    await expect(
      h.service.verifyAccountDeletionAuthStatus(
        { uid: 'u_attacker', email: 'attacker@example.com', emailVerified: true },
        { operationId: started.record.operationId, recoveryToken: 'wrong-token' }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });

    // Now Auth is genuinely deleted on server -> Admin SDK verification promotes auth:succeeded & allows closure
    h.authUsers.delete('u_sec');
    const verifiedRes = await h.service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(verifiedRes.verifiedDeleted).toBe(true);
    expect(verifiedRes.record.stages.auth).toBe('succeeded');
    expect(verifiedRes.record.authVerificationSource).toBe('admin_sdk');

    const closedRes = await h.service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(closedRes.closed).toBe(true);
    expect(closedRes.record.status).toBe('closed');
    expect(closedRes.record.closureNonce).toBeTruthy();

    // Anti-replay / anti-reuse: cannot close again, verify again, or re-run cloud deletion on closed record!
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-record/already-closed' });

    await expect(
      h.service.verifyAccountDeletionAuthStatus(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-record/already-closed' });

    await expect(
      h.service.executeServerCloudDataDeletion(
        { uid: 'u_sec', email: 'sec@example.com', emailVerified: true },
        { operationId: started.record.operationId }
      )
    ).rejects.toMatchObject({ reason: 'deletion-record/already-closed' });

    // Lock is cleanly released now
    const lockAfterClose = await h.service.checkPreAuthDeletionLock({ email: 'sec@example.com' });
    expect(lockAfterClose.blocked).toBe(false);
  });

  it('22. Security audit: zero firebase-admin imports or Admin credentials in client src/ code', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const srcRoot = path.join(process.cwd(), 'src');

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

    const clientFiles = walk(srcRoot);
    expect(clientFiles.length).toBeGreaterThan(10);
    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('firebase-admin');
      expect(content).not.toContain('private_key');
    }
  });

  it('23. Blocks rejected, suspended, and pending profiles even when emailVerified is false, while preserving direct access for verified primary owner', async () => {
    const h = createInMemoryServerHarness();

    for (const [uid, status] of [
      ['u_unver_rej', 'rejected'],
      ['u_unver_sus', 'suspended'],
      ['u_unver_pen', 'pending'],
    ] as const) {
      const email = `${uid}@example.com`;
      h.authUsers.set(uid, { uid, email, emailVerified: false });
      h.profiles.set(uid, {
        accountStatus: status,
        licenseType: 'none',
        licenseStatus: 'inactive',
      });

      await expect(
        h.service.startAccountDeletion({
          uid,
          email,
          emailVerified: false,
          authTimeSec: Math.floor(Date.now() / 1000),
        })
      ).rejects.toMatchObject({ code: 'permission-denied' });
      expect(h.records.size).toBe(0);
      expect(h.locks.size).toBe(0);
      expect(h.profiles.has(uid)).toBe(true);
    }

    // Verified primary owner enters/deletes without prior approval
    h.authUsers.set('u_owner_primary', {
      uid: 'u_owner_primary',
      email: 'afnanva59@gmail.com',
      emailVerified: true,
    });
    h.profiles.set('u_owner_primary', {
      accountStatus: 'pending',
      licenseType: 'none',
      licenseStatus: 'inactive',
    });
    const startedOwner = await h.service.startAccountDeletion({
      uid: 'u_owner_primary',
      email: 'afnanva59@gmail.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    expect(startedOwner.record.uid).toBe('u_owner_primary');
  });

  it('24. checkPreAuthDeletionLock discloses minimal response only and rate-limits repeated email enumeration queries', async () => {
    const h = createInMemoryServerHarness();
    h.authUsers.set('u_enum', { uid: 'u_enum', email: 'victim@example.com', emailVerified: true });
    h.profiles.set('u_enum', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });
    await h.service.startAccountDeletion({
      uid: 'u_enum',
      email: 'victim@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    const first = await h.service.checkPreAuthDeletionLock({
      email: 'victim@example.com',
      callerRateLimitKey: 'caller_1',
    });
    expect(first.blocked).toBe(true);
    expect(Object.keys(first).sort()).toEqual(['blocked', 'message']);

    // Default caller limit is 10 per 5 min window; requests 2..10 pass, 11th triggers resource-exhausted
    for (let i = 1; i < 10; i += 1) {
      await h.service.checkPreAuthDeletionLock({
        email: `guess_${i}@example.com`,
        callerRateLimitKey: 'caller_1',
      });
    }
    await expect(
      h.service.checkPreAuthDeletionLock({
        email: 'guess_10@example.com',
        callerRateLimitKey: 'caller_1',
      })
    ).rejects.toMatchObject({
      code: 'resource-exhausted',
      reason: 'rate-limit/too-many-requests',
    });
  });

  it('25. Incomplete Firestore cleanup marks stages.firestore failed and blocks record closure while data remains', async () => {
    const { ServerDeletionError } = await import('../../../functions/src/accountDeletionLogic');
    const records = new Map<string, ServerAccountDeletionRecord>();
    const locks = new Map<string, AccountDeletionLockDoc>();
    let allowCleanup = false;
    let remainingData = true;

    const service = createServerDeletionService({
      store: {
        async getUserProfile() {
          return {
            accountStatus: 'approved',
            licenseType: 'lifetime',
            licenseStatus: 'active',
          };
        },
        async deleteAllUserCloudData() {
          if (!allowCleanup) {
            throw new ServerDeletionError(
              'internal',
              'firestore/delete-incomplete',
              'Remaining docs exceed pass budget'
            );
          }
          remainingData = false;
        },
        async hasRemainingUserCloudData() {
          return remainingData;
        },
        async getLock(k) {
          return locks.get(k) ?? null;
        },
        async getRecord(id) {
          return records.get(id) ?? null;
        },
        async runTransaction(fn) {
          return fn({
            async getRecord(id) {
              return records.get(id) ?? null;
            },
            async setRecord(r) {
              records.set(r.operationId, structuredClone(r));
            },
            async getLock(k) {
              return locks.get(k) ?? null;
            },
            async setLock(k, l) {
              locks.set(k, { ...l });
            },
            async deleteLock(k) {
              locks.delete(k);
            },
          });
        },
      },
      authAdmin: {
        async getUser(uid) {
          return allowCleanup ? null : { uid, email: 'rem@example.com', emailVerified: true };
        },
        async getUserByEmail() {
          return null;
        },
        async deleteUser() {},
      },
      storageAdmin: {
        async deleteAllUserFiles() {},
      },
    });

    const started = await service.startAccountDeletion({
      uid: 'u_rem',
      email: 'rem@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });

    await expect(
      service.executeServerCloudDataDeletion(
        { uid: 'u_rem', email: 'rem@example.com', emailVerified: true },
        { operationId: started.record.operationId }
      )
    ).rejects.toMatchObject({ reason: 'firestore/delete-incomplete' });

    const rec = records.get(started.record.operationId)!;
    expect(rec.status).toBe('failed');
    expect(rec.stages.firestore).toBe('failed');
    expect(locks.size).toBe(2);

    // Now even if cleanup succeeded previously, if hasRemainingUserCloudData() returns true during closure, refuse closure!
    allowCleanup = true;
    await service.executeServerCloudDataDeletion(
      { uid: 'u_rem', email: 'rem@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    await service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    remainingData = true;
    await expect(
      service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'firestore/delete-incomplete' });
    expect(locks.size).toBe(2);
  });

  it('26. Closure transaction executes all reads before writes and preserves locks unless every condition succeeds', async () => {
    const h = createInMemoryServerHarness();
    h.authUsers.set('u_tx_order', {
      uid: 'u_tx_order',
      email: 'txorder@example.com',
      emailVerified: true,
    });
    h.profiles.set('u_tx_order', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });

    const started = await h.service.startAccountDeletion({
      uid: 'u_tx_order',
      email: 'txorder@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await h.service.executeServerCloudDataDeletion(
      { uid: 'u_tx_order', email: 'txorder@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    h.authUsers.delete('u_tx_order');
    await h.service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });

    // Tamper stored record transiently so storage !== 'succeeded' -> closure must refuse and keep locks
    const stored = h.records.get(started.record.operationId)!;
    h.records.set(started.record.operationId, {
      ...stored,
      stages: { ...stored.stages, storage: 'failed' },
    });
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(h.locks.size).toBe(2);

    // Restore valid verified state -> strict read-before-write transaction commits & removes both locks
    h.records.set(started.record.operationId, stored);
    const closed = await h.service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(closed.closed).toBe(true);
    expect(closed.record.status).toBe('closed');
    expect(h.locks.size).toBe(0);
  });

  it('27. extractCallerRateLimitKey ignores spoofed x-forwarded-for headers and safely handles missing IP', async () => {
    const { extractCallerRateLimitKey, sha256Hex } = await import(
      '../../../functions/src/accountDeletionLogic'
    );

    const k1 = extractCallerRateLimitKey({
      rawRequest: {
        ip: '203.0.113.5',
        headers: { 'x-forwarded-for': '198.51.100.1, 10.0.0.1' },
      },
    });
    const k2 = extractCallerRateLimitKey({
      rawRequest: {
        ip: '203.0.113.5',
        headers: { 'x-forwarded-for': '192.0.2.88' },
      },
    });
    expect(k1).toBe(sha256Hex('ip:203.0.113.5'));
    expect(k2).toBe(k1);

    // Missing ip uses socket.remoteAddress if available, otherwise deterministic missing-ip bucket (still ignores x-forwarded-for)
    const sockKey = extractCallerRateLimitKey({
      rawRequest: {
        socket: { remoteAddress: '198.51.100.44' },
        headers: { 'x-forwarded-for': '8.8.8.8' },
      },
    });
    expect(sockKey).toBe(sha256Hex('ip:198.51.100.44'));

    const missingA = extractCallerRateLimitKey({
      rawRequest: { headers: { 'x-forwarded-for': '1.1.1.1' } },
    });
    const missingB = extractCallerRateLimitKey({
      rawRequest: { headers: { 'x-forwarded-for': '9.9.9.9' } },
    });
    expect(missingA).toBe(sha256Hex('ip:missing-ip'));
    expect(missingB).toBe(missingA);

    // Authenticated caller still keys on uid
    const uidKey = extractCallerRateLimitKey({
      auth: { uid: 'u_auth_rate' },
      rawRequest: { ip: '203.0.113.5' },
    });
    expect(uidKey).toBe(sha256Hex('uid:u_auth_rate'));
  });

  it('28. storageAdmin verifies actual deletion via getFiles, fails stages.storage on residual files, and blocks closure while retaining locks', async () => {
    const { createAdminDeletionResources } = await import(
      '../../../functions/src/adminResources'
    );
    const bucketObjects = new Set<string>([
      'users/u_st/banner.png',
      'users/u_st/nested/pic.jpg',
      'users/u_st_2/keep.png',
      'shared/notice.txt',
    ]);
    let stickyFile: string | null = 'users/u_st/nested/pic.jpg';

    const fakeBucket = {
      async deleteFiles({ prefix }: { prefix: string; force?: boolean }) {
        for (const obj of Array.from(bucketObjects)) {
          if (obj.startsWith(prefix) && obj !== stickyFile) {
            bucketObjects.delete(obj);
          }
        }
      },
      async getFiles({ prefix, maxResults }: { prefix: string; maxResults?: number }) {
        const matched = Array.from(bucketObjects)
          .filter((name) => name.startsWith(prefix))
          .slice(0, maxResults ?? 100)
          .map((name) => ({ name }));
        return [matched];
      },
    };

    const { storageAdmin } = createAdminDeletionResources({
      adminDb: {} as never,
      adminAuth: {} as never,
      adminStorage: {
        bucket: () => fakeBucket,
      } as never,
    });

    // Even when deleteFiles resolves with force:true, post-delete getFiles catches sticky remaining file!
    await expect(storageAdmin.deleteAllUserFiles('u_st')).rejects.toMatchObject({
      code: 'internal',
      reason: 'storage/delete-incomplete',
    });
    expect(await storageAdmin.hasRemainingUserFiles?.('u_st')).toBe(true);

    // Verify full service marks stages.storage = 'failed' and retains locks while file remains
    const records = new Map<string, ServerAccountDeletionRecord>();
    const locks = new Map<string, AccountDeletionLockDoc>();
    let authExists = true;
    const svc = createServerDeletionService({
      store: {
        async getUserProfile() {
          return {
            accountStatus: 'approved',
            licenseType: 'lifetime',
            licenseStatus: 'active',
          };
        },
        async deleteAllUserCloudData() {},
        async getLock(k) {
          return locks.get(k) ?? null;
        },
        async getRecord(id) {
          return records.get(id) ?? null;
        },
        async runTransaction(fn) {
          return fn({
            async getRecord(id) {
              return records.get(id) ?? null;
            },
            async setRecord(r) {
              records.set(r.operationId, structuredClone(r));
            },
            async getLock(k) {
              return locks.get(k) ?? null;
            },
            async setLock(k, l) {
              locks.set(k, { ...l });
            },
            async deleteLock(k) {
              locks.delete(k);
            },
          });
        },
      },
      authAdmin: {
        async getUser(uid) {
          return authExists ? { uid, email: 'st@example.com', emailVerified: true } : null;
        },
        async getUserByEmail() {
          return null;
        },
        async deleteUser() {
          authExists = false;
        },
      },
      storageAdmin,
    });

    const started = await svc.startAccountDeletion({
      uid: 'u_st',
      email: 'st@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await expect(
      svc.executeServerCloudDataDeletion(
        { uid: 'u_st', email: 'st@example.com', emailVerified: true },
        { operationId: started.record.operationId }
      )
    ).rejects.toMatchObject({ reason: 'storage/delete-incomplete' });

    const failedRec = records.get(started.record.operationId)!;
    expect(failedRec.status).toBe('failed');
    expect(failedRec.stages.storage).toBe('failed');
    expect(locks.size).toBe(2);

    // Allow full cleanup -> verify other UID's prefix & shared file were untouched, Auth deleted, closure removes locks
    stickyFile = null;
    await svc.executeServerCloudDataDeletion(
      { uid: 'u_st', email: 'st@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    expect(await storageAdmin.hasRemainingUserFiles?.('u_st')).toBe(false);
    expect(bucketObjects.has('users/u_st_2/keep.png')).toBe(true);
    expect(bucketObjects.has('shared/notice.txt')).toBe(true);

    authExists = false;
    await svc.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    const closed = await svc.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(closed.closed).toBe(true);
    expect(locks.size).toBe(0);
  });

  it('29. Rejects external or malformed FIREBASE_STORAGE_EMULATOR_HOST values before any deleteFiles({force:true}) call', async () => {
    const { assertLocalEmulatorHost, clearLocalEmulatorStorageBucket } = await import(
      '../../../tests/emulatorHelpers'
    );

    expect(assertLocalEmulatorHost('127.0.0.1:9199', 'FIREBASE_STORAGE_EMULATOR_HOST')).toBe(
      '127.0.0.1:9199'
    );
    expect(assertLocalEmulatorHost('localhost:9199', 'FIREBASE_STORAGE_EMULATOR_HOST')).toBe(
      'localhost:9199'
    );

    let deleteInvoked = false;
    const guardStorage = {
      bucket: () => ({
        async deleteFiles() {
          deleteInvoked = true;
        },
      }),
    };

    for (const badHost of [
      '',
      undefined,
      'storage.googleapis.com:443',
      '192.168.1.10:9199',
      'localhost.attacker.example:9199',
      '127.0.0.1.attacker.example:9199',
      'http://127.0.0.1:9199',
      '127.0.0.1',
    ]) {
      await expect(clearLocalEmulatorStorageBucket(guardStorage, badHost)).rejects.toThrow();
    }
    expect(deleteInvoked).toBe(false);

    await clearLocalEmulatorStorageBucket(guardStorage, '127.0.0.1:9199');
    expect(deleteInvoked).toBe(true);
  });

  it('30. finalizeAndCloseAccountDeletion rejects closure if UID lock or Email lock is missing or has mismatched activeOperationId', async () => {
    const { hashEmail } = await import('../../../functions/src/accountDeletionLogic');
    const h = createInMemoryServerHarness();
    h.authUsers.set('u_lock_req', {
      uid: 'u_lock_req',
      email: 'lockreq@example.com',
      emailVerified: true,
    });
    h.profiles.set('u_lock_req', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });

    const started = await h.service.startAccountDeletion({
      uid: 'u_lock_req',
      email: 'lockreq@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    });
    await h.service.executeServerCloudDataDeletion(
      { uid: 'u_lock_req', email: 'lockreq@example.com', emailVerified: true },
      { operationId: started.record.operationId }
    );
    h.authUsers.delete('u_lock_req');
    await h.service.verifyAccountDeletionAuthStatus(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });

    const emailLockKey = `email_${hashEmail('lockreq@example.com')}`;
    const originalUidLock = { ...h.locks.get('uid_u_lock_req')! };
    const originalEmailLock = { ...h.locks.get(emailLockKey)! };

    // Case 1: UID lock missing
    h.locks.delete('uid_u_lock_req');
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-lock/uid-mismatch' });
    expect(h.records.get(started.record.operationId)?.status).toBe('auth_verified_deleted');
    expect(h.locks.has(emailLockKey)).toBe(true);

    // Case 2: UID lock points to a different activeOperationId
    h.locks.set('uid_u_lock_req', { ...originalUidLock, activeOperationId: 'del_wrong_op' });
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-lock/uid-mismatch' });

    // Case 3: Restore UID lock, delete Email lock while emailHash exists -> email-mismatch
    h.locks.set('uid_u_lock_req', { ...originalUidLock });
    h.locks.delete(emailLockKey);
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-lock/email-mismatch' });
    expect(h.locks.has('uid_u_lock_req')).toBe(true);

    // Case 4: Email lock points to a different activeOperationId -> email-mismatch
    h.locks.set(emailLockKey, { ...originalEmailLock, activeOperationId: 'del_wrong_op' });
    await expect(
      h.service.finalizeAndCloseAccountDeletion(null, {
        operationId: started.record.operationId,
        recoveryToken: started.recoveryToken,
      })
    ).rejects.toMatchObject({ reason: 'deletion-lock/email-mismatch' });

    // Case 5: Both locks match -> closure succeeds and removes both locks
    h.locks.set(emailLockKey, { ...originalEmailLock });
    const closed = await h.service.finalizeAndCloseAccountDeletion(null, {
      operationId: started.record.operationId,
      recoveryToken: started.recoveryToken,
    });
    expect(closed.closed).toBe(true);
    expect(h.locks.size).toBe(0);
  });

  it('31. Enforces unresolved deletion locks in storage.rules and verifies adminResources lock mirroring + Auth claim wiring', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const storageRulesSrc = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');
    expect(storageRulesSrc).toContain('hasDeletionLockTokenClaim()');
    expect(storageRulesSrc).toContain('hasUidDeletionLock(userId)');
    expect(storageRulesSrc).toContain('hasEmailDeletionLock()');
    expect(storageRulesSrc).toContain('hasUnresolvedDeletionLock(userId)');
    expect(storageRulesSrc).toContain('!hasUnresolvedDeletionLock(userId)');
    expect(storageRulesSrc).toContain('/databases/(default)/documents/accountDeletionLocks/');

    const indexSrc = fs.readFileSync(path.join(root, 'functions/src/index.ts'), 'utf8');
    expect(indexSrc).toContain('adminDefaultDb = getFirestore(adminApp)');
    expect(indexSrc).toContain('adminDefaultDb,');

    const functionsTestSrc = fs.readFileSync(
      path.join(root, 'tests/functions.emulator.test.ts'),
      'utf8'
    );
    expect(functionsTestSrc).toContain('assertLocalEmulatorHost');
    expect(functionsTestSrc).toContain('clearLocalEmulatorStorageBucket');
    expect(functionsTestSrc).not.toContain('deleteFiles({ force: true })');
  });

  it('32. Enforces hasUnresolvedDeletionLock across all 8 Firestore collections & keeps deletion pipeline functional when client Firestore is lock-denied', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();

    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    // hasAppAccess + canUpdateUser + users/devices/adminReviewLogs direct gates
    expect(rules).toMatch(
      /function hasAppAccess\(userId\)\s*\{[\s\S]*?!hasUnresolvedDeletionLock\(userId\)/
    );
    expect(rules).toMatch(
      /function canUpdateUser\(userId\)\s*\{[\s\S]*?!hasUnresolvedDeletionLock\(userId\)/
    );
    expect(rules).toMatch(
      /match \/users\/\{userId\}[\s\S]*?allow get:[\s\S]*?!hasUnresolvedDeletionLock\(userId\)/
    );
    expect(rules).toMatch(
      /match \/devices\/\{slotId\}[\s\S]*?allow get:[\s\S]*?!hasUnresolvedDeletionLock\(userId\)[\s\S]*?allow list:[\s\S]*?!hasUnresolvedDeletionLock\(userId\)[\s\S]*?allow delete:[\s\S]*?!hasUnresolvedDeletionLock\(userId\)/
    );
    for (const subcol of [
      'appState',
      'habits',
      'habitEntries',
      'notes',
      'dailyMetrics',
      'monthlyGoals',
    ]) {
      expect(rules).toContain(`match /${subcol}/`);
    }

    const authSrc = fs.readFileSync(path.join(root, 'src/services/authService.ts'), 'utf8');
    expect(authSrc).toContain('await serverClient.executeServerCloudDataDeletion({ operationId });');
    expect(authSrc).toMatch(
      /deleteCloudCollectionsAndProfile:\s*async \(\{ operationId \}\) => \{\s*if \(operationId\) \{\s*\/\/[^\n]*\n\s*await serverClient\.executeServerCloudDataDeletion\(\{ operationId \}\);\s*return;\s*\}/
    );
    expect(authSrc).toContain('inspectAuthenticatedAccountDeletionStatus');

    // End-to-end simulation: once initServerDeletionRecord locks client Firestore, server deletion & closure succeed without touching locked client Firestore
    const h = createInMemoryServerHarness();
    setupMockBrowserEnv();
    h.authUsers.set('u_lock_pipe', {
      uid: 'u_lock_pipe',
      email: 'pipe@example.com',
      emailVerified: true,
    });
    h.profiles.set('u_lock_pipe', {
      accountStatus: 'approved',
      licenseType: 'lifetime',
      licenseStatus: 'active',
    });

    const caller = {
      uid: 'u_lock_pipe',
      email: 'pipe@example.com',
      emailVerified: true,
      authTimeSec: Math.floor(Date.now() / 1000),
    };
    const clientForCaller = h.makeClientForCaller(() => caller);
    let clientFirestoreLocked = false;

    const finalState = await executeAccountDeletionPipeline({
      uid: 'u_lock_pipe',
      email: 'pipe@example.com',
      shouldDeleteCloudData: true,
      requireServerAuthConfirmation: true,
      reauthenticateFirst: async () => {},
      verifyDeletePermissions: async () => {
        if (clientFirestoreLocked) {
          const status = await clientForCaller.inspectAuthenticatedAccountDeletionStatus();
          if (!status.hasUnresolvedDeletion) {
            throw new Error('permission-denied');
          }
        }
      },
      initServerDeletionRecord: async () => {
        const started = await clientForCaller.startAccountDeletion();
        clientFirestoreLocked = true; // Rules now block all client reads/writes
        return {
          operationId: started.record.operationId,
          recoveryToken: started.recoveryToken,
          record: started.record,
        };
      },
      deleteCloudCollectionsAndProfile: async ({ operationId }) => {
        if (operationId) {
          await clientForCaller.executeServerCloudDataDeletion({ operationId });
          return;
        }
        if (clientFirestoreLocked) {
          throw new Error('permission-denied: client Firestore locked');
        }
      },
      deleteStorageFiles: async ({ operationId }) => {
        expect(operationId).toBeTruthy();
      },
      deleteAuthAccount: async ({ operationId, recoveryToken }) => {
        h.authUsers.delete('u_lock_pipe');
        const check = await clientForCaller.verifyAccountDeletionAuthStatus({
          operationId: operationId!,
          recoveryToken,
        });
        expect(check.verifiedDeleted).toBe(true);
      },
      clearLocalData: async ({ operationId, recoveryToken }) => {
        const stateKey = getDeletionStateStorageKey('u_lock_pipe');
        await clearAndVerifyAllLocalBrowserData({ preserveKey: stateKey });
        const closed = await clientForCaller.finalizeAndCloseAccountDeletion({
          operationId: operationId!,
          recoveryToken,
        });
        expect(closed.closed).toBe(true);
        clearAccountDeletionState('u_lock_pipe');
      },
      signOutAfterDelete: async () => {},
    });

    expect(finalState.status).toBe('completed');
    expect(finalState.serverStatus).toBe('closed');
    expect(h.profiles.has('u_lock_pipe')).toBe(false);
    expect(h.cloudDeletedUids).toContain('u_lock_pipe');
    expect(h.storageDeletedUids).toContain('u_lock_pipe');
    expect(h.locks.size).toBe(0);
  });

  it('33. Keeps every firestore.rules allow condition well below the 1000-expression limit without duplicating deletion-lock or admin checks', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const rulesRaw = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    const rules = rulesRaw.replace(/\/\/.*/g, '');

    // Parse all helper functions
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

    // Every allow rule's worst-case expanded CEL AST must stay safely below 850 (< 1000 cap)
    const allowPat = /allow\s+([^:]+):\s*if\s*([^;]+);/g;
    const counts: Array<{ ops: string; cel: number }> = [];
    let am: RegExpExecArray | null;
    while ((am = allowPat.exec(rules)) !== null) {
      const cel = celExpanded(am[2]);
      counts.push({ ops: am[1].trim(), cel });
      expect(cel).toBeLessThan(850);
    }
    expect(counts.length).toBeGreaterThan(20);

    // Ensure canUpdateUser expands hasUnresolvedDeletionLock only once & isAdminEmail only once inside canUpdateUserAuthorized
    const canUpdateUserBody = funcs.get('canUpdateUser') ?? '';
    const canUpdateUserAuthBody = funcs.get('canUpdateUserAuthorized') ?? '';
    expect(canUpdateUserBody.match(/hasUnresolvedDeletionLock\(/g)?.length).toBe(1);
    expect(canUpdateUserAuthBody.match(/hasUnresolvedDeletionLock\(/g)).toBeNull();
    expect(canUpdateUserAuthBody.match(/isAdminEmail\(/g)?.length).toBe(1);

    // isValidUserProfile must run after Tier 1/2/3 authorization & diff guards for fast short-circuit denial
    const tierBranchIdx = canUpdateUserAuthBody.indexOf('canAdminOrLegacyBackfillUser(');
    const validProfileIdx = canUpdateUserAuthBody.indexOf('isValidUserProfile(');
    expect(tierBranchIdx).toBeGreaterThan(-1);
    expect(validProfileIdx).toBeGreaterThan(tierBranchIdx);

    // devices delete must NOT re-expand hasAppAccess alongside !hasUnresolvedDeletionLock
    const devicesBlock = rules.match(/match \/devices\/\{slotId\}\s*\{[\s\S]*?allow delete:[\s\S]*?;\s*\}/)?.[0] ?? '';
    const devicesDeleteRule = devicesBlock.match(/allow delete:[\s\S]*?;/)?.[0] ?? '';
    expect(devicesDeleteRule).toContain('!hasUnresolvedDeletionLock(userId)');
    expect(devicesDeleteRule).not.toContain('hasAppAccess(');
  });
});

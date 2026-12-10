import { describe, expect, it } from 'vitest';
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
  clearMindraIndexedDbAndCaches,
  clearUserLocalStore,
  hasSeenTourOnce,
  markTourSeenOnce,
  readUserStore,
  setActiveStorageUid,
  writeUserStore,
} from '../sync/offlineStore';
import type { User } from 'firebase/auth';
import { resolveCloudAppStateSnapshot } from '../../contexts/MindraDataContext';
import {
  executeAccountDeletionPipeline,
  mapDocToUserProfile,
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





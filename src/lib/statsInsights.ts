import { PASTEL_PALETTE } from './pastelPalette';
import type { ComputedStatsReport, HabitStatItem } from '../services/statsService';
import type { HabitEntry } from '../types/habit';
import type { LocaleCode } from '../types/user';

export interface InsightItem {
  id: string;
  text: string;
  accentHex?: string;
}

export interface SectionInsightReading {
  title: string;
  headline: string;
  items: InsightItem[];
  footnote?: string;
  isEmpty?: boolean;
}

function formatArDays(count: number): string {
  if (count === 1) return 'يوم واحد';
  if (count === 2) return 'يومين';
  if (count >= 3 && count <= 10) return `${count} أيام`;
  return `${count} يومًا`;
}

function formatEnDays(count: number): string {
  return count === 1 ? '1 day' : `${count} days`;
}

function formatArTimes(count: number): string {
  if (count === 1) return 'مرة واحدة';
  if (count === 2) return 'مرتين';
  if (count >= 3 && count <= 10) return `${count} مرات`;
  return `${count} مرة`;
}

function formatNumberClean(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function describePeriodAr(period: 'month' | 'year', periodLabel: string): string {
  return period === 'year' ? `عام ${periodLabel}` : `شهر ${periodLabel}`;
}

function describePeriodEn(period: 'month' | 'year', periodLabel: string): string {
  return period === 'year' ? `year ${periodLabel}` : periodLabel;
}

/**
 * 1. Overview Section Reading (ملخص الأداء)
 */
export function buildOverviewInsight(params: {
  report: ComputedStatsReport;
  period: 'month' | 'year';
  periodLabel: string;
  locale: LocaleCode;
  isDark: boolean;
}): SectionInsightReading {
  const { report, period, periodLabel, locale } = params;
  const isEn = locale === 'en';
  const scopeLabel = isEn
    ? describePeriodEn(period, periodLabel)
    : describePeriodAr(period, periodLabel);
  const prevLabel = isEn
    ? period === 'year'
      ? 'last year'
      : 'last month'
    : period === 'year'
      ? 'العام الماضي'
      : 'الشهر الماضي';

  const title = isEn ? 'Overview Reading' : 'قراءة ملخص الأداء';

  const hasHabitsData = report.overallAdherence !== null && report.totalDue > 0;
  const hasGoalsData = report.goalsSummary.total > 0;

  if (!hasHabitsData && !hasGoalsData) {
    return {
      title,
      headline: isEn
        ? `No logged activity for ${scopeLabel} yet.`
        : `لا توجد بيانات مسجّلة في ${scopeLabel} بعد.`,
      items: [
        {
          id: 'empty-overview',
          text: isEn
            ? 'Log your first habit or daily check-in from the home page to generate a summary reading.'
            : 'سجّل أول عادة أو حالتك اليومية من الصفحة الرئيسية لتظهر هنا قراءة شاملة لأدائك.',
        },
      ],
      isEmpty: true,
    };
  }

  const items: InsightItem[] = [];
  let headline = '';

  if (hasHabitsData && report.overallAdherence !== null) {
    const rate = report.overallAdherence;
    const completedStr = formatNumberClean(report.totalCompletions);
    if (isEn) {
      const tier =
        rate >= 80
          ? 'Strong and steady consistency'
          : rate >= 60
            ? 'Good progress with room to tighten routine'
            : rate >= 40
              ? 'Moderate consistency that needs clearer anchors'
              : 'An uneven stretch — scale back and focus on one core habit';
      headline = `In ${scopeLabel}, overall adherence is ${rate}% (${completedStr}/${report.totalDue} logged). ${tier}.`;
    } else {
      const tier =
        rate >= 80
          ? 'التزام قوي ومستقر'
          : rate >= 60
            ? 'تقدّم جيد مع مساحة بسيطة لتحسين الثبات'
            : rate >= 40
              ? 'التزام متوسط يحتاج تثبيت أوقات واضحة للعادات'
              : 'بداية متذبذبة؛ يُنصح بتخفيف الضغط والتركيز على عادة أو اثنتين أساسيتين';
      headline = `في ${scopeLabel}، بلغ إجمالي التزامك ${rate}% (${completedStr} من ${report.totalDue} تسجيل)، وهو ${tier}.`;
    }

    if (report.adherenceDelta !== null) {
      const d = report.adherenceDelta;
      if (d > 3) {
        items.push({
          id: 'delta-up',
          accentHex: '#BCDF45',
          text: isEn
            ? `Your adherence rose by +${d}% compared to ${prevLabel}.`
            : `ارتفع أداؤك بمقدار ${d}% مقارنة بـ${prevLabel}.`,
        });
      } else if (d < -3) {
        items.push({
          id: 'delta-down',
          accentHex: '#F86C0D',
          text: isEn
            ? `Your adherence dipped by ${Math.abs(d)}% compared to ${prevLabel}. Starting with two consecutive steady days helps rebuild momentum.`
            : `انخفض التزامك بمقدار ${Math.abs(d)}% مقارنة بـ${prevLabel}؛ جرّب استعادة الإيقاع بالالتزام ليومين متتاليين.`,
        });
      } else {
        items.push({
          id: 'delta-flat',
          accentHex: '#76DDFF',
          text: isEn
            ? `Your consistency is holding steady compared to ${prevLabel}.`
            : `مستوى التزامك ثابت تقريبًا مقارنة بـ${prevLabel}.`,
        });
      }
    }
  } else {
    headline = isEn
      ? `You have ${report.goalsSummary.total} goals tracked for ${scopeLabel}.`
      : `لديك ${report.goalsSummary.total} أهداف مسجّلة خلال ${scopeLabel}.`;
  }

  // Positive vs Negative balance
  if (report.positiveAdherence !== null && report.negativeAdherence !== null) {
    const pos = report.positiveAdherence;
    const neg = report.negativeAdherence;
    const diff = pos - neg;
    if (diff >= 15) {
      items.push({
        id: 'pos-neg-pos-strong',
        accentHex: '#FA757A',
        text: isEn
          ? `Positive habits (${pos}%) are ahead of negative-habit control (${neg}%). Dedicate extra attention to limiting negative habits next.`
          : `التزامك بالعادات الإيجابية (${pos}%) أعلى من ضبط العادات السلبية (${neg}%)؛ وجّه جزءًا أكبر من تركيزك لتقليل العادات السلبية.`,
      });
    } else if (diff <= -15) {
      items.push({
        id: 'pos-neg-neg-strong',
        accentHex: '#BCDF45',
        text: isEn
          ? `You are controlling negative habits well (${neg}%), while positive habits (${pos}%) need a slight push.`
          : `تحكّمك بالعادات السلبية جيد (${neg}%)، بينما تحتاج العادات الإيجابية (${pos}%) إلى دفعة إضافية وتثبيت وقتها.`,
      });
    } else {
      items.push({
        id: 'pos-neg-balanced',
        accentHex: '#BCDF45',
        text: isEn
          ? `Good balance between positive habits (${pos}%) and controlling negative habits (${neg}%).`
          : `هناك توازن واضح بين التزامك بالعادات الإيجابية (${pos}%) وضبط العادات السلبية (${neg}%).`,
      });
    }
  } else if (report.positiveAdherence !== null) {
    items.push({
      id: 'pos-only',
      accentHex: '#BCDF45',
      text: isEn
        ? `Positive habits averaged ${report.positiveAdherence}% across ${formatEnDays(report.positiveLoggedDays)}.`
        : `متوسط العادات الإيجابية بلغ ${report.positiveAdherence}% خلال ${formatArDays(report.positiveLoggedDays)}.`,
    });
  } else if (report.negativeAdherence !== null) {
    items.push({
      id: 'neg-only',
      accentHex: '#FA757A',
      text: isEn
        ? `Negative habit control averaged ${report.negativeAdherence}% across ${formatEnDays(report.negativeLoggedDays)}.`
        : `متوسط ضبط العادات السلبية بلغ ${report.negativeAdherence}% خلال ${formatArDays(report.negativeLoggedDays)}.`,
    });
  }

  // Monthly / Yearly goals summary
  if (hasGoalsData) {
    const { completed, total, percentage } = report.goalsSummary;
    items.push({
      id: 'goals-summary',
      accentHex: '#D1BFF3',
      text: isEn
        ? `Goals: completed ${completed} of ${total} (${percentage ?? 0}%) for ${scopeLabel}.`
        : `الأهداف: أنجزت ${completed} من أصل ${total} (${percentage ?? 0}%) خلال ${scopeLabel}.`,
    });
  }

  const maxLoggedDays = Math.max(report.positiveLoggedDays, report.negativeLoggedDays);
  const footnote =
    maxLoggedDays > 0 && maxLoggedDays < 4
      ? isEn
        ? 'Early reading — accuracy improves as you log more days.'
        : 'قراءة أولية وتزداد دقتها كلما سجّلت أيامًا أكثر خلال الفترة.'
      : undefined;

  return { title, headline, items, footnote };
}

/**
 * 2. Habits & Tracking Section Reading (العادات وتتبعها)
 */
export function buildHabitsInsight(params: {
  items: HabitStatItem[];
  entries: HabitEntry[];
  startDateKey: string;
  endDateKey: string;
  period: 'month' | 'year';
  periodLabel: string;
  filter: 'all' | 'positive' | 'negative';
  locale: LocaleCode;
}): SectionInsightReading {
  const { items: breakdown, entries, startDateKey, endDateKey, period, periodLabel, filter, locale } =
    params;
  const isEn = locale === 'en';
  const scopeLabel = isEn
    ? describePeriodEn(period, periodLabel)
    : describePeriodAr(period, periodLabel);

  const title = isEn
    ? filter === 'positive'
      ? 'Positive Habits Reading'
      : filter === 'negative'
        ? 'Negative Habits Reading'
        : 'Habits Reading'
    : filter === 'positive'
      ? 'قراءة العادات الإيجابية'
      : filter === 'negative'
        ? 'قراءة العادات السلبية'
        : 'قراءة العادات وتوصياتها';

  if (breakdown.length === 0) {
    return {
      title,
      headline: isEn
        ? 'No habits in this group yet.'
        : 'لا توجد عادات في هذا القسم حاليًا.',
      items: [],
      isEmpty: true,
    };
  }

  // Count per-habit half & missed entries in the active range for sharper advice
  const halfCounts = new Map<string, number>();
  const missedCounts = new Map<string, number>();
  for (const e of entries) {
    if (e.dateKey < startDateKey || e.dateKey > endDateKey) continue;
    if (e.status === 'half') halfCounts.set(e.habitId, (halfCounts.get(e.habitId) ?? 0) + 1);
    else if (e.status === 'missed') {
      missedCounts.set(e.habitId, (missedCounts.get(e.habitId) ?? 0) + 1);
    }
  }

  const logged = breakdown.filter((b) => b.adherenceRate !== null && b.dueDays > 0);
  const unlogged = breakdown.filter((b) => b.adherenceRate === null || b.dueDays === 0);

  if (logged.length === 0) {
    return {
      title,
      headline: isEn
        ? `No days logged for these habits in ${scopeLabel} yet.`
        : `لم تُسجّل أيام لهذه العادات في ${scopeLabel} بعد.`,
      items: [
        {
          id: 'habits-empty-tip',
          text: isEn
            ? 'Start by marking one circle in your habit table today, then try keeping it up for two consecutive days.'
            : 'ابدأ بتحديد أول يوم في جدول العادات، وحاول الالتزام بيومين متتاليين لبناء البداية.',
        },
      ],
      isEmpty: true,
    };
  }

  const sortedDesc = [...logged].sort((a, b) => (b.adherenceRate ?? 0) - (a.adherenceRate ?? 0));
  const sortedAsc = [...logged].sort((a, b) => (a.adherenceRate ?? 0) - (b.adherenceRate ?? 0));
  const avgRate = Math.round(
    logged.reduce((sum, b) => sum + (b.adherenceRate ?? 0), 0) / logged.length
  );

  const lines: InsightItem[] = [];
  const top = sortedDesc[0];
  const needsFocus = sortedAsc.filter((b) => (b.adherenceRate ?? 0) < 70);

  const headline = isEn
    ? needsFocus.length === 0
      ? `All ${logged.length} logged habits are steady in ${scopeLabel} (${avgRate}% avg).`
      : `Average across ${logged.length} logged habits in ${scopeLabel} is ${avgRate}%, with ${needsFocus.length} needing extra focus.`
    : needsFocus.length === 0
      ? `جميع العادات المسجّلة في ${scopeLabel} مستقرة بمتوسط ${avgRate}%.`
      : `متوسط العادات المسجّلة في ${scopeLabel} هو ${avgRate}%، وهناك ${
          needsFocus.length === 1
            ? 'عادة واحدة تحتاج تركيزًا إضافيًا'
            : needsFocus.length === 2
              ? 'عادتان تحتاجان تركيزًا إضافيًا'
              : `${needsFocus.length} عادات تحتاج تركيزًا إضافيًا`
        }.`;

  // Highlight strongest habit if >= 70%
  if (top && (top.adherenceRate ?? 0) >= 70) {
    const topColor = PASTEL_PALETTE[top.habit.color]?.swatchHex ?? '#BCDF45';
    const streakNoteAr =
      top.currentStreak >= 2
        ? ` بسلسلة حالية ${formatArDays(top.currentStreak)} متتالية — حافظ على نفس التوقيت.`
        : ' — حافظ على هذا الإيقاع.';
    const streakNoteEn =
      top.currentStreak >= 2
        ? ` with a ${formatEnDays(top.currentStreak)} streak — keep the same time slot.`
        : ' — keep this rhythm going.';
    lines.push({
      id: `top-${top.habit.id}`,
      accentHex: topColor,
      text: isEn
        ? `Strongest habit: "${top.habit.title}" at ${top.adherenceRate}%${streakNoteEn}`
        : `الأكثر انتظامًا: «${top.habit.title}» بنسبة ${top.adherenceRate}%${streakNoteAr}`,
    });
  }

  // Up to 3 specific, actionable recommendations for habits below 70%
  for (const item of needsFocus.slice(0, 3)) {
    const rate = item.adherenceRate ?? 0;
    const isNeg = item.habit.type === 'negative';
    const halfCount = halfCounts.get(item.habit.id) ?? 0;
    const missedCount = missedCounts.get(item.habit.id) ?? 0;
    const swatch = isNeg
      ? '#FA757A'
      : PASTEL_PALETTE[item.habit.color]?.swatchHex ?? '#F86C0D';

    if (isNeg) {
      if (rate < 45) {
        lines.push({
          id: `adv-${item.habit.id}`,
          accentHex: swatch,
          text: isEn
            ? `Negative habit "${item.habit.title}" (${rate}%): needs closer attention. Aim to avoid it for two consecutive days first and remove triggers beforehand.`
            : `العادة السلبية «${item.habit.title}» (${rate}%): تحتاج تركيزًا أكبر؛ ابدأ بهدف واضح: التزم بتركها يومين متتاليين أولًا وأبعد محفّزاتها في أوقات تكرارها.`,
        });
      } else {
        lines.push({
          id: `adv-${item.habit.id}`,
          accentHex: swatch,
          text: isEn
            ? `Negative habit "${item.habit.title}" (${rate}%): improving steadily. Try locking in two consecutive clean days after any slip.`
            : `العادة السلبية «${item.habit.title}» (${rate}%): في تحسّن تدريجي؛ ركّز على تثبيتها يومين متتاليين بعد أي تعثّر حتى لا تطول الفجوة.`,
        });
      }
    } else if (halfCount >= 2 && halfCount >= missedCount) {
      lines.push({
        id: `adv-${item.habit.id}`,
        accentHex: swatch,
        text: isEn
          ? `Habit "${item.habit.title}" (${rate}%): logged as "Half done" ${halfCount} times — great for staying consistent. Try completing it fully on two consecutive days.`
          : `عادة «${item.habit.title}» (${rate}%): سجّلتها «أتممت النصف» ${formatArTimes(halfCount)} وهذا يساعد على الاستمرار؛ جرّب إتمامها كاملة في يومين متتاليين.`,
      });
    } else if (rate < 45) {
      const pastStreakAr =
        item.bestStreak >= 3
          ? ` (سبق ووصلت فيها إلى ${formatArDays(item.bestStreak)} متتالية).`
          : '.';
      const pastStreakEn =
        item.bestStreak >= 3 ? ` (your best streak was ${formatEnDays(item.bestStreak)}).` : '.';
      lines.push({
        id: `adv-${item.habit.id}`,
        accentHex: swatch,
        text: isEn
          ? `Habit "${item.habit.title}" (${rate}%): shrink it to a tiny 5–10 minute version and place it on two consecutive days to restart the rhythm${pastStreakEn}`
          : `عادة «${item.habit.title}» (${rate}%): صغّر خطوتها إلى 5–10 دقائق فقط وضعها في يومين متتاليين لإعادة بناء الالتزام${pastStreakAr}`,
      });
    } else {
      lines.push({
        id: `adv-${item.habit.id}`,
        accentHex: swatch,
        text: isEn
          ? `Habit "${item.habit.title}" (${rate}%): close to steady. Pair it with a fixed daily anchor and aim for two consecutive days without skipping.`
          : `عادة «${item.habit.title}» (${rate}%): قريبة من الاستقرار؛ اربطها بروتين ثابت في يومك وحاول الالتزام بها يومين متتاليين دون انقطاع.`,
      });
    }
  }

  // If all habits are strong, suggest maintaining or gently expanding
  if (needsFocus.length === 0) {
    lines.push({
      id: 'all-strong',
      accentHex: '#76DDFF',
      text: isEn
        ? 'Your current routine looks sustainable. Keep protecting your streaks before adding any new heavy habit.'
        : 'وتيرتك الحالية متوازنة ومناسبة؛ استمر على تثبيت السلاسل الحالية قبل إضافة عادات كثيرة جديدة.',
    });
  }

  // Mention unlogged habits softly
  if (unlogged.length > 0) {
    const previewNames = unlogged
      .slice(0, 2)
      .map((u) => (isEn ? `"${u.habit.title}"` : `«${u.habit.title}»`))
      .join(isEn ? ', ' : '، ');
    const more = unlogged.length > 2 ? (isEn ? ` +${unlogged.length - 2}` : ` وغيرها`) : '';
    lines.push({
      id: 'unlogged-reminder',
      accentHex: '#A1A1AA',
      text: isEn
        ? `Not yet logged in ${scopeLabel}: ${previewNames}${more}. Schedule a quick check-in on two consecutive days to start tracking.`
        : `عادات لم يُسجّل لها أي يوم في ${scopeLabel} بعد: ${previewNames}${more}.`,
    });
  }

  return { title, headline, items: lines };
}


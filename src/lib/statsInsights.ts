import { PASTEL_PALETTE } from './pastelPalette';
import type { ComputedStatsReport, HabitStatItem } from '../services/statsService';
import type { HabitEntry } from '../types/habit';
import type { DailyMetric } from '../types/journal';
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
  const { report, period, periodLabel, locale, isDark } = params;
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
  const hasMoodData = report.moodAverageRate !== null && report.moodCount > 0;
  const hasGoalsData = report.goalsSummary.total > 0;

  if (!hasHabitsData && !hasMoodData && !hasGoalsData) {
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
  } else if (hasMoodData && report.moodAverageRate !== null) {
    headline = isEn
      ? `No habits logged in ${scopeLabel} yet, while mood was tracked on ${formatEnDays(report.moodCount)} (${report.moodAverageRate}% avg).`
      : `لم تُسجّل عادات في ${scopeLabel} بعد، وتم تسجيل المزاج خلال ${formatArDays(report.moodCount)} بمتوسط ${report.moodAverageRate}%.`;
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

  // Mood vs adherence connection
  if (hasHabitsData && hasMoodData && report.overallAdherence !== null && report.moodAverageRate !== null) {
    const mood = report.moodAverageRate;
    const adh = report.overallAdherence;
    const moodDot = isDark ? '#FFF653' : '#DFCE00';
    if (mood < 55 && adh < 60) {
      items.push({
        id: 'mood-adh-low',
        accentHex: moodDot,
        text: isEn
          ? `Lower mood (${mood}%) may have weighed on consistency. On low days, logging "Half done" keeps momentum alive without burnout.`
          : `تراجع المزاج (${mood}%) قد يكون أثّر على الالتزام؛ في الأيام المتعبة يكفي تسجيل «أتممت النصف» للحفاظ على الاستمرارية دون إرهاق.`,
      });
    } else if (mood < 55 && adh >= 65) {
      items.push({
        id: 'mood-low-adh-high',
        accentHex: moodDot,
        text: isEn
          ? `Despite lower mood (${mood}%), you kept steady discipline (${adh}%). Make sure to schedule rest days when needed.`
          : `رغم انخفاض المزاج (${mood}%) حافظت على التزام جيد (${adh}%)؛ لا تتردد في أخذ «يوم راحة» عند الحاجة.`,
      });
    } else if (mood >= 75 && adh >= 75) {
      items.push({
        id: 'mood-adh-high',
        accentHex: moodDot,
        text: isEn
          ? `Your steady mood (${mood}%) aligns closely with your strong habit consistency.`
          : `استقرار مزاجك (${mood}%) ينسجم بشكل واضح مع ارتفاع التزامك خلال هذه الفترة.`,
      });
    }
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

  const maxLoggedDays = Math.max(
    report.positiveLoggedDays,
    report.negativeLoggedDays,
    report.moodCount
  );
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

/**
 * 3. Mood, Energy & Stress Section Reading (المزاج والطاقة والتوتر)
 */
export function buildWellnessInsight(params: {
  report: ComputedStatsReport;
  dailyMetrics: DailyMetric[];
  period: 'month' | 'year';
  periodLabel: string;
  locale: LocaleCode;
  isDark: boolean;
}): SectionInsightReading {
  const { report, dailyMetrics, period, periodLabel, locale, isDark } = params;
  const isEn = locale === 'en';
  const scopeLabel = isEn
    ? describePeriodEn(period, periodLabel)
    : describePeriodAr(period, periodLabel);
  const title = isEn ? 'Wellness Reading' : 'قراءة المزاج والطاقة والتوتر';

  const hasMood = report.moodAverageRate !== null && report.moodCount > 0;
  const hasEnergy = report.energyAverageRate !== null && report.energyCount > 0;
  const hasStress = report.stressAverageRate !== null && report.stressCount > 0;

  if (!hasMood && !hasEnergy && !hasStress) {
    return {
      title,
      headline: isEn
        ? `No mood, energy, or stress check-ins logged for ${scopeLabel} yet.`
        : `لم تُسجّل بيانات للمزاج أو الطاقة أو التوتر في ${scopeLabel} بعد.`,
      items: [
        {
          id: 'empty-wellness',
          text: isEn
            ? 'Record your daily check-in from the home page; this panel summarizes the full period automatically.'
            : 'سجّل حالتك اليومية من الصفحة الرئيسية، وستظهر هنا قراءة مجمّعة لوضعك طوال الشهر.',
        },
      ],
      isEmpty: true,
    };
  }

  // Filter raw metrics inside [startDateKey, endDateKey] for high-stress day counts & trends
  const scopedMetrics = dailyMetrics
    .filter((m) => m.dateKey >= report.startDateKey && m.dateKey <= report.endDateKey)
    .sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));

  const highStressDays = scopedMetrics.filter((m) => m.stressLevel === 'high').length;
  const lowEnergyDays = scopedMetrics.filter((m) => m.energyLevel === 'low').length;

  // Build crisp executive summary headline for the month/year
  const headlinePartsAr: string[] = [];
  const headlinePartsEn: string[] = [];

  if (hasStress && report.stressAverageRate !== null) {
    if (report.stressAverageRate >= 65) {
      headlinePartsAr.push('التوتر كان مرتفعًا قليلًا');
      headlinePartsEn.push('stress ran a bit high');
    } else if (report.stressAverageRate >= 40) {
      headlinePartsAr.push('التوتر كان متوسطًا');
      headlinePartsEn.push('stress stayed moderate');
    } else {
      headlinePartsAr.push('التوتر كان هادئًا ومنخفضًا');
      headlinePartsEn.push('stress stayed low and calm');
    }
  }
  if (hasEnergy && report.energyAverageRate !== null) {
    if (report.energyAverageRate >= 75) {
      headlinePartsAr.push('الطاقة كانت عالية');
      headlinePartsEn.push('energy was high');
    } else if (report.energyAverageRate >= 45) {
      headlinePartsAr.push('الطاقة كانت متوسطة');
      headlinePartsEn.push('energy was steady');
    } else {
      headlinePartsAr.push('الطاقة كانت منخفضة');
      headlinePartsEn.push('energy felt low');
    }
  }
  if (hasMood && report.moodAverageRate !== null) {
    if (report.moodAverageRate >= 78) {
      headlinePartsAr.push('المزاج كان مرتفعًا ومستقرًا');
      headlinePartsEn.push('mood was bright');
    } else if (report.moodAverageRate >= 58) {
      headlinePartsAr.push('المزاج كان جيدًا ومتوازنًا');
      headlinePartsEn.push('mood was balanced');
    } else {
      headlinePartsAr.push('المزاج مال للتعب');
      headlinePartsEn.push('mood leaned tired');
    }
  }

  const headline = isEn
    ? `Overall in ${scopeLabel}: ${headlinePartsEn.join(', ')}.`
    : `خلاصة ${scopeLabel}: ${headlinePartsAr.join('، و')}.`;

  const items: InsightItem[] = [];

  // Mood detail line
  if (hasMood && report.moodAverageRate !== null) {
    const rate = report.moodAverageRate;
    const domAr = report.dominantMoodLabel ? ` (والأكثر تكرارًا «${report.dominantMoodLabel}»)` : '';
    const domEn = report.dominantMoodLabel ? ` (most often "${report.dominantMoodLabel}")` : '';
    const moodDot = isDark ? '#FFF653' : '#DFCE00';

    if (rate >= 80) {
      items.push({
        id: 'w-mood',
        accentHex: moodDot,
        text: isEn
          ? `Mood: bright and steady at ${rate}% across ${formatEnDays(report.moodCount)}${domEn}.`
          : `المزاج: مرتفع ومستقر بمتوسط ${rate}% خلال ${formatArDays(report.moodCount)}${domAr}.`,
      });
    } else if (rate >= 58) {
      items.push({
        id: 'w-mood',
        accentHex: moodDot,
        text: isEn
          ? `Mood: good and balanced at ${rate}% across ${formatEnDays(report.moodCount)}${domEn}.`
          : `المزاج: جيد ومتوازن بمتوسط ${rate}% خلال ${formatArDays(report.moodCount)}${domAr}.`,
      });
    } else if (rate >= 40) {
      items.push({
        id: 'w-mood',
        accentHex: moodDot,
        text: isEn
          ? `Mood: somewhat fluctuated at ${rate}% across ${formatEnDays(report.moodCount)}${domEn}. Keep lighter expectations on tiring days.`
          : `المزاج: متقلب قليلًا بمتوسط ${rate}% خلال ${formatArDays(report.moodCount)}${domAr}؛ خفّف الضغط على نفسك في الأيام المرهقة.`,
      });
    } else {
      items.push({
        id: 'w-mood',
        accentHex: moodDot,
        text: isEn
          ? `Mood: lower than usual at ${rate}% across ${formatEnDays(report.moodCount)}${domEn}. Prioritize rest and simpler routines.`
          : `المزاج: منخفض بمتوسط ${rate}% خلال ${formatArDays(report.moodCount)}${domAr}؛ امنح نفسك مساحة راحة وأولويات أخف.`,
      });
    }
  }

  // Energy detail line
  if (hasEnergy && report.energyAverageRate !== null) {
    const rate = report.energyAverageRate;
    const lowNoteAr = lowEnergyDays >= 2 ? ` (${formatArDays(lowEnergyDays)} بطاقة منخفضة)` : '';
    const lowNoteEn = lowEnergyDays >= 2 ? ` (${formatEnDays(lowEnergyDays)} with low energy)` : '';
    if (rate >= 75) {
      items.push({
        id: 'w-energy',
        accentHex: '#BCDF45',
        text: isEn
          ? `Energy: high at ${rate}% across ${formatEnDays(report.energyCount)} — good capacity for demanding habits.`
          : `الطاقة: عالية بمتوسط ${rate}% خلال ${formatArDays(report.energyCount)}، مما يدعم إنجاز المهام والعادات الأهم.`,
      });
    } else if (rate >= 45) {
      items.push({
        id: 'w-energy',
        accentHex: '#BCDF45',
        text: isEn
          ? `Energy: moderate at ${rate}% across ${formatEnDays(report.energyCount)}${lowNoteEn}. Schedule key habits during your peak hours.`
          : `الطاقة: متوسطة بمتوسط ${rate}% خلال ${formatArDays(report.energyCount)}${lowNoteAr}؛ ضع عاداتك الأساسية في أوقات نشاطك.`,
      });
    } else {
      items.push({
        id: 'w-energy',
        accentHex: '#BCDF45',
        text: isEn
          ? `Energy: low at ${rate}% across ${formatEnDays(report.energyCount)}${lowNoteEn}. Review sleep timing and recovery breaks.`
          : `الطاقة: منخفضة بمتوسط ${rate}% خلال ${formatArDays(report.energyCount)}${lowNoteAr}؛ راجع جودة النوم وفترات الاستراحة.`,
      });
    }
  }

  // Stress detail line
  if (hasStress && report.stressAverageRate !== null) {
    const rate = report.stressAverageRate;
    const highNoteAr = highStressDays >= 2 ? ` (منها ${formatArDays(highStressDays)} بتوتر عالٍ)` : '';
    const highNoteEn =
      highStressDays >= 2 ? ` (including ${formatEnDays(highStressDays)} of high stress)` : '';

    if (rate >= 65) {
      items.push({
        id: 'w-stress',
        accentHex: '#F86C0D',
        text: isEn
          ? `Stress: elevated at ${rate}% in ${scopeLabel} across ${formatEnDays(report.stressCount)}${highNoteEn}. Trim non-essential tasks where possible.`
          : `التوتر: مرتفع نسبيًا في ${scopeLabel} بمتوسط ${rate}% خلال ${formatArDays(report.stressCount)}${highNoteAr}؛ حاول تقليل الالتزامات غير الضرورية.`,
      });
    } else if (rate >= 40) {
      items.push({
        id: 'w-stress',
        accentHex: '#F86C0D',
        text: isEn
          ? `Stress: moderate at ${rate}% in ${scopeLabel} across ${formatEnDays(report.stressCount)}${highNoteEn} — manageable overall with a few busy days.`
          : `التوتر: متوسط في ${scopeLabel} بمتوسط ${rate}% خلال ${formatArDays(report.stressCount)}${highNoteAr}، مع بعض الأيام الضاغطة.`,
      });
    } else {
      items.push({
        id: 'w-stress',
        accentHex: '#F86C0D',
        text: isEn
          ? `Stress: low and calm at ${rate}% in ${scopeLabel} across ${formatEnDays(report.stressCount)} — a healthy pace.`
          : `التوتر: منخفض وهادئ في ${scopeLabel} بمتوسط ${rate}% خلال ${formatArDays(report.stressCount)}، وهو مؤشر مريح.`,
      });
    }
  }

  // Smart trend direction across the period when >= 4 stress days logged
  const loggedStressPoints = report.wellnessTrend.filter((p) => p.stress !== null);
  if (loggedStressPoints.length >= 4) {
    const mid = Math.floor(loggedStressPoints.length / 2);
    const firstHalf =
      loggedStressPoints.slice(0, mid).reduce((s, p) => s + (p.stress ?? 0), 0) / mid;
    const secondHalf =
      loggedStressPoints.slice(mid).reduce((s, p) => s + (p.stress ?? 0), 0) /
      (loggedStressPoints.length - mid);
    const diff = Math.round(secondHalf - firstHalf);
    if (diff >= 15) {
      items.push({
        id: 'w-trend-up',
        accentHex: '#FA757A',
        text: isEn
          ? 'Recent shift: stress climbed in the second half of logged days — consider slowing your pace.'
          : 'اتجاه الفترة: ارتفع التوتر قليلًا في النصف الثاني من الأيام المسجّلة؛ انتبه لتخفيف وتيرتك.',
      });
    } else if (diff <= -15) {
      items.push({
        id: 'w-trend-down',
        accentHex: '#76DDFF',
        text: isEn
          ? 'Recent shift: stress eased off noticeably in the second half of logged days.'
          : 'اتجاه الفترة: انخفض التوتر بشكل ملحوظ في النصف الثاني من الأيام المسجّلة مقارنة ببدايتها.',
      });
    }
  }

  // Cross-metric takeaway footnote
  let footnote: string | undefined;
  if (
    hasStress &&
    hasEnergy &&
    (report.stressAverageRate ?? 0) >= 65 &&
    (report.energyAverageRate ?? 100) < 50
  ) {
    footnote = isEn
      ? 'Pattern: high stress paired with low energy often signals accumulated fatigue — use rest days proactively.'
      : 'ملاحظة: ارتفاع التوتر مع انخفاض الطاقة يشير غالبًا لإرهاق متراكم؛ خصّص أيام راحة وخفّف الجدول.';
  } else if (
    hasStress &&
    hasMood &&
    (report.stressAverageRate ?? 100) < 40 &&
    (report.moodAverageRate ?? 0) >= 75
  ) {
    footnote = isEn
      ? 'Pattern: calm stress and steady mood reinforce each other — note what helped you keep this balance.'
      : 'ملاحظة: هدوء التوتر واستقرار المزاج يدعمان بعضهما جيدًا؛ حافظ على العادات التي ساعدتك على هذا التوازن.';
  } else {
    const maxCount = Math.max(report.moodCount, report.energyCount, report.stressCount);
    if (maxCount < 4) {
      footnote = isEn
        ? 'Early reading — based on the days logged so far in this period.'
        : 'قراءة أولية مبنية على الأيام المسجّلة حتى الآن وتزداد دقتها مع الاستمرار.';
    }
  }

  return { title, headline, items, footnote };
}

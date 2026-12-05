import type { LocaleCode } from '../types/user';
import { PASTEL_COLOR_LIST, type PastelColorToken } from './pastelPalette';

export type QuoteCategory = 'ayah' | 'habits' | 'faith' | 'resilience';

export interface DailyQuote {
  text: string;
  category: QuoteCategory;
  theme: string;
}

const QURAN_VERSES: string[] = [
  '﴿فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا﴾',
  '﴿وَمَا تَشَاءُونَ إِلَّا أَنْ يَشَاءَ اللَّهُ﴾',
  '﴿إِنَّ اللَّهَ عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ﴾',
  '﴿إِنَّ اللَّهَ بَالِغُ أَمْرِهِ قَدْ جَعَلَ اللَّهُ لِكُلِّ شَيْءٍ قَدْرًا﴾',
  '﴿وَلَا تَيْأَسُوا مِنْ رَوْحِ اللَّهِ ۖ إِنَّهُ لَا يَيْأَسُ مِنْ رَوْحِ اللَّهِ إِلَّا الْقَوْمُ الْكَافِرُونَ﴾',
  '﴿إِنَّ اللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا مَا بِأَنْفُسِهِمْ﴾',
  '﴿وَقَالَ رَبُّكُمُ ادْعُونِي أَسْتَجِبْ لَكُمْ﴾',
  '﴿إِنِّي لَا أُضِيعُ عَمَلَ عَمِلٍ مِنْكُمْ﴾'.replace('عَمِلٍ', 'عَامِلٍ'),
  '﴿يَا أَيُّهَا الَّذِينَ آمَنُوا اصْبِرُوا وَصَابِرُوا وَرَابِطُوا وَاتَّقُوا اللَّهَ لَعَلَّكُمْ تُفْلِحُونَ﴾',
  '﴿وَعَسَىٰ أَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ﴾',
  '﴿وَمَنْ يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ﴾',
  '﴿فَإِنِّي قَرِيبٌ ۖ أُجِيبُ دَعْوَةَ الدَّاعِ إِذَا دَعَانِ﴾',
  '﴿سَيَجْعَلُ اللَّهُ بَعْدَ عُسْرٍ يُسْرًا﴾',
  '﴿وَأَنْ لَيْسَ لِلْإِنْسَانِ إِلَّا مَا سَعَىٰ ۝ وَأَنَّ سَعْيَهُ سَوْفَ يُرَىٰ﴾',
];

const HABIT_AND_FOCUS_QUOTES: string[] = [
  'فالنجاح نتاج للعادات اليومية، وليس التحولات التي تحدث مرة واحدة في العمر.',
  'أحد أكثر المشاعر إشباعًا هو شعور تحقيق التقدم.',
  'لا تفوّت مرتين أبدًا.',
  'يجب أن تُرسّخ العادة قبل أن يمكن تحسينها.',
  'انشغل عن القلق بالاستغراق في العمل، فالعمل هو خير علاج للقلق.',
  'ليس علينا أن نتطلع إلى هدف يلوح لنا باهتًا على البعد، وإنما علينا أن ننجز ما بين أيدينا من عمل واضح بيّن.',
  'دعوا التفكير في الماضي، فليس هناك قوة يسعها أن تعيد الماضي.',
  'الإنسان يستطيع أن يبحث عن معنى حتى في المعاناة.',
  'امتلاك هدف ومعنى يمنح الإنسان قوة للاستمرار.',
  'لا تتحكم دائمًا في ظروفك، لكن تستطيع أن تختار موقفك منها.',
  'الرغبة الواضحة هي بداية الإنجاز.',
  'الإصرار يساعد على تجاوز العقبات.',
  'الفشل المؤقت ليس بالضرورة نهاية المحاولة.',
  'لا يكفي أن تتمنى النجاح؛ عليك أن تضع خطة وتسعى لتنفيذها.',
  'مقاومة الواقع باستمرار تستنزف طاقتك.',
  'الوعي بأفكارك يساعدك على عدم الانجراف خلفها.',
];

const RESILIENCE_QUOTES: string[] = [
  'لا تقِس نجاحك بالمسافة التي قطعتها، بل بالشجاعة التي احتجتها كي لا تتوقف.',
  'قد تتأخر الثمار، لكن ذلك لا يعني أن الجذور لا تنمو.',
  'لا تجعل يومًا سيئًا يقنعك بأن حياتك تسير في الاتجاه الخطأ.',
  'الطريق الذي يستحق الوصول غالبًا لا يكون الطريق الأسهل.',
  'ليس شرطًا أن ترى نتيجة كل خطوة، يكفي أن تعرف أنها تقرّبك من وجهتك.',
  'ستشكر نفسك يومًا لأنك لم تستسلم في الأيام التي لم يكن لديك فيها سوى الأمل.',
  'لا تخف من البداية البطيئة، بل خف من أن تقضي عمرك واقفًا في مكانك.',
  'النجاح ليس أن لا تسقط أبدًا، بل أن تتعلم كيف تنهض كلما سقطت.',
  'أحيانًا تكون أعظم إنجازاتك أنك استطعت أن تكمل رغم كل ما كان يدعوك للتوقف.',
  'لا تستهن بالخطوات الصغيرة؛ فالسنوات تصنع من الاستمرار ما لا تصنعه الحماسة المؤقتة.',
];

const FAITH_REFLECTIONS: string[] = [
  'إن الله إذا أراد شيئًا هيّأ أسبابه، ولو ظننت أن الطرق كلها مغلقة.',
  'قد لا تفهم الآن لماذا تأخرت بعض أمنياتك، لكن ثق أن عدم معرفتك بالحكمة لا يعني غيابها.',
  'اطمئن، ليس كل ما تأخر قد فات، وليس كل ما ابتعد قد انتهى.',
  'بين دعائك واستجابة الله تدبير لا تراه، ورحمة لا تعرف كيف تأتيك.',
  'لا تجعل ضيق اللحظة يجعلك تنسى سعة رحمة الله.',
  'أحيانًا يغلق الله بابًا كنت تظنه نجاتك، ثم يفتح لك بابًا لم يخطر ببالك.',
  'ما دام في قلبك دعاء، وفي يدك سعي، فلا تجعل اليأس يكون آخر اختياراتك.',
  'قد تتغير الطرق، وتتأخر المواعيد، لكن الله يعلم ما في قلبك وما يصلح لك.',
  'لا تستعجل الثمرة؛ فبعض الأرزاق تحتاج إلى وقت حتى تنضج.',
  'سيأتي يوم تنظر فيه إلى الطريق الذي أتعبك، وتدرك كم كنت قويًا لأنك لم تتوقف.',
  'افعل ما تستطيع، وادعُ بما تتمنى، واترك ما لا تستطيع لله.',
];

/**
 * Interleaves verses and quotes strictly so two Quranic verses never appear consecutively,
 * and two entries of the same category never appear back-to-back (including wrap-around).
 */
function buildInterleavedQuotes(): DailyQuote[] {
  const queues: Array<{ category: QuoteCategory; theme: string; items: string[] }> = [
    { category: 'ayah', theme: 'آية قرآنية', items: [...QURAN_VERSES] },
    { category: 'habits', theme: 'العادات والتركيز', items: [...HABIT_AND_FOCUS_QUOTES] },
    { category: 'faith', theme: 'سكينة ويقين', items: [...FAITH_REFLECTIONS] },
    { category: 'resilience', theme: 'المثابرة', items: [...RESILIENCE_QUOTES] },
  ];

  const result: DailyQuote[] = [];
  const totalCount = queues.reduce((sum, q) => sum + q.items.length, 0);
  let lastCategory: QuoteCategory | null = null;

  for (let step = 0; step < totalCount; step += 1) {
    // Pick the queue with the most remaining items whose category differs from the previous item
    const candidates = queues
      .filter((q) => q.items.length > 0 && q.category !== lastCategory)
      .sort((a, b) => b.items.length - a.items.length);

    const chosen = candidates[0] ?? queues.find((q) => q.items.length > 0);
    if (!chosen) break;

    const text = chosen.items.shift()!;
    result.push({
      text,
      category: chosen.category,
      theme: chosen.theme,
    });
    lastCategory = chosen.category;
  }

  return result;
}

const QURAN_VERSES_EN: string[] = [
  'Indeed, with hardship comes ease.',
  'And God is over all things competent.',
  'God does not change the condition of a people until they change what is in themselves.',
  'Call upon Me; I will respond to you.',
  'Whoever relies upon God — then He is sufficient for him.',
  'Indeed, I am near. I respond to the call of the supplicant.',
  'God will bring about, after hardship, ease.',
  'And that there is not for a person except that for which they strive.',
  'Perhaps you dislike a thing and it is good for you.',
  'Do not despair of the mercy of God.',
];

const HABIT_QUOTES_EN: string[] = [
  'Success is the product of daily habits, not once-in-a-lifetime transformations.',
  'One of the most satisfying feelings is the feeling of making progress.',
  'Never miss twice.',
  'A habit must be established before it can be improved.',
  'Trade worry for action; calm progress is the clearest remedy.',
  'Focus on what sits clearly before you today, not a distant blur.',
  'Clarity of intention is the quiet beginning of achievement.',
  'Consistency outperforms bursts of temporary motivation.',
  'You cannot always choose your circumstances, only your response.',
  'Awareness of your thoughts keeps you from drifting behind them.',
  'A temporary setback is not the end of the attempt.',
  'Having meaning gives you steady strength to continue.',
];

const RESILIENCE_QUOTES_EN: string[] = [
  'Do not measure success only by distance, but by the courage to keep going.',
  'Delayed fruit does not mean the roots have stopped growing.',
  'Never let one difficult day convince you your whole path is wrong.',
  'You do not need to see every outcome to trust the step in front of you.',
  'One day you will thank yourself for not quitting on quiet, hard days.',
  'Do not fear starting slowly; fear standing completely still.',
  'Small daily steps build over years what intensity never can.',
  'Sometimes the bravest achievement is simply continuing gently.',
  'Resilience is learning how to rise calmly whenever you stumble.',
  'The path worth reaching is rarely the easiest one.',
];

const FAITH_REFLECTIONS_EN: string[] = [
  'When something is meant for you, its doors open even where none seemed to exist.',
  'Not seeing the wisdom yet does not mean it is absent.',
  'Rest assured: not everything delayed has passed you by.',
  'Between your prayer and its answer lies quiet care you cannot yet see.',
  'Do not let a narrow moment make you forget vast mercy.',
  'Sometimes one door closes only to guide you toward a better one.',
  'As long as you carry hope and honest effort, despair is never final.',
  'Do what you can today, ask for good, and release the rest with peace.',
  'Do not rush the harvest; lasting good takes time to ripen.',
  'Trust the timing of your steady work.',
];

function buildInterleavedEnglishQuotes(): DailyQuote[] {
  const queues: Array<{ category: QuoteCategory; theme: string; items: string[] }> = [
    { category: 'ayah', theme: 'Verse', items: [...QURAN_VERSES_EN] },
    { category: 'habits', theme: 'Habits & Focus', items: [...HABIT_QUOTES_EN] },
    { category: 'faith', theme: 'Calm & Faith', items: [...FAITH_REFLECTIONS_EN] },
    { category: 'resilience', theme: 'Resilience', items: [...RESILIENCE_QUOTES_EN] },
  ];

  const result: DailyQuote[] = [];
  const totalCount = queues.reduce((sum, q) => sum + q.items.length, 0);
  let lastCategory: QuoteCategory | null = null;

  for (let step = 0; step < totalCount; step += 1) {
    const candidates = queues
      .filter((q) => q.items.length > 0 && q.category !== lastCategory)
      .sort((a, b) => b.items.length - a.items.length);

    const chosen = candidates[0] ?? queues.find((q) => q.items.length > 0);
    if (!chosen) break;

    result.push({
      text: chosen.items.shift()!,
      category: chosen.category,
      theme: chosen.theme,
    });
    lastCategory = chosen.category;
  }

  return result;
}

export const DAILY_QUOTES: DailyQuote[] = buildInterleavedQuotes();
export const DAILY_QUOTES_EN: DailyQuote[] = buildInterleavedEnglishQuotes();

function getUtcDayNumber(dateKey: string): number {
  const parts = dateKey.split('-').map(Number);
  const year = parts[0] || 2026;
  const month = (parts[1] || 1) - 1;
  const day = parts[2] || 1;
  return Math.floor(Date.UTC(year, month, day) / 86_400_000);
}

export function getDailyQuoteForDate(dateKey: string, locale: LocaleCode = 'ar'): DailyQuote {
  const pool = locale === 'en' ? DAILY_QUOTES_EN : DAILY_QUOTES;
  const dayNum = getUtcDayNumber(dateKey);
  const index = Math.abs(dayNum) % pool.length;
  return pool[index];
}

export function getDailyNameColorForDate(dateKey: string): PastelColorToken {
  const dayNum = getUtcDayNumber(dateKey);
  const index = Math.abs(dayNum) % PASTEL_COLOR_LIST.length;
  return PASTEL_COLOR_LIST[index];
}

export function getDailyQuoteColorForDate(dateKey: string): PastelColorToken {
  const dayNum = getUtcDayNumber(dateKey);
  // Offset by 4 (Pacific Punch / Berry / Grape rotation) so the quote gets a complementary vibrant hue each day
  const index = Math.abs(dayNum + 4) % PASTEL_COLOR_LIST.length;
  return PASTEL_COLOR_LIST[index];
}

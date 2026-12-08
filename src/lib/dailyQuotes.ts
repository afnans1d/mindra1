import type { LocaleCode } from '../types/user';
import { PASTEL_COLOR_LIST, type PastelColorToken } from './pastelPalette';

export type QuoteCategory = 'ayah' | 'habits' | 'faith' | 'resilience';

export interface DailyQuote {
  text: string;
  category: QuoteCategory;
  theme: string;
}

interface BilingualQuoteEntry {
  ar: string;
  en: string;
}

/**
 * Quranic verses with Arabic Uthmani script and clear, recognized English translations
 * of their tafsir meaning only (no extra reference labels or commentary blocks).
 */
const QURAN_VERSES: BilingualQuoteEntry[] = [
  {
    ar: '﴿فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا﴾',
    en: 'So, surely with hardship comes ease. Surely with that hardship comes more ease.',
  },
  {
    ar: '﴿وَمَا تَشَاءُونَ إِلَّا أَنْ يَشَاءَ اللَّهُ﴾',
    en: 'Yet you cannot will unless Allah wills.',
  },
  {
    ar: '﴿إِنَّ اللَّهَ عَلَىٰ كُلِّ شَيْءٍ قَدِيرٌ﴾',
    en: 'Indeed, Allah is Most Capable of everything.',
  },
  {
    ar: '﴿إِنَّ اللَّهَ بَالِغُ أَمْرِهِ قَدْ جَعَلَ اللَّهُ لِكُلِّ شَيْءٍ قَدْرًا﴾',
    en: 'Certainly, Allah achieves His will. He has already set a destined measure for everything.',
  },
  {
    ar: '﴿وَلَا تَيْأَسُوا مِنْ رَوْحِ اللَّهِ ۖ إِنَّهُ لَا يَيْأَسُ مِنْ رَوْحِ اللَّهِ إِلَّا الْقَوْمُ الْكَافِرُونَ﴾',
    en: 'And never give up hope in Allah’s soothing mercy; truly, none despair of Allah’s mercy except those who disbelieve.',
  },
  {
    ar: '﴿إِنَّ اللَّهَ لَا يُغَيِّرُ مَا بِقَوْمٍ حَتَّىٰ يُغَيِّرُوا مَا بِأَنْفُسِهِمْ﴾',
    en: 'Indeed, Allah will not change the condition of a people until they change what is within themselves.',
  },
  {
    ar: '﴿وَقَالَ رَبُّكُمُ ادْعُونِي أَسْتَجِبْ لَكُمْ﴾',
    en: 'Your Lord has proclaimed, “Call upon Me, and I will respond to you.”',
  },
  {
    ar: '﴿إِنِّي لَا أُضِيعُ عَمَلَ عَامِلٍ مِنْكُمْ﴾',
    en: 'Never will I allow the good deed of any one of you to go to waste.',
  },
  {
    ar: '﴿يَا أَيُّهَا الَّذِينَ آمَنُوا اصْبِرُوا وَصَابِرُوا وَرَابِطُوا وَاتَّقُوا اللَّهَ لَعَلَّكُمْ تُفْلِحُونَ﴾',
    en: 'O believers, persevere, stand firm, remain steadfast, and be mindful of Allah, so you may truly succeed.',
  },
  {
    ar: '﴿وَعَسَىٰ أَنْ تَكْرَهُوا شَيْئًا وَهُوَ خَيْرٌ لَكُمْ﴾',
    en: 'Perhaps you dislike something which is truly good for you.',
  },
  {
    ar: '﴿وَمَنْ يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ﴾',
    en: 'And whoever puts their trust in Allah, He alone is sufficient for them.',
  },
  {
    ar: '﴿فَإِنِّي قَرِيبٌ ۖ أُجِيبُ دَعْوَةَ الدَّاعِ إِذَا دَعَانِ﴾',
    en: 'Indeed, I am near. I respond to the prayer of the caller whenever they call upon Me.',
  },
  {
    ar: '﴿سَيَجْعَلُ اللَّهُ بَعْدَ عُسْرٍ يُسْرًا﴾',
    en: 'Allah will soon bring about ease after hardship.',
  },
  {
    ar: '﴿وَأَنْ لَيْسَ لِلْإِنْسَانِ إِلَّا مَا سَعَىٰ ۝ وَأَنَّ سَعْيَهُ سَوْفَ يُرَىٰ﴾',
    en: 'And that each person will only have what they strive for, and that their striving will surely be seen.',
  },
];

const HABIT_AND_FOCUS_QUOTES: BilingualQuoteEntry[] = [
  {
    ar: 'فالنجاح نتاج للعادات اليومية، وليس التحولات التي تحدث مرة واحدة في العمر.',
    en: 'Success is the product of daily habits—not once-in-a-lifetime transformations.',
  },
  {
    ar: 'أحد أكثر المشاعر إشباعًا هو شعور تحقيق التقدم.',
    en: 'One of the most deeply satisfying feelings is knowing you are making progress.',
  },
  {
    ar: 'لا تفوّت مرتين أبدًا.',
    en: 'Never miss twice.',
  },
  {
    ar: 'يجب أن تُرسّخ العادة قبل أن يمكن تحسينها.',
    en: 'A habit must be established before it can be perfected.',
  },
  {
    ar: 'انشغل عن القلق بالاستغراق في العمل، فالعمل هو خير علاج للقلق.',
    en: 'Quiet your worry through purposeful work; meaningful action is the surest antidote to anxiety.',
  },
  {
    ar: 'ليس علينا أن نتطلع إلى هدف يلوح لنا باهتًا على البعد، وإنما علينا أن ننجز ما بين أيدينا من عمل واضح بيّن.',
    en: 'Our main task is not to gaze at what lies dimly at a distance, but to do what lies clearly at hand.',
  },
  {
    ar: 'دعوا التفكير في الماضي، فليس هناك قوة يسعها أن تعيد الماضي.',
    en: 'Release your grip on the past; no force on earth can rewrite yesterday.',
  },
  {
    ar: 'الإنسان يستطيع أن يبحث عن معنى حتى في المعاناة.',
    en: 'Even in the heart of hardship, a person can still discover meaning.',
  },
  {
    ar: 'امتلاك هدف ومعنى يمنح الإنسان قوة للاستمرار.',
    en: 'A clear sense of purpose gives you the quiet strength to keep going.',
  },
  {
    ar: 'لا تتحكم دائمًا في ظروفك، لكن تستطيع أن تختار موقفك منها.',
    en: 'You cannot always control your circumstances, but you can always choose your response.',
  },
  {
    ar: 'الرغبة الواضحة هي بداية الإنجاز.',
    en: 'A clear intention is the starting point of every achievement.',
  },
  {
    ar: 'الإصرار يساعد على تجاوز العقبات.',
    en: 'Steady persistence turns obstacles into stepping stones.',
  },
  {
    ar: 'الفشل المؤقت ليس بالضرورة نهاية المحاولة.',
    en: 'A temporary setback is never a final defeat.',
  },
  {
    ar: 'لا يكفي أن تتمنى النجاح؛ عليك أن تضع خطة وتسعى لتنفيذها.',
    en: 'Wishing for success is not enough; shape a clear plan and follow it with action.',
  },
  {
    ar: 'مقاومة الواقع باستمرار تستنزف طاقتك.',
    en: 'Constantly fighting what already is only drains your energy.',
  },
  {
    ar: 'الوعي بأفكارك يساعدك على عدم الانجراف خلفها.',
    en: 'Noticing your thoughts with awareness keeps you from being swept away by them.',
  },
];

const RESILIENCE_QUOTES: BilingualQuoteEntry[] = [
  {
    ar: 'لا تقِس نجاحك بالمسافة التي قطعتها، بل بالشجاعة التي احتجتها كي لا تتوقف.',
    en: 'Measure your progress not only by how far you have come, but by the courage it took not to stop.',
  },
  {
    ar: 'قد تتأخر الثمار، لكن ذلك لا يعني أن الجذور لا تنمو.',
    en: 'A delayed harvest does not mean the roots have stopped growing.',
  },
  {
    ar: 'لا تجعل يومًا سيئًا يقنعك بأن حياتك تسير في الاتجاه الخطأ.',
    en: 'Never let a single hard day convince you that your whole life is heading the wrong way.',
  },
  {
    ar: 'الطريق الذي يستحق الوصول غالبًا لا يكون الطريق الأسهل.',
    en: 'The destination worth reaching rarely lies at the end of an easy road.',
  },
  {
    ar: 'ليس شرطًا أن ترى نتيجة كل خطوة، يكفي أن تعرف أنها تقرّبك من وجهتك.',
    en: 'You do not need to see the result of every step—only trust that it brings you closer.',
  },
  {
    ar: 'ستشكر نفسك يومًا لأنك لم تستسلم في الأيام التي لم يكن لديك فيها سوى الأمل.',
    en: 'One day you will thank yourself for holding on through the days when hope was all you had.',
  },
  {
    ar: 'لا تخف من البداية البطيئة، بل خف من أن تقضي عمرك واقفًا في مكانك.',
    en: 'Do not fear starting slowly; fear standing still for a lifetime.',
  },
  {
    ar: 'النجاح ليس أن لا تسقط أبدًا، بل أن تتعلم كيف تنهض كلما سقطت.',
    en: 'True success is not never falling—it is learning to rise with grace every time you do.',
  },
  {
    ar: 'أحيانًا تكون أعظم إنجازاتك أنك استطعت أن تكمل رغم كل ما كان يدعوك للتوقف.',
    en: 'Sometimes your greatest triumph is simply choosing to keep going when everything urges you to quit.',
  },
  {
    ar: 'لا تستهن بالخطوات الصغيرة؛ فالسنوات تصنع من الاستمرار ما لا تصنعه الحماسة المؤقتة.',
    en: 'Never underestimate small steps; over the years, quiet consistency achieves what fleeting enthusiasm never can.',
  },
];

const FAITH_REFLECTIONS: BilingualQuoteEntry[] = [
  {
    ar: 'إن الله إذا أراد شيئًا هيّأ أسبابه، ولو ظننت أن الطرق كلها مغلقة.',
    en: 'When God wills something for you, He prepares its path—even when every door seems closed.',
  },
  {
    ar: 'قد لا تفهم الآن لماذا تأخرت بعض أمنياتك، لكن ثق أن عدم معرفتك بالحكمة لا يعني غيابها.',
    en: 'You may not yet understand why certain hopes are delayed, but unseen wisdom is never absent wisdom.',
  },
  {
    ar: 'اطمئن، ليس كل ما تأخر قد فات، وليس كل ما ابتعد قد انتهى.',
    en: 'Take heart: what is delayed is not denied, and what has drifted away is not necessarily over.',
  },
  {
    ar: 'بين دعائك واستجابة الله تدبير لا تراه، ورحمة لا تعرف كيف تأتيك.',
    en: 'Between your prayer and its answer unfolds an unseen arrangement and a mercy greater than you can imagine.',
  },
  {
    ar: 'لا تجعل ضيق اللحظة يجعلك تنسى سعة رحمة الله.',
    en: 'Never let the narrowness of a single moment make you forget the vastness of God’s mercy.',
  },
  {
    ar: 'أحيانًا يغلق الله بابًا كنت تظنه نجاتك، ثم يفتح لك بابًا لم يخطر ببالك.',
    en: 'Sometimes God closes a door you thought was your lifeline, only to open one you never dared to imagine.',
  },
  {
    ar: 'ما دام في قلبك دعاء، وفي يدك سعي، فلا تجعل اليأس يكون آخر اختياراتك.',
    en: 'As long as there is prayer in your heart and effort in your hands, despair need never have the final word.',
  },
  {
    ar: 'قد تتغير الطرق، وتتأخر المواعيد، لكن الله يعلم ما في قلبك وما يصلح لك.',
    en: 'Paths may shift and timelines may stretch, yet God knows what rests in your heart and what is truly best for you.',
  },
  {
    ar: 'لا تستعجل الثمرة؛ فبعض الأرزاق تحتاج إلى وقت حتى تنضج.',
    en: 'Do not rush the bloom; the finest blessings take time to ripen.',
  },
  {
    ar: 'سيأتي يوم تنظر فيه إلى الطريق الذي أتعبك، وتدرك كم كنت قويًا لأنك لم تتوقف.',
    en: 'A day will come when you look back on the road that once exhausted you and marvel at the strength that kept you moving.',
  },
  {
    ar: 'افعل ما تستطيع، وادعُ بما تتمنى، واترك ما لا تستطيع لله.',
    en: 'Do what lies within your strength, pray for what you hope for, and entrust the rest to God.',
  },
];

interface InterleavedBilingualItem {
  category: QuoteCategory;
  themeAr: string;
  themeEn: string;
  entry: BilingualQuoteEntry;
}

/**
 * Interleaves verses and quotes strictly so two Quranic verses never appear consecutively,
 * and two entries of the same category never appear back-to-back (including wrap-around).
 * Both Arabic and English pools share the exact same sequence so switching language keeps
 * the matching quote or verse for that date.
 */
function buildInterleavedBilingualPool(): InterleavedBilingualItem[] {
  const queues: Array<{
    category: QuoteCategory;
    themeAr: string;
    themeEn: string;
    items: BilingualQuoteEntry[];
  }> = [
    { category: 'ayah', themeAr: 'آية قرآنية', themeEn: 'Verse', items: [...QURAN_VERSES] },
    {
      category: 'habits',
      themeAr: 'العادات والتركيز',
      themeEn: 'Habits & Focus',
      items: [...HABIT_AND_FOCUS_QUOTES],
    },
    {
      category: 'faith',
      themeAr: 'سكينة ويقين',
      themeEn: 'Calm & Faith',
      items: [...FAITH_REFLECTIONS],
    },
    {
      category: 'resilience',
      themeAr: 'المثابرة',
      themeEn: 'Resilience',
      items: [...RESILIENCE_QUOTES],
    },
  ];

  const result: InterleavedBilingualItem[] = [];
  const totalCount = queues.reduce((sum, q) => sum + q.items.length, 0);
  let lastCategory: QuoteCategory | null = null;

  for (let step = 0; step < totalCount; step += 1) {
    const candidates = queues
      .filter((q) => q.items.length > 0 && q.category !== lastCategory)
      .sort((a, b) => b.items.length - a.items.length);

    const chosen = candidates[0] ?? queues.find((q) => q.items.length > 0);
    if (!chosen) break;

    const entry = chosen.items.shift()!;
    result.push({
      category: chosen.category,
      themeAr: chosen.themeAr,
      themeEn: chosen.themeEn,
      entry,
    });
    lastCategory = chosen.category;
  }

  return result;
}

const INTERLEAVED_POOL = buildInterleavedBilingualPool();

export const DAILY_QUOTES: DailyQuote[] = INTERLEAVED_POOL.map((item) => ({
  text: item.entry.ar,
  category: item.category,
  theme: item.themeAr,
}));

export const DAILY_QUOTES_EN: DailyQuote[] = INTERLEAVED_POOL.map((item) => ({
  text: item.entry.en,
  category: item.category,
  theme: item.themeEn,
}));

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

export interface DailyQuoteColorToken {
  swatchHex: string;
  quoteBgLight: string;
  quoteTextLight: string;
  quoteBgDark: string;
  quoteTextDark: string;
}

/**
 * Curated 6-color daily rotating palette for the Dashboard daily quote pill.
 * Rotates automatically once every calendar day.
 */
export const DAILY_QUOTE_COLORS: DailyQuoteColorToken[] = [
  {
    swatchHex: '#F48282',
    quoteBgLight: '#F48282',
    quoteTextLight: '#3D0E12',
    quoteBgDark: '#F48282',
    quoteTextDark: '#3D0E12',
  },
  {
    swatchHex: '#FFAC9E',
    quoteBgLight: '#FFAC9E',
    quoteTextLight: '#4A1811',
    quoteBgDark: '#FFAC9E',
    quoteTextDark: '#4A1811',
  },
  {
    swatchHex: '#FF9B5A',
    quoteBgLight: '#FF9B5A',
    quoteTextLight: '#3D1A04',
    quoteBgDark: '#FF9B5A',
    quoteTextDark: '#3D1A04',
  },
  {
    swatchHex: '#FCD17E',
    quoteBgLight: '#FCD17E',
    quoteTextLight: '#3F2A02',
    quoteBgDark: '#FCD17E',
    quoteTextDark: '#3F2A02',
  },
  {
    swatchHex: '#C7CC7D',
    quoteBgLight: '#C7CC7D',
    quoteTextLight: '#292E09',
    quoteBgDark: '#C7CC7D',
    quoteTextDark: '#292E09',
  },
  {
    swatchHex: '#B6D2F4',
    quoteBgLight: '#B6D2F4',
    quoteTextLight: '#122B4A',
    quoteBgDark: '#B6D2F4',
    quoteTextDark: '#122B4A',
  },
];

export function getDailyQuoteColorForDate(dateKey: string): DailyQuoteColorToken {
  const dayNum = getUtcDayNumber(dateKey);
  const index = Math.abs(dayNum) % DAILY_QUOTE_COLORS.length;
  return DAILY_QUOTE_COLORS[index];
}

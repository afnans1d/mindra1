import type { LocaleCode } from '../types/user';

export interface Dictionary {
  appName: string;
  tagline: string;
  nav: {
    dashboard: string;
    month: string;
    habits: string;
    journal: string;
    stats: string;
    settings: string;
  };
  common: {
    save: string;
    saving: string;
    saved: string;
    cancel: string;
    delete: string;
    edit: string;
    add: string;
    close: string;
    confirm: string;
    retry: string;
    search: string;
    loading: string;
    offline: string;
    noData: string;
  };
}

const arDictionary: Dictionary = {
  appName: 'MINDRA',
  tagline: 'مساحتك الشخصية الهادئة للعادات والتخطيط واليوميات',
  nav: {
    dashboard: 'الرئيسية',
    month: 'الشهر',
    habits: 'العادات',
    journal: 'اليوميات',
    stats: 'الإحصائيات',
    settings: 'الإعدادات',
  },
  common: {
    save: 'حفظ',
    saving: 'جارٍ الحفظ...',
    saved: 'تم الحفظ',
    cancel: 'إلغاء',
    delete: 'حذف',
    edit: 'تعديل',
    add: 'إضافة',
    close: 'إغلاق',
    confirm: 'تأكيد',
    retry: 'إعادة المحاولة',
    search: 'بحث',
    loading: 'جارٍ التحميل...',
    offline: 'غير متصل بالإنترنت',
    noData: 'لا توجد بيانات كافية',
  },
};

const enDictionary: Dictionary = {
  appName: 'MINDRA',
  tagline: 'Your calm daily space for habits, planning, and reflection',
  nav: {
    dashboard: 'Today',
    month: 'Month',
    habits: 'Habits',
    journal: 'Journal',
    stats: 'Stats',
    settings: 'Settings',
  },
  common: {
    save: 'Save',
    saving: 'Saving...',
    saved: 'Saved',
    cancel: 'Cancel',
    delete: 'Delete',
    edit: 'Edit',
    add: 'Add',
    close: 'Close',
    confirm: 'Confirm',
    retry: 'Retry',
    search: 'Search',
    loading: 'Loading...',
    offline: 'Offline',
    noData: 'Not enough data',
  },
};

export function getDictionary(locale: LocaleCode = 'ar'): Dictionary {
  return locale === 'en' ? enDictionary : arDictionary;
}

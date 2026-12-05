import React from 'react';
import {
  BarChart2,
  CloudOff,
  FileEdit,
  Layers,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../hooks/useAuth';
import type { SyncStatus } from '../../types/user';
import { AppFooter } from '../common/AppFooter';
import { MINDRA_LOGO_SRC, MindraWordmark } from '../common/MindraWordmark';

export type AppRouteKey = 'dashboard' | 'stats' | 'journal' | 'habits' | 'settings';

interface AppShellProps {
  activeRoute: AppRouteKey;
  onNavigate: (route: AppRouteKey) => void;
  syncStatus: SyncStatus;
  onRetrySync?: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  key: AppRouteKey;
  labelAr: string;
  labelEn: string;
  icon?: React.ComponentType<{ className?: string }>;
  useBrandLogo?: boolean;
}> = [
  {
    key: 'dashboard',
    labelAr: 'الرئيسية',
    labelEn: 'Home',
    useBrandLogo: true,
  },
  {
    key: 'stats',
    labelAr: 'الإحصائيات',
    labelEn: 'Stats',
    icon: BarChart2,
  },
  {
    key: 'journal',
    labelAr: 'الملاحظات',
    labelEn: 'Journal',
    icon: FileEdit,
  },
  {
    key: 'habits',
    labelAr: 'العادات',
    labelEn: 'Habits',
    icon: Layers,
  },
  {
    key: 'settings',
    labelAr: 'الإعدادات',
    labelEn: 'Settings',
    icon: Settings,
  },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeRoute,
  onNavigate,
  syncStatus,
  onRetrySync,
  children,
}) => {
  const { profile, savePreferences } = useAuth();
  const { theme, palette, toggleTheme } = useTheme();
  const { locale, setLocale, t } = useLocale();
  const isDark = theme === 'dark';
  const isSyncing = syncStatus.status === 'syncing';

  const handleToggleTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    toggleTheme();
    if (profile) {
      void savePreferences({
        ...profile.preferences,
        theme: nextTheme,
      });
    }
  };

  const handleToggleLocale = () => {
    const nextLocale = locale === 'ar' ? 'en' : 'ar';
    setLocale(nextLocale);
    if (profile) {
      void savePreferences({
        ...profile.preferences,
        locale: nextLocale,
      });
    }
  };

  const renderNavIcon = (
    item: (typeof NAV_ITEMS)[number],
    sizeClass: string,
    active: boolean
  ) => {
    if (item.useBrandLogo) {
      return (
        <span
          className={`inline-flex items-center justify-center shrink-0 h-[24px] w-[24px] transition-transform ${
            active ? 'scale-[1.08]' : 'opacity-80'
          }`}
        >
          <img
            src={MINDRA_LOGO_SRC}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="h-full w-full object-contain mindra-logo-img"
          />
        </span>
      );
    }
    const Icon = item.icon!;
    return (
      <span
        className={`inline-flex items-center justify-center transition-transform ${
          active ? 'scale-[1.06]' : ''
        }`}
      >
        <Icon className={sizeClass} />
      </span>
    );
  };

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip text-[var(--text-primary)] flex flex-col">
      {/* Desktop Top Floating Liquid Glass Bar (Mac & iPad Landscape) */}
      <header className="hidden lg:block sticky top-0 z-30 pt-4 pb-2 px-6 lg:px-8">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            aria-label="MINDRA"
            className="flex items-center px-1 py-1 hover:opacity-85 transition-opacity shrink-0 active:scale-95"
          >
            <MindraWordmark size="sm" />
          </button>

          <nav
            aria-label={t('التنقل الرئيسي', 'Main navigation')}
            className="ios-glass-floating flex items-center gap-1.5 rounded-full px-2.5 py-1.5"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeRoute === item.key;
              const label = t(item.labelAr, item.labelEn);
              const activeThemeColor = isDark ? palette.dark.accent : palette.light.accent;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  aria-label={label}
                  title={label}
                  aria-current={active ? 'page' : undefined}
                  style={active ? { color: activeThemeColor } : undefined}
                  className={`inline-flex h-10 w-11 items-center justify-center transition-all shrink-0 active:scale-[0.94] ${
                    active
                      ? 'opacity-100'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-80 hover:opacity-100'
                  }`}
                >
                  {renderNavIcon(item, 'h-[20px] w-[20px] shrink-0', active)}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {syncStatus.status !== 'synced' && (
              <button
                type="button"
                onClick={onRetrySync}
                title={
                  syncStatus.status === 'offline'
                    ? t('غير متصل', 'Offline')
                    : isSyncing
                      ? t('جارٍ المزامنة...', 'Syncing...')
                      : t('إعادة المزامنة', 'Retry sync')
                }
                className="ios-glass inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs text-[var(--text-secondary)] whitespace-nowrap"
              >
                {syncStatus.status === 'offline' ? (
                  <CloudOff className="h-3.5 w-3.5 text-[var(--status-warning)]" />
                ) : (
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                  />
                )}
                <span>
                  {syncStatus.status === 'offline'
                    ? t('غير متصل', 'Offline')
                    : isSyncing
                      ? t('مزامنة...', 'Syncing...')
                      : `${syncStatus.pendingCount}`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleLocale}
              aria-label={t('Switch to English', 'التبديل إلى العربية')}
              title={t('Switch to English', 'التبديل إلى العربية')}
              className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-[11px] font-extrabold tracking-tight text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
            >
              {locale === 'ar' ? 'EN' : 'ع'}
            </button>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={
                isDark
                  ? t('التبديل للوضع الفاتح', 'Switch to light mode')
                  : t('التبديل للوضع الداكن', 'Switch to dark mode')
              }
              className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile, Fold & iPad Portrait Clean Floating Glass Header */}
      <header className="lg:hidden px-safe pt-safe pb-1.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          aria-label="MINDRA"
          className="flex items-center px-1 py-1 hover:opacity-85 transition-opacity active:scale-95"
        >
          <MindraWordmark size="md" />
        </button>

        <div className="flex items-center gap-2">
          {syncStatus.status === 'offline' && (
            <span className="ios-glass flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--status-warning)]">
              <CloudOff className="h-3.5 w-3.5" />
            </span>
          )}
          <button
            type="button"
            onClick={handleToggleLocale}
            aria-label={t('Switch to English', 'التبديل إلى العربية')}
            title={t('Switch to English', 'التبديل إلى العربية')}
            className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-xs font-extrabold tracking-tight text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
          >
            {locale === 'ar' ? 'EN' : 'ع'}
          </button>
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={
              isDark
                ? t('التبديل للوضع الفاتح', 'Switch to light mode')
                : t('التبديل للوضع الداكن', 'Switch to dark mode')
            }
            className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-[var(--accent-primary)] hover:scale-105 active:scale-95 transition-transform"
          >
            {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col w-full max-w-7xl mx-auto px-safe py-3 sm:py-6 pb-mobile-nav-clearance min-w-0">
        <div className="flex-1 min-w-0">{children}</div>
        <AppFooter className="mt-8 pt-2 pb-1" />
      </main>

      {/* Mobile, Fold & iPad Portrait Floating iOS Liquid Glass Dock (Icons Only) */}
      <nav
        aria-label={t('شريط التنقل السفلي', 'Bottom navigation')}
        className="lg:hidden fixed bottom-dock-safe inset-x-3 sm:inset-x-4 mx-auto max-w-[calc(100vw-1.5rem)] sm:max-w-[360px] md:max-w-[400px] z-40 rounded-full ios-glass-floating px-2.5 py-1.5"
      >
        <div className="grid grid-cols-5 items-center w-full gap-1">
          {NAV_ITEMS.map((item) => {
            const active = activeRoute === item.key;
            const label = t(item.labelAr, item.labelEn);
            const activeThemeColor = isDark ? palette.dark.accent : palette.light.accent;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                aria-label={label}
                title={label}
                aria-current={active ? 'page' : undefined}
                style={active ? { color: activeThemeColor } : undefined}
                className={`flex items-center justify-center min-h-[46px] px-1 py-1 transition-all active:scale-95 ${
                  active
                    ? 'opacity-100'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-80 hover:opacity-100'
                }`}
              >
                {renderNavIcon(item, 'h-[21px] w-[21px]', active)}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

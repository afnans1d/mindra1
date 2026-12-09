import React from 'react';
import {
  BarChart2,
  CalendarDays,
  CloudOff,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../hooks/useAuth';
import type { SyncStatus } from '../../types/user';
import { AppFooter } from '../common/AppFooter';
import { MindraWordmark } from '../common/MindraWordmark';

export type AppRouteKey = 'dashboard' | 'stats' | 'calendar' | 'settings' | 'admin';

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
    key: 'calendar',
    labelAr: 'التقويم',
    labelEn: 'Calendar',
    icon: CalendarDays,
  },
  {
    key: 'settings',
    labelAr: 'الإعدادات',
    labelEn: 'Settings',
    icon: Settings,
  },
];

const ADMIN_NAV_ITEM: (typeof NAV_ITEMS)[number] = {
  key: 'admin',
  labelAr: 'الإدارة',
  labelEn: 'Admin',
  icon: ShieldCheck,
};

export const AppShell: React.FC<AppShellProps> = ({
  activeRoute,
  onNavigate,
  syncStatus,
  onRetrySync,
  children,
}) => {
  const { profile, isAdmin, canAccessAppData, savePreferences, logout } = useAuth();
  const { theme, palette, toggleTheme } = useTheme();
  const { locale, setLocale, t } = useLocale();
  const isDark = theme === 'dark';
  const isSyncing = syncStatus.status === 'syncing';

  const visibleNavItems = canAccessAppData
    ? isAdmin
      ? [...NAV_ITEMS, ADMIN_NAV_ITEM]
      : NAV_ITEMS
    : isAdmin
      ? [ADMIN_NAV_ITEM]
      : [];

  const homeRoute: AppRouteKey = canAccessAppData ? 'dashboard' : 'admin';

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
          className={`inline-flex items-center justify-center shrink-0 transition-transform ${
            active ? 'scale-[1.08]' : 'opacity-75'
          }`}
        >
          <MindraWordmark
            quoteMotion="none"
            className="h-[17px] text-current"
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
            onClick={() => onNavigate(homeRoute)}
            aria-label="MINDRA"
            className="flex items-center px-1 py-1 hover:opacity-85 transition-opacity shrink-0 active:scale-95"
          >
            <MindraWordmark size="sm" quoteMotion={isSyncing ? 'fast' : 'none'} />
          </button>

          {visibleNavItems.length > 0 && (
            <nav
              aria-label={t('التنقل الرئيسي', 'Main navigation')}
              className="ios-glass-floating flex items-center gap-1.5 rounded-full px-2.5 py-1.5"
            >
              {visibleNavItems.map((item) => {
                const active = activeRoute === item.key;
                const label = t(item.labelAr, item.labelEn);
                const activeThemeColor = isDark ? palette.dark.accent : palette.light.accent;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-tour={`nav-${item.key}`}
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
          )}

          <div className="flex items-center gap-2 shrink-0">
            {canAccessAppData && syncStatus.status !== 'synced' && (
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

            {!canAccessAppData && (
              <button
                type="button"
                onClick={() => void logout()}
                aria-label={t('تسجيل الخروج', 'Sign out')}
                title={t('تسجيل الخروج', 'Sign out')}
                className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:scale-105 active:scale-95 transition-transform"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile, Fold & iPad Portrait Clean Floating Glass Header */}
      <header className="lg:hidden px-safe pt-safe pb-1.5 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate(homeRoute)}
          aria-label="MINDRA"
          className="flex items-center px-1 py-1 hover:opacity-85 transition-opacity active:scale-95"
        >
          <MindraWordmark size="md" quoteMotion={isSyncing ? 'fast' : 'none'} />
        </button>

        <div className="flex items-center gap-2">
          {canAccessAppData && syncStatus.status === 'offline' && (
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
          {!canAccessAppData && (
            <button
              type="button"
              onClick={() => void logout()}
              aria-label={t('تسجيل الخروج', 'Sign out')}
              title={t('تسجيل الخروج', 'Sign out')}
              className="ios-glass-floating flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:scale-105 active:scale-95 transition-transform"
            >
              <LogOut className="h-5 w-5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 flex flex-col w-full max-w-7xl mx-auto px-safe py-3 sm:py-6 min-w-0 ${
          visibleNavItems.length > 1 ? 'pb-mobile-nav-clearance' : 'pb-8'
        }`}
      >
        <div className="flex-1 min-w-0">{children}</div>
        {(activeRoute === 'settings' || activeRoute === 'admin') && (
          <AppFooter className="mt-8 pt-2 pb-1" />
        )}
      </main>

      {/* Mobile, Fold & iPad Portrait Floating iOS Liquid Glass Dock (Icons Only) */}
      {visibleNavItems.length > 1 && (
        <nav
          aria-label={t('شريط التنقل السفلي', 'Bottom navigation')}
          className={`lg:hidden fixed bottom-dock-safe inset-x-3 sm:inset-x-4 mx-auto z-40 rounded-full ios-glass-floating px-2.5 py-1.5 ${
            visibleNavItems.length === 5
              ? 'max-w-[calc(100vw-1.5rem)] sm:max-w-[360px] md:max-w-[400px]'
              : 'max-w-[calc(100vw-1.5rem)] sm:max-w-[310px] md:max-w-[340px]'
          }`}
        >
          <div
            className={`grid items-center w-full gap-1 ${
              visibleNavItems.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
            }`}
          >
            {visibleNavItems.map((item) => {
              const active = activeRoute === item.key;
              const label = t(item.labelAr, item.labelEn);
              const activeThemeColor = isDark ? palette.dark.accent : palette.light.accent;
              return (
                <button
                  key={item.key}
                  type="button"
                  data-tour={`nav-${item.key}`}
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
      )}
    </div>
  );
};

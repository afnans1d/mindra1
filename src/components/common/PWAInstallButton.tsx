import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { t } = useLocale();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <p className="text-xs text-[var(--status-success)]">
        {t(
          'التطبيق مثبّت ويعمل بوضع الشاشة المستقلة.',
          'App is installed and running in standalone mode.'
        )}
      </p>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="touch-target inline-flex items-center gap-2 rounded-full mindra-gradient-bg px-5 py-2.5 text-sm font-bold hover:opacity-90 transition-opacity"
      >
        <Download className="h-4 w-4" />
        <span>{t('تثبيت MINDRA على الجهاز', 'Install MINDRA on device')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="touch-target inline-flex items-center gap-2 rounded-full ios-glass-subtle px-5 py-2.5 text-sm font-bold text-[var(--text-primary)] hover:opacity-90 transition-opacity"
        >
          <Share className="h-4 w-4" />
          <span>{t('طريقة التثبيت على iPhone / iPad', 'How to install on iPhone / iPad')}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full sm:max-w-sm rounded-t-[2rem] sm:rounded-[2rem] ios-glass-floating p-6 pb-safe">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                  {t('تثبيت MINDRA على iOS', 'Install MINDRA on iOS')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={t('إغلاق', 'Close')}
                  className="touch-target flex items-center justify-center rounded-full ios-glass-subtle text-[var(--text-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-[var(--text-secondary)] list-decimal list-inside mb-5 leading-relaxed">
                <li>
                  {t(
                    'اضغط على زر المشاركة (Share) في شريط Safari.',
                    'Tap the Share button in the Safari bar.'
                  )}
                </li>
                <li>
                  {t(
                    'مرّر للأسفل واختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).',
                    'Scroll down and tap "Add to Home Screen".'
                  )}
                </li>
                <li>
                  {t(
                    'اضغط «إضافة» ليظهر MINDRA كتطبيق مستقل.',
                    'Tap "Add" to launch MINDRA as a standalone app.'
                  )}
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-full mindra-gradient-bg py-2.5 text-sm font-bold"
              >
                {t('فهمت', 'Got it')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <p className="text-xs text-[var(--text-muted)]">
      {t(
        'يمكنك تثبيت التطبيق على الشاشة الرئيسية من قائمة المتصفح («تثبيت التطبيق» أو «إضافة للشاشة الرئيسية»).',
        'You can install MINDRA from your browser menu ("Install App" or "Add to Home Screen").'
      )}
    </p>
  );
};

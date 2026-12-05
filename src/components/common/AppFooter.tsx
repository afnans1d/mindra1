import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';

interface AppFooterProps {
  className?: string;
}

export const AppFooter: React.FC<AppFooterProps> = ({ className = '' }) => {
  const { locale } = useLocale();
  const year = new Date().getFullYear();

  return (
    <footer
      className={`w-full text-center text-[11px] font-medium text-[var(--text-muted)] opacity-75 select-none leading-relaxed ${className}`}
    >
      {locale === 'ar' ? (
        <p>
          © {year} MINDRA · تطوير{' '}
          <span dir="ltr" className="inline-block">
            Afnan Al Mutairi
          </span>
        </p>
      ) : (
        <p>© {year} MINDRA · Developed by Afnan Al Mutairi</p>
      )}
    </footer>
  );
};

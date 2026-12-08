import React from 'react';
import { MindraWordmark } from './MindraWordmark';

interface BrandLoaderProps {
  label?: string;
  fullScreen?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLoader: React.FC<BrandLoaderProps> = ({
  label,
  fullScreen = false,
  size = 'lg',
}) => {
  const logoSize =
    size === 'sm' ? 'h-8' : size === 'md' ? 'h-12' : 'h-16 sm:h-[72px]';
  const haloSize =
    size === 'sm' ? 'h-14 w-14' : size === 'md' ? 'h-20 w-20' : 'h-28 w-28 sm:h-32 sm:w-32';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 text-[var(--text-primary)] px-6 ${
        fullScreen ? 'min-h-dvh' : 'min-h-[46dvh] py-12'
      }`}
    >
      <div className="relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className={`absolute rounded-full mindra-loader-halo pointer-events-none ${haloSize}`}
          style={{
            background:
              'radial-gradient(circle, var(--accent-primary-soft) 0%, transparent 70%)',
          }}
        />
        <MindraWordmark
          quoteMotion="fast"
          className={`relative z-10 ${logoSize}`}
        />
      </div>
      {label && (
        <p className="text-xs sm:text-sm font-medium text-[var(--text-secondary)] tracking-wide">
          {label}
        </p>
      )}
    </div>
  );
};

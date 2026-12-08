import React from 'react';
import { MindraWordmark } from './MindraWordmark';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  loading?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  showWordmark = true,
  loading = false,
}) => {
  const markSize = size === 'lg' ? 'lg' : size === 'sm' ? 'xs' : 'sm';
  const textClass =
    size === 'lg'
      ? 'text-2xl font-bold tracking-tight'
      : size === 'sm'
        ? 'text-base font-bold tracking-tight'
        : 'text-lg font-bold tracking-tight';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <MindraWordmark size={markSize} quoteMotion={loading ? 'fast' : 'none'} />
      {showWordmark && (
        <span className={textClass} style={{ color: 'var(--text-primary)' }}>
          MINDRA
        </span>
      )}
    </span>
  );
};

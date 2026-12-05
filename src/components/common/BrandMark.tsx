import React from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({ size = 'md', showWordmark = true }) => {
  const iconSize = size === 'lg' ? 40 : size === 'sm' ? 24 : 30;
  const textClass =
    size === 'lg'
      ? 'text-2xl font-bold tracking-tight'
      : size === 'sm'
      ? 'text-base font-bold tracking-tight'
      : 'text-lg font-bold tracking-tight';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="64"
          height="64"
          rx="16"
          style={{ fill: 'var(--accent-primary-soft)' }}
        />
        <circle
          cx="32"
          cy="32"
          r="20"
          strokeWidth="3"
          style={{ stroke: 'var(--accent-primary)', strokeOpacity: 0.25 }}
        />
        <path
          d="M32 12C43.046 12 52 20.954 52 32C52 43.046 43.046 52 32 52"
          strokeWidth="3"
          strokeLinecap="round"
          style={{ stroke: 'var(--accent-primary)' }}
        />
        <path
          d="M21 40V24L32 33L43 24V40"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ stroke: 'var(--text-primary)' }}
        />
      </svg>
      {showWordmark && (
        <span className={textClass} style={{ color: 'var(--text-primary)' }}>
          MINDRA
        </span>
      )}
    </span>
  );
};

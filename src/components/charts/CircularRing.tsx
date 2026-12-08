import React, { useId } from 'react';

interface CircularRingProps {
  value: number | null; // 0..100 or null when no due data
  size?: number;
  strokeWidth?: number;
  color?: string;
  gradientColors?: string[];
  trackColor?: string;
  label?: string;
  sublabel?: string;
}

export const CircularRing: React.FC<CircularRingProps> = ({
  value,
  size = 112,
  strokeWidth = 10,
  color = 'var(--accent-primary)',
  gradientColors,
  trackColor = 'var(--bg-surface-subtle)',
  label,
  sublabel,
}) => {
  const gradId = useId();
  const safeVal = value === null ? 0 : Math.min(100, Math.max(0, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safeVal / 100) * circumference;
  const hasGradient = Boolean(gradientColors && gradientColors.length >= 2);
  const strokePaint = hasGradient ? `url(#${gradId})` : color;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0 max-w-full aspect-square"
      style={{ width: size, height: 'auto', maxHeight: size }}
      role="img"
      aria-label={
        value === null
          ? 'لا توجد بيانات كافية'
          : `${label ?? 'نسبة الإنجاز'}: ${safeVal}%`
      }
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90 w-full h-full">
        {hasGradient && gradientColors && (
          <defs>
            <linearGradient id={gradId} x1="12%" y1="0%" x2="88%" y2="100%">
              {gradientColors.map((stopHex, idx) => (
                <stop
                  key={`${idx}-${stopHex}`}
                  offset={`${Math.round((idx / (gradientColors.length - 1)) * 100)}%`}
                  stopColor={stopHex}
                />
              ))}
            </linearGradient>
          </defs>
        )}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor}
          strokeWidth={strokeWidth}
        />
        {value !== null && safeVal > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokePaint}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 420ms var(--ease-calm)' }}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1.5">
        <span
          className={`tabular-nums tracking-[-0.02em] text-[var(--text-primary)] leading-none ${
            size <= 64
              ? 'text-[12.5px] font-bold'
              : size <= 88
                ? 'text-[15.5px] font-bold'
                : 'text-[19px] font-bold'
          }`}
        >
          {value === null ? '—' : `${safeVal}%`}
        </span>
        {sublabel && (
          <span className="mt-1 text-[10.5px] text-[var(--text-muted)] leading-tight">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
};

import React from 'react';

export const MINDRA_LOGO_SRC = '/assets/mindra-logo-full.png';
export const MINDRA_LOGO_LEFT_SRC = '/assets/mindra-logo-full-left.png';

export type MindraQuoteMotion = 'none' | 'ambient' | 'fast';
export type MindraLogoSide = 'left' | 'right';

interface MindraWordmarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** @deprecated Logo no longer spins; triggers lively quote-mark Spring color cycle instead. */
  spinning?: boolean;
  quoteMotion?: MindraQuoteMotion;
  /** Physical placement side to select comma direction ('right' default in RTL, 'left' default in LTR). */
  side?: MindraLogoSide;
  settleKey?: string | number;
  className?: string;
}

export const MindraWordmark: React.FC<MindraWordmarkProps> = ({
  size = 'md',
  spinning = false,
  quoteMotion,
  side,
  className = '',
}) => {
  const logoSize =
    size === 'xl'
      ? 'h-14'
      : size === 'lg'
        ? 'h-10'
        : size === 'sm'
          ? 'h-6'
          : size === 'xs'
            ? 'h-5'
            : 'h-7';

  const resolvedMotion: MindraQuoteMotion =
    quoteMotion ?? (spinning ? 'fast' : 'none');

  const quoteAnimClass =
    resolvedMotion === 'fast'
      ? 'mindra-logo-quote-fast'
      : resolvedMotion === 'ambient'
        ? 'mindra-logo-quote-ambient'
        : '';

  return (
    <span
      role="img"
      aria-label="MINDRA"
      data-logo-side={side}
      className={`mindra-logo-mark relative inline-block aspect-[660/456] shrink-0 select-none text-[var(--text-primary)] ${logoSize} ${className}`}
    >
      <span aria-hidden="true" className="mindra-logo-body" />
      <span aria-hidden="true" className={`mindra-logo-quote ${quoteAnimClass}`} />
    </span>
  );
};

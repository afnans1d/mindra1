import React from 'react';

export const MINDRA_LOGO_SRC =
  '/assets/aistudio/Monochrome_Infinity_Flower_Emblem_8a267bbf.png';

interface MindraWordmarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  spinning?: boolean;
  settleKey?: string | number;
  className?: string;
}

export const MindraWordmark: React.FC<MindraWordmarkProps> = ({
  size = 'md',
  spinning = false,
  settleKey,
  className = '',
}) => {
  const logoSize =
    size === 'xl'
      ? 'h-16 w-16'
      : size === 'lg'
        ? 'h-12 w-12'
        : size === 'sm'
          ? 'h-8 w-8'
          : size === 'xs'
            ? 'h-6 w-6'
            : 'h-9 w-9';

  const motionClass = spinning
    ? 'mindra-logo-spinning'
    : settleKey !== undefined
      ? 'mindra-logo-settle'
      : '';

  return (
    <span
      className={`inline-flex items-center justify-center select-none whitespace-nowrap shrink-0 ${className}`}
    >
      <img
        key={settleKey}
        src={MINDRA_LOGO_SRC}
        alt="MINDRA"
        draggable={false}
        className={`${logoSize} object-contain shrink-0 mindra-logo-img ${motionClass}`}
      />
    </span>
  );
};

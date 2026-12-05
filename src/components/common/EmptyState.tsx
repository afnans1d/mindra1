import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="ios-glass rounded-[2rem] px-6 py-10 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ios-glass-subtle text-[var(--accent-primary)]">
        {icon}
      </div>
      <h3 className="text-base font-bold text-[var(--text-primary)] mb-1.5">{title}</h3>
      <p className="mx-auto max-w-sm text-sm text-[var(--text-secondary)] leading-relaxed">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center justify-center rounded-full mindra-gradient-bg px-6 py-2.5 text-sm font-bold hover:opacity-95 transition-opacity"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

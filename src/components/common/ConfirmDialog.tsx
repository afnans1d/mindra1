import React from 'react';
import { X } from 'lucide-react';
import { useLocale } from '../../contexts/LocaleContext';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const { t } = useLocale();
  if (!open) return null;

  const resolvedConfirm = confirmLabel ?? t('تأكيد', 'Confirm');
  const resolvedCancel = cancelLabel ?? t('إلغاء', 'Cancel');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-[2rem] ios-glass-floating p-5 sm:p-6 pb-safe">
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2 id="confirm-dialog-title" className="text-lg font-bold text-[var(--text-primary)]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label={t('إغلاق', 'Close')}
            className="touch-target flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-surface-subtle)] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-6">{description}</p>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="touch-target rounded-full ios-glass-subtle px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`touch-target rounded-full px-5 py-2.5 text-sm font-bold transition-opacity disabled:opacity-50 ${
              danger
                ? 'bg-[#C64D56] text-white hover:opacity-90'
                : 'mindra-gradient-bg hover:opacity-90'
            }`}
          >
            {busy ? t('جارٍ التنفيذ...', 'Working...') : resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
};

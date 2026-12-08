import React from 'react';
import { Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLocale } from '../../contexts/LocaleContext';
import type { SectionInsightReading } from '../../lib/statsInsights';

interface StatsInsightTriggerProps {
  open: boolean;
  onToggle: () => void;
  label: string;
  controlsId: string;
}

/**
 * Quiet Apple iOS circular info trigger placed beside a Stats section heading.
 * Reveals the reading panel strictly on tap — stays completely unobtrusive when closed.
 */
export const StatsInsightTrigger: React.FC<StatsInsightTriggerProps> = ({
  open,
  onToggle,
  label,
  controlsId,
}) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={label}
      title={label}
      className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] before:absolute before:-inset-1.5 before:content-['']"
    >
      <span
        className={`inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors duration-150 ${
          open
            ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F]'
            : 'bg-black/[0.05] text-[#6E6E73] hover:bg-black/[0.09] hover:text-[#1D1D1F] dark:bg-white/[0.09] dark:text-[#98989D] dark:hover:bg-white/[0.15] dark:hover:text-white'
        }`}
      >
        <Info className="h-3.5 w-3.5" strokeWidth={2.2} />
      </span>
    </button>
  );
};

interface StatsInsightPanelProps {
  id: string;
  open: boolean;
  reading: SectionInsightReading;
  onClose: () => void;
}

/**
 * Collapsible flat Apple iOS inset reading sheet rendered inside a Stats card
 * only when the user explicitly toggles its info icon.
 */
export const StatsInsightPanel: React.FC<StatsInsightPanelProps> = ({
  id,
  open,
  reading,
  onClose,
}) => {
  const { t } = useLocale();

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          id={id}
          role="region"
          aria-label={reading.title}
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="rounded-[20px] bg-[#F6F6F8] dark:bg-white/[0.055] border border-black/[0.055] dark:border-white/[0.09] px-4 py-3.5 sm:px-5 sm:py-4 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11.5px] font-bold text-[#6E6E73] dark:text-[#A1A1AA]">
              {reading.title}
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('إغلاق القراءة', 'Close reading')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="text-[13.5px] sm:text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed">
            {reading.headline}
          </p>

          {reading.items.length > 0 && (
            <ul className="space-y-2 pt-0.5">
              {reading.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start gap-2.5 text-[12.5px] sm:text-[13px] text-[#3A3A3C] dark:text-[#D4D4D8] leading-[1.68]"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[8px] h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: item.accentHex ?? '#8E8E93' }}
                  />
                  <span className="min-w-0">{item.text}</span>
                </li>
              ))}
            </ul>
          )}

          {reading.footnote && (
            <p className="pt-2 border-t border-black/[0.055] dark:border-white/[0.08] text-[11.5px] sm:text-[12px] text-[#6E6E73] dark:text-[#A1A1AA] leading-relaxed">
              {reading.footnote}
            </p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

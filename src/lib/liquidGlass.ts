import type React from 'react';
import type { HabitEntryStatus } from '../types/habit';

export interface LiquidGlassOrbParams {
  lightHex: string;
  swatchHex: string;
  selected: boolean;
  isDark: boolean;
  selectedIconHex?: string;
  idleIconHex?: string;
  /** Compact indicator dots (no ambient glow shadow) */
  compact?: boolean;
  /** Keep pure bright lightHex fill in dark mode for icon-less color swatches */
  solidIdleInDark?: boolean;
}

/**
 * Pure, borderless, flat Apple iOS colored circular icon / orb styling.
 * Zero borders, zero outer frames, zero 3D domes.
 */
export function getLiquidGlassOrbStyle({
  lightHex,
  swatchHex,
  selected,
  isDark,
  selectedIconHex = '#FFFFFF',
  idleIconHex,
  compact = false,
  solidIdleInDark = false,
}: LiquidGlassOrbParams): React.CSSProperties {
  if (selected) {
    return {
      backgroundColor: swatchHex,
      border: 'none',
      color: selectedIconHex,
      boxShadow: compact
        ? 'none'
        : `0 6px 16px -6px color-mix(in srgb, ${swatchHex} ${isDark ? '48%' : '38%'}, transparent)`,
    };
  }

  if (isDark && !solidIdleInDark) {
    return {
      backgroundColor: `color-mix(in srgb, ${swatchHex} 22%, rgba(255, 255, 255, 0.05))`,
      border: 'none',
      color: lightHex,
      boxShadow: 'none',
    };
  }

  return {
    backgroundColor: lightHex,
    border: 'none',
    color: idleIconHex ?? swatchHex,
    boxShadow: 'none',
  };
}

/**
 * Pure, borderless, flat Apple iOS habit status circles (`done`, `half`, `missed`, `skipped`).
 * Unmarked days retain a subtle symmetrical hairline ring for tap affordance.
 */
export function getLiquidGlassStatusStyle(
  status: HabitEntryStatus | undefined,
  isDark: boolean
): React.CSSProperties {
  if (status === 'done') {
    return {
      backgroundColor: '#BCDF45',
      color: '#2B3B04',
      border: 'none',
    };
  }
  if (status === 'half') {
    return {
      backgroundColor: '#F86C0D',
      color: '#FFFFFF',
      border: 'none',
    };
  }
  if (status === 'missed') {
    return {
      backgroundColor: '#FA757A',
      color: '#FFFFFF',
      border: 'none',
    };
  }
  if (status === 'skipped') {
    return {
      backgroundColor: '#D1BFF3',
      color: '#462F75',
      border: 'none',
    };
  }

  return {
    backgroundColor: 'transparent',
    border: isDark
      ? '1.5px solid rgba(255, 255, 255, 0.20)'
      : '1.5px solid rgba(0, 0, 0, 0.14)',
    color: 'var(--text-muted)',
  };
}

/**
 * Pure, borderless, flat Apple iOS pastel capsules (Daily Quote, Status summary, Journal tags, Picker active pill).
 */
export function getLiquidGlassPillStyle(
  lightHex: string,
  swatchHex: string,
  textHex: string,
  isDark: boolean,
  filled = false
): React.CSSProperties {
  if (filled) {
    return {
      backgroundColor: lightHex,
      border: 'none',
      color: textHex,
      boxShadow: 'none',
    };
  }

  if (isDark) {
    return {
      backgroundColor: `color-mix(in srgb, ${swatchHex} 22%, rgba(255, 255, 255, 0.04))`,
      border: 'none',
      color: lightHex,
      boxShadow: 'none',
    };
  }

  return {
    backgroundColor: lightHex,
    border: 'none',
    color: textHex,
    boxShadow: 'none',
  };
}

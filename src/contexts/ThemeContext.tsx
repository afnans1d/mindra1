import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  DEFAULT_COLOR_THEME,
  getThemePalette,
  isValidColorThemeId,
  type ThemePaletteDefinition,
} from '../lib/themePalettes';
import type { ColorThemeId, ThemeMode } from '../types/user';

interface ThemeContextValue {
  theme: ThemeMode;
  colorTheme: ColorThemeId;
  palette: ThemePaletteDefinition;
  setTheme: (next: ThemeMode) => void;
  setColorTheme: (next: ColorThemeId) => void;
  toggleTheme: () => void;
}

const THEME_STORAGE_KEY = 'mindra:theme';
const COLOR_THEME_STORAGE_KEY = 'mindra:color_theme';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

function getInitialColorTheme(): ColorThemeId {
  if (typeof window === 'undefined') return DEFAULT_COLOR_THEME;
  try {
    const saved = window.localStorage.getItem(COLOR_THEME_STORAGE_KEY);
    if (saved === 'twilight_lavender') return 'velvet_nectar';
    if (isValidColorThemeId(saved)) return saved;
  } catch {
    // Ignore
  }
  return DEFAULT_COLOR_THEME;
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(getInitialTheme);
  const [colorTheme, setColorThemeState] = useState<ColorThemeId>(getInitialColorTheme);
  const palette = getThemePalette(colorTheme);

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    // Apply full-app theme palette CSS variables dynamically (canvas, surfaces, glass, typography, borders, auras, name & quote)
    const modeTokens = isDark ? palette.dark : palette.light;

    root.style.setProperty('--bg-canvas', modeTokens.canvas);
    root.style.setProperty('--bg-surface', modeTokens.surface);
    root.style.setProperty('--bg-surface-subtle', modeTokens.surfaceSubtle);
    root.style.setProperty('--bg-surface-hover', modeTokens.surfaceHover);
    root.style.setProperty('--border-hairline', modeTokens.borderHairline);
    root.style.setProperty('--border-strong', modeTokens.borderStrong);
    root.style.setProperty('--text-primary', modeTokens.textPrimary);
    root.style.setProperty('--text-secondary', modeTokens.textSecondary);
    root.style.setProperty('--text-muted', modeTokens.textMuted);
    root.style.setProperty('--glass-bg', modeTokens.glassBg);
    root.style.setProperty('--glass-bg-elevated', modeTokens.glassBgElevated);
    root.style.setProperty('--glass-bg-subtle', modeTokens.glassBgSubtle);
    root.style.setProperty('--glass-sticky', modeTokens.glassSticky);
    root.style.setProperty('--glass-border', modeTokens.glassBorder);
    root.style.setProperty('--input-bg', modeTokens.inputBg);
    root.style.setProperty('--input-border', modeTokens.inputBorder);
    root.style.setProperty('--segment-track-bg', modeTokens.segmentTrackBg);
    root.style.setProperty('--accent-primary', modeTokens.accent);
    root.style.setProperty('--accent-primary-hover', modeTokens.accent);
    root.style.setProperty('--accent-primary-soft', modeTokens.accentSoft);
    root.style.setProperty('--accent-primary-text', modeTokens.accent);
    root.style.setProperty('--accent-cyan', modeTokens.accent);
    root.style.setProperty(
      '--accent-pink',
      isDark ? palette.uiRoles[2].textDark : palette.uiRoles[2].textLight
    );
    root.style.setProperty('--accent-gradient', modeTokens.gradientCss);
    root.style.setProperty('--accent-gradient-fg', modeTokens.gradientFg);
    root.style.setProperty('--accent-positive-gradient', modeTokens.gradientCss);
    root.style.setProperty('--accent-negative-gradient', modeTokens.negativeGradientCss);
    root.style.setProperty('--accent-text-gradient', modeTokens.textGradient);
    root.style.setProperty('--theme-aura-1', modeTokens.aura1);
    root.style.setProperty('--theme-aura-2', modeTokens.aura2);
    root.style.setProperty('--theme-aura-3', modeTokens.aura3);
    root.style.setProperty('--theme-name-color', modeTokens.nameColor);
    root.style.setProperty('--theme-quote-bg', modeTokens.quoteBg);
    root.style.setProperty('--theme-quote-border', modeTokens.quoteBorder);
    root.style.setProperty('--theme-quote-text', modeTokens.quoteText);

    palette.uiRoles.forEach((role, idx) => {
      root.style.setProperty(`--theme-role-${idx}-fill`, role.fill);
      root.style.setProperty(`--theme-role-${idx}-fg`, role.fg);
      root.style.setProperty(`--theme-role-${idx}-text`, isDark ? role.textDark : role.textLight);
      root.style.setProperty(`--theme-role-${idx}-soft`, isDark ? role.softDark : role.softLight);
    });

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', modeTokens.canvas);
    }

    const metaStatusBar = document.querySelector(
      'meta[name="apple-mobile-web-app-status-bar-style"]'
    );
    if (metaStatusBar) {
      metaStatusBar.setAttribute('content', isDark ? 'black-translucent' : 'default');
    }

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      window.localStorage.setItem(COLOR_THEME_STORAGE_KEY, colorTheme);
    } catch {
      // Ignore
    }
  }, [colorTheme, palette, theme]);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
  }, []);

  const setColorTheme = useCallback((next: ColorThemeId) => {
    setColorThemeState(isValidColorThemeId(next) ? next : DEFAULT_COLOR_THEME);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider
      value={{ theme, colorTheme, palette, setTheme, setColorTheme, toggleTheme }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}

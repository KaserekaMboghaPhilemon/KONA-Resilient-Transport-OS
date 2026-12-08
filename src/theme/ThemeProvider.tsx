import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Appearance } from 'react-native';
import { resolveDarkTheme } from './dark';
import { resolveHighContrastTheme } from './highContrast';
import { resolveLightTheme } from './light';
import type { SemanticTheme, ThemePreferences } from './tokens';

const defaultPreferences: ThemePreferences = {
  theme: 'system',
  highContrast: false,
  lowData: false,
  reduceMotion: false,
};

export interface ThemeContextValue {
  theme: SemanticTheme;
  preferences: ThemePreferences;
  setPreferences: (preferences: ThemePreferences) => void;
  resolvedMode: 'light' | 'dark';
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps extends PropsWithChildren {
  preferences?: Partial<ThemePreferences>;
}

export function ThemeProvider({
  children,
  preferences: preferencesProp,
}: ThemeProviderProps) {
  const [preferences, setPreferences] = useState<ThemePreferences>({
    ...defaultPreferences,
    ...preferencesProp,
  });
  const [systemMode, setSystemMode] = useState<'light' | 'dark'>(
    Appearance.getColorScheme() === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    if (!preferencesProp) return;
    const nextPreferences = { ...defaultPreferences, ...preferencesProp };
    setPreferences((current) =>
      current.theme === nextPreferences.theme &&
      current.highContrast === nextPreferences.highContrast &&
      current.lowData === nextPreferences.lowData &&
      current.reduceMotion === nextPreferences.reduceMotion
        ? current
        : nextPreferences,
    );
  }, [preferencesProp]);

  useEffect(() => {
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemMode(colorScheme === 'dark' ? 'dark' : 'light');
    });
    return () => subscription.remove();
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const resolvedMode =
      preferences.theme === 'system' ? systemMode : preferences.theme;
    const base =
      resolvedMode === 'dark'
        ? resolveDarkTheme(preferences)
        : resolveLightTheme(preferences);
    const theme = preferences.highContrast
      ? resolveHighContrastTheme(base, preferences)
      : base;
    return { theme, preferences, setPreferences, resolvedMode };
  }, [preferences, systemMode]);

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used inside ThemeProvider.');
  }
  return context;
}

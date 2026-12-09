import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveDarkTheme(
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    name: 'dark',
    preferences,
    canvas: '#0B0F19',
    surface: '#111827',
    surfaceRaised: '#1E293B',
    surfacePressed: '#334155',
    textPrimary: '#F8FAFC',
    textSecondary: '#CBD5E1',
    textInverse: '#F8FAFC',
    primary: '#BE123C',
    primaryPressed: '#9F1239',
    secondary: '#14B8A6',
    brand: '#BE123C',
    border: '#334155',
    borderStrong: '#475569',
    focusRing: '#FB7185',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#F87171',
    emergency: '#EF4444',
    info: '#22D3EE',
    disabled: '#64748B',
    shadow: preferences.lowData ? 'none' : 'subtle',
    motionEnabled: !preferences.reduceMotion && !preferences.lowData,
    blurEnabled: false,
  };
}

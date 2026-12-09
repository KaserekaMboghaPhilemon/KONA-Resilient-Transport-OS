import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveLightTheme(
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    name: 'light',
    preferences,
    canvas: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceRaised: '#F1F5F9',
    surfacePressed: '#E2E8F0',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textInverse: '#FFFFFF',
    primary: '#BE123C',
    primaryPressed: '#9F1239',
    secondary: '#0F766E',
    brand: '#BE123C',
    border: '#CBD5E1',
    borderStrong: '#64748B',
    focusRing: '#BE123C',
    success: '#047857',
    warning: '#92400E',
    danger: '#B91C1C',
    emergency: '#B91C1C',
    info: '#0369A1',
    disabled: '#94A3B8',
    shadow: preferences.lowData ? 'none' : 'subtle',
    motionEnabled: !preferences.reduceMotion && !preferences.lowData,
    blurEnabled: false,
  };
}

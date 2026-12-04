import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveDarkTheme(
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    name: 'dark',
    preferences,
    canvas: '#151C20',
    surface: '#202A30',
    surfaceRaised: '#2B373E',
    surfacePressed: '#35454D',
    textPrimary: '#F2F6F5',
    textSecondary: '#BECAC6',
    textInverse: '#151C20',
    primary: '#5FC7B6',
    primaryPressed: '#79D3C4',
    secondary: '#D9A85E',
    brand: '#E1B56F',
    border: '#3A4A51',
    borderStrong: '#5A6B72',
    focusRing: '#79D3C4',
    success: '#78C79D',
    warning: '#D9A85E',
    danger: '#E59A9A',
    info: '#88B7E6',
    disabled: '#6C797D',
    shadow: preferences.lowData ? 'none' : 'subtle',
    motionEnabled: !preferences.reduceMotion && !preferences.lowData,
    blurEnabled: false,
  };
}

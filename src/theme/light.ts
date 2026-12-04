import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveLightTheme(
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    name: 'light',
    preferences,
    canvas: '#F3F6F5',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
    surfacePressed: '#EDF3F0',
    textPrimary: '#142321',
    textSecondary: '#52635F',
    textInverse: '#FFFFFF',
    primary: '#087F70',
    primaryPressed: '#06665A',
    secondary: '#A96812',
    brand: '#D99B36',
    border: '#DCE5E1',
    borderStrong: '#B8C7C1',
    focusRing: '#087F70',
    success: '#237A57',
    warning: '#A96812',
    danger: '#B83A3A',
    info: '#2767A5',
    disabled: '#9BA8A4',
    shadow: preferences.lowData ? 'none' : 'subtle',
    motionEnabled: !preferences.reduceMotion && !preferences.lowData,
    blurEnabled: false,
  };
}

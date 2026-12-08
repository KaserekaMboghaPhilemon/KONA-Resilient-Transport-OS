import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveHighContrastTheme(
  base: SemanticTheme,
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    ...base,
    preferences,
    canvas: base.name === 'light' ? '#E5EAE8' : '#000000',
    surface: base.name === 'light' ? '#FFFFFF' : '#050505',
    surfaceRaised: base.name === 'light' ? '#F2F5F4' : '#121212',
    surfacePressed: base.name === 'light' ? '#D6E0DC' : '#2B2B2B',
    textPrimary: base.name === 'light' ? '#0B1513' : '#FFFFFF',
    textSecondary: base.name === 'light' ? '#31433F' : '#E5ECE9',
    border: base.name === 'light' ? '#52635D' : '#B3C3BE',
    borderStrong: base.name === 'light' ? '#31433F' : '#D7E1DE',
    focusRing: base.name === 'light' ? '#005B50' : '#A6FFF0',
    success: base.name === 'light' ? '#14633F' : '#A0E5BA',
    warning: base.name === 'light' ? '#775000' : '#FFE08A',
    danger: base.name === 'light' ? '#8A1F1F' : '#FFC2C2',
    info: base.name === 'light' ? '#174F85' : '#B4D5F7',
    shadow: 'none',
    motionEnabled: false,
    blurEnabled: false,
  };
}

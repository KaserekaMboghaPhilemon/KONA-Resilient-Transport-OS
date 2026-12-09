import type { SemanticTheme, ThemePreferences } from './tokens';

export function resolveHighContrastTheme(
  base: SemanticTheme,
  preferences: ThemePreferences,
): SemanticTheme {
  return {
    ...base,
    preferences,
    canvas: base.name === 'light' ? '#F1F5F9' : '#000000',
    surface: base.name === 'light' ? '#FFFFFF' : '#050505',
    surfaceRaised: base.name === 'light' ? '#E2E8F0' : '#121212',
    surfacePressed: base.name === 'light' ? '#CBD5E1' : '#2B2B2B',
    textPrimary: base.name === 'light' ? '#020617' : '#FFFFFF',
    textSecondary: base.name === 'light' ? '#1E293B' : '#F1F5F9',
    border: base.name === 'light' ? '#475569' : '#CBD5E1',
    borderStrong: base.name === 'light' ? '#1E293B' : '#F8FAFC',
    focusRing: base.name === 'light' ? '#9F1239' : '#FB7185',
    success: base.name === 'light' ? '#065F46' : '#A7F3D0',
    warning: base.name === 'light' ? '#78350F' : '#FDE68A',
    danger: base.name === 'light' ? '#991B1B' : '#FECACA',
    emergency: base.name === 'light' ? '#991B1B' : '#EF4444',
    info: base.name === 'light' ? '#075985' : '#67E8F9',
    shadow: 'none',
    motionEnabled: false,
    blurEnabled: false,
  };
}

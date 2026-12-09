export type ThemeMode = 'light' | 'dark';
export type ContrastMode = 'standard' | 'high';
export type DataMode = 'standard' | 'low_data';
export type MotionMode = 'normal' | 'reduced';

export interface ThemePreferences {
  theme: ThemeMode | 'system';
  highContrast: boolean;
  lowData: boolean;
  reduceMotion: boolean;
}

export interface SemanticTheme {
  name: ThemeMode;
  preferences: ThemePreferences;
  canvas: string;
  surface: string;
  surfaceRaised: string;
  surfacePressed: string;
  textPrimary: string;
  textSecondary: string;
  textInverse: string;
  primary: string;
  primaryPressed: string;
  secondary: string;
  brand: string;
  border: string;
  borderStrong: string;
  focusRing: string;
  success: string;
  warning: string;
  danger: string;
  emergency: string;
  info: string;
  disabled: string;
  shadow: 'none' | 'subtle';
  motionEnabled: boolean;
  blurEnabled: boolean;
}

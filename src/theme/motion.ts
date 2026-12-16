import { Platform } from 'react-native';

export function webMotionStyle(motionEnabled: boolean): Record<string, string> {
  if (Platform?.OS !== 'web') return {};
  return {
    transitionDuration: motionEnabled ? '180ms' : '0ms',
    transitionProperty: motionEnabled ? 'all' : 'none',
  };
}

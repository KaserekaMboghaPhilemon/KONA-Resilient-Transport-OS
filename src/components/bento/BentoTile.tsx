import React, { type ReactNode } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { webMotionStyle } from '../../theme/motion';

export interface BentoTileProps {
  title: string;
  icon?: ReactNode;
  subtitle?: ReactNode;
  onPress?: () => void;
  span?: 1 | 2;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function BentoTile({
  title,
  icon,
  subtitle,
  onPress,
  span = 1,
  testID,
  style,
  accessibilityLabel,
}: BentoTileProps) {
  const { theme } = useTheme();
  const content = (
    <View
      style={[
        {
          minHeight: 96,
          flex: span,
          ...webMotionStyle(theme.motionEnabled),
          minWidth: 0,
          backgroundColor: theme.surface,
          borderColor: theme.border,
          borderWidth: 1,
          borderRadius: radii.lg,
          padding: spacing.x4,
          justifyContent: 'space-between',
          ...webMotionStyle(theme.motionEnabled),
        },
        style,
      ]}
    >
      {icon ? <View style={{ marginBottom: spacing.x2 }}>{icon}</View> : null}
      <Text style={[typography.title, { color: theme.textPrimary }]}>{title}</Text>
      {subtitle !== undefined ? (
        typeof subtitle === 'string'
          ? <Text style={[typography.caption, { color: theme.textSecondary, marginTop: spacing.x1 }]}>{subtitle}</Text>
          : <View style={{ marginTop: spacing.x1 }}>{subtitle}</View>
      ) : null}
    </View>
  );

  if (!onPress) {
    return <View testID={testID} accessibilityLabel={accessibilityLabel}>{content}</View>;
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minWidth: touchTargets.minimum,
          minHeight: touchTargets.minimum,
          opacity: pressed ? 0.82 : 1,
        },
        { flex: span },
      ]}
    >
      {content}
    </Pressable>
  );
}

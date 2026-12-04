import React, { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface SafeHeaderProps {
  title: string;
  subtitle?: string;
  leftAction?: { icon: ReactNode; label: string; onPress: () => void };
  rightAction?: { icon: ReactNode; label: string; onPress: () => void };
  testID?: string;
}

export function SafeHeader({
  title,
  subtitle,
  leftAction,
  rightAction,
  testID,
}: SafeHeaderProps) {
  const { theme } = useTheme();
  const action = (item: NonNullable<SafeHeaderProps['leftAction']>) => (
    <Pressable
      key={item.label}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      onPress={item.onPress}
      testID={`${testID}-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
      style={({ pressed }) => ({
        minWidth: touchTargets.minimum,
        minHeight: touchTargets.minimum,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: theme.border,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.x2,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {item.icon}
      <Text style={[typography.caption, { color: theme.textPrimary }]}>{item.label}</Text>
    </Pressable>
  );
  return (
    <View
      testID={testID}
      style={{
        minHeight: 64,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.x2,
        backgroundColor: theme.canvas,
        paddingHorizontal: spacing.x4,
        paddingVertical: spacing.x2,
      }}
    >
      {leftAction ? action(leftAction) : <View style={{ width: touchTargets.minimum }} />}
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Text numberOfLines={1} style={[typography.title, { color: theme.textPrimary }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={[typography.caption, { color: theme.textSecondary }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightAction ? action(rightAction) : <View style={{ width: touchTargets.minimum }} />}
    </View>
  );
}

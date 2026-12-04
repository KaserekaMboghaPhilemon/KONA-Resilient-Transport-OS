import React, { type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface BottomNavItem {
  key: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
  onPress: () => void;
  badgeCount?: number;
}

export function BottomNav({ items, testID }: { items: BottomNavItem[]; testID?: string }) {
  const { theme } = useTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      style={{
        minHeight: 72,
        flexDirection: 'row',
        alignItems: 'stretch',
        justifyContent: 'space-around',
        backgroundColor: theme.surface,
        borderTopWidth: 1,
        borderTopColor: theme.border,
        paddingHorizontal: spacing.x2,
        paddingVertical: spacing.x1,
      }}
    >
      {items.map((item) => (
        <Pressable
          key={item.key}
          accessibilityRole="tab"
          accessibilityState={{ selected: Boolean(item.active) }}
          accessibilityLabel={
            item.badgeCount
              ? `${item.label}, ${item.badgeCount} notifications`
              : item.label
          }
          onPress={item.onPress}
          testID={`${testID}-${item.key}`}
          style={({ pressed }) => ({
            minWidth: touchTargets.minimum,
            minHeight: 64,
            maxWidth: 120,
            flex: 1,
            borderRadius: radii.md,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.72 : 1,
            borderBottomWidth: item.active ? 2 : 0,
            borderBottomColor: theme.primary,
          })}
        >
          {item.icon}
          <Text
            numberOfLines={1}
            style={[
              typography.caption,
              { color: item.active ? theme.primary : theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

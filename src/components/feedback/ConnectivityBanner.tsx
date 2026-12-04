import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { KButton } from '../ui/primitives';

export interface ConnectivityBannerProps {
  isOffline: boolean;
  queuedCount?: number;
  onRefresh?: () => void;
  testID?: string;
}

export function ConnectivityBanner({
  isOffline,
  queuedCount = 0,
  onRefresh,
  testID,
}: ConnectivityBannerProps) {
  const { theme } = useTheme();
  if (!isOffline) return null;
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      accessibilityLabel={`Offline. ${queuedCount} queued operations.`}
      style={{
        minHeight: touchTargets.minimum,
        backgroundColor: theme.surfaceRaised,
        borderWidth: 1,
        borderColor: theme.warning,
        borderRadius: radii.md,
        paddingHorizontal: spacing.x3,
        paddingVertical: spacing.x2,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.x2,
      }}
    >
      <Text style={[typography.label, { color: theme.warning, flexShrink: 1 }]}>
        Offline / {queuedCount} queued
      </Text>
      {onRefresh ? (
        <KButton
          label="Retry"
          onPress={onRefresh}
          tone="secondary"
          testID={`${testID}-retry`}
        />
      ) : null}
    </View>
  );
}

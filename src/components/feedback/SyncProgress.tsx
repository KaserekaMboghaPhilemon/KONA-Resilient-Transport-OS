import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { KSkeleton } from '../ui/primitives';

export interface SyncProgressProps {
  active: boolean;
  loading?: boolean;
  pendingCount?: number;
  lastSyncAt?: number | null;
  testID?: string;
}

export function SyncProgress({
  active,
  loading = false,
  pendingCount = 0,
  lastSyncAt,
  testID,
}: SyncProgressProps) {
  const { theme } = useTheme();
  if (loading) {
    return (
      <View testID={testID} accessibilityLabel="Loading sync status">
        <KSkeleton height={spacing.x12} testID={`${testID}-skeleton`} />
      </View>
    );
  }
  const lastSync =
    lastSyncAt === null || lastSyncAt === undefined
      ? 'Not synced yet'
      : new Date(lastSyncAt).toLocaleString();
  return (
    <View
      testID={testID}
      accessibilityLabel={
        active ? 'Sync in progress' : `${pendingCount} operations pending`
      }
      style={{
        minHeight: touchTargets.minimum,
        backgroundColor: theme.surface,
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: radii.md,
        padding: spacing.x3,
        justifyContent: 'center',
      }}
    >
      <Text style={[typography.label, { color: theme.textPrimary }]}>
        {active ? 'Syncing...' : `${pendingCount} pending`}
      </Text>
      <Text
        style={[
          typography.caption,
          { color: theme.textSecondary, marginTop: spacing.x1, fontVariant: ['tabular-nums'] },
        ]}
      >
        Last sync: {lastSync}
      </Text>
    </View>
  );
}

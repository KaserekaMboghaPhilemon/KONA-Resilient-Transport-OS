import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { KButton, KSkeleton } from '../ui/primitives';

export type OutboxDisplayState =
  | 'loading'
  | 'empty'
  | 'offline'
  | 'error'
  | 'success';

export interface OutboxStatusCardProps {
  state: OutboxDisplayState;
  pendingCount?: number;
  retryingCount?: number;
  failedCount?: number;
  reauthenticationRequired?: boolean;
  lastError?: string | null;
  onManualRetry?: () => void;
  onReauthenticate?: () => void;
  onInspectFailed?: () => void;
  testID?: string;
}

export function OutboxStatusCard({
  state,
  pendingCount = 0,
  retryingCount = 0,
  failedCount = 0,
  reauthenticationRequired = false,
  lastError,
  onManualRetry,
  onReauthenticate,
  onInspectFailed,
  testID,
}: OutboxStatusCardProps) {
  const { theme } = useTheme();

  if (state === 'loading') {
    return (
      <View testID={testID} accessibilityLabel="Loading outbox status">
        <KSkeleton height={spacing.x12} testID={`${testID}-skeleton`} />
      </View>
    );
  }

  if (reauthenticationRequired) {
    return (
      <View
        testID={testID}
        accessibilityRole="alert"
        style={{
          minHeight: touchTargets.minimum,
          backgroundColor: theme.surfaceRaised,
          borderColor: theme.warning,
          borderWidth: 1,
          borderRadius: radii.md,
          padding: spacing.x4,
        }}
      >
        <Text style={[typography.title, { color: theme.warning }]}>
          Reauthentication paused
        </Text>
        <Text
          style={[
            typography.body,
            { color: theme.textSecondary, marginTop: spacing.x2 },
          ]}
        >
          Your queued work is preserved. Reauthenticate to resume.
        </Text>
        {onReauthenticate ? (
          <View style={{ marginTop: spacing.x3 }}>
            <KButton
              label="Reauthenticate"
              onPress={onReauthenticate}
              tone="primary"
              testID={`${testID}-reauth`}
            />
          </View>
        ) : null}
      </View>
    );
  }

  if (failedCount > 0 || state === 'error') {
    return (
      <View
        testID={testID}
        accessibilityRole="alert"
        style={{
          minHeight: touchTargets.minimum,
          backgroundColor: theme.surface,
          borderColor: theme.danger,
          borderWidth: 1,
          borderRadius: radii.md,
          padding: spacing.x4,
        }}
      >
        <Text style={[typography.title, { color: theme.danger }]}>
          {failedCount} failed
        </Text>
        {lastError ? (
          <Text
            style={[
              typography.body,
              { color: theme.textSecondary, marginTop: spacing.x2 },
            ]}
          >
            {lastError}
          </Text>
        ) : null}
        <View style={{ marginTop: spacing.x3, flexDirection: 'row', gap: spacing.x2 }}>
          {onInspectFailed ? (
            <KButton
              label="Inspect"
              onPress={onInspectFailed}
              tone="secondary"
              testID={`${testID}-inspect`}
            />
          ) : null}
          {onManualRetry ? (
            <KButton
              label="Retry"
              onPress={onManualRetry}
              tone="primary"
              testID={`${testID}-retry`}
            />
          ) : null}
        </View>
      </View>
    );
  }

  if (state === 'empty') {
    return (
      <View
        testID={testID}
        style={{
          minHeight: touchTargets.minimum,
          padding: spacing.x4,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.border,
          backgroundColor: theme.surface,
        }}
      >
        <Text style={[typography.title, { color: theme.textPrimary }]}>
          No queued work
        </Text>
      </View>
    );
  }

  if (state === 'offline') {
    return (
      <View
        testID={testID}
        style={{
          minHeight: touchTargets.minimum,
          padding: spacing.x4,
          borderRadius: radii.md,
          borderWidth: 1,
          borderColor: theme.warning,
          backgroundColor: theme.surfaceRaised,
        }}
      >
        <Text style={[typography.title, { color: theme.warning }]}>
          Offline / queued
        </Text>
        <Text
          style={[
            typography.label,
            { color: theme.textSecondary, marginTop: spacing.x2, fontVariant: ['tabular-nums'] },
          ]}
        >
          {pendingCount + retryingCount} operations waiting
        </Text>
      </View>
    );
  }

  return (
    <View
      testID={testID}
      style={{
        minHeight: touchTargets.minimum,
        padding: spacing.x4,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: theme.success,
        backgroundColor: theme.surface,
      }}
    >
      <Text style={[typography.title, { color: theme.success }]}>Synced</Text>
    </View>
  );
}

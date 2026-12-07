import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import type { HelplineChannel } from '../../client/types';
import { KButton, KSkeleton } from '../../components/ui/primitives';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface HelplineScreenProps {
  channels: HelplineChannel[];
  state: 'loading' | 'empty' | 'offline' | 'error' | 'success';
  error?: string | null;
  offline?: boolean;
  onRefresh?: () => void;
  onInitiateSOS?: (helplineId?: string) => void;
  testID?: string;
}

export function HelplineScreen({
  channels,
  state,
  error,
  offline = false,
  onRefresh,
  onInitiateSOS,
  testID,
}: HelplineScreenProps) {
  const { theme } = useTheme();
  const [confirming, setConfirming] = useState(false);

  return (
    <View testID={testID}>
      <Text style={[typography.heading, { color: theme.textPrimary }]}>
        Safety & Helpline
      </Text>
      {state === 'loading' ? (
        <View testID={`${testID}-loading`} style={{ marginTop: spacing.x3 }}>
          <KSkeleton height={72} />
          <View style={{ height: spacing.x2 }} />
          <KSkeleton height={72} />
        </View>
      ) : null}
      {offline || state === 'offline' ? (
        <Text
          testID={`${testID}-offline`}
          style={[typography.body, { color: theme.warning, marginTop: spacing.x3 }]}
        >
          Offline / queued. Safety actions may remain locally queued.
        </Text>
      ) : null}
      {error ? (
        <Text testID={`${testID}-error`} style={[typography.body, { color: theme.danger, marginTop: spacing.x2 }]}>
          {error}
        </Text>
      ) : null}

      {channels.map((channel) => (
        <View
          key={channel.helpline_id}
          testID={`${testID}-channel-${channel.helpline_id}`}
          style={{
            minHeight: touchTargets.minimum,
            marginTop: spacing.x3,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.lg,
            backgroundColor: theme.surface,
            padding: spacing.x3,
          }}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            {channel.label}
          </Text>
          <Text
            style={[
              typography.body,
              {
                color: theme.textSecondary,
                marginTop: spacing.x1,
                fontVariant: ['tabular-nums'],
              },
            ]}
          >
            {channel.contact_value}
          </Text>
        </View>
      ))}

      {onInitiateSOS ? (
        <View style={{ marginTop: spacing.x4 }}>
          {confirming ? (
            <>
              <Text
                testID={`${testID}-sos-confirm`}
                style={[typography.body, { color: theme.danger, marginBottom: spacing.x2 }]}
              >
                Confirm emergency SOS dispatch
              </Text>
              <KButton
                label="Dispatch SOS"
                onPress={() => {
                  onInitiateSOS();
                  setConfirming(false);
                }}
                testID={`${testID}-sos-confirm-action`}
              />
              <View style={{ marginTop: spacing.x2 }}>
                <KButton
                  label="Cancel"
                  onPress={() => setConfirming(false)}
                  tone="secondary"
                  testID={`${testID}-sos-cancel`}
                />
              </View>
            </>
          ) : (
            <KButton
              label="Emergency SOS"
              onPress={() => setConfirming(true)}
              testID={`${testID}-sos`}
            />
          )}
        </View>
      ) : null}

      {onRefresh ? (
        <View style={{ marginTop: spacing.x3 }}>
          <KButton
            label="Retry"
            onPress={onRefresh}
            tone="secondary"
            testID={`${testID}-retry`}
          />
        </View>
      ) : null}
    </View>
  );
}

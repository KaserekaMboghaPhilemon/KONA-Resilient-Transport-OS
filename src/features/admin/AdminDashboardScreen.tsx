import React from 'react';
import { Text, View } from 'react-native';
import { BentoGrid } from '../../components/bento/BentoGrid';
import { BentoTile } from '../../components/bento/BentoTile';
import { ConnectivityBanner } from '../../components/feedback/ConnectivityBanner';
import { OutboxStatusCard } from '../../components/feedback/OutboxStatusCard';
import { KBadge, KCard } from '../../components/ui/primitives';
import { useTheme } from '../../hooks/useTheme';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export interface AdminDashboardScreenProps {
  offline?: boolean;
  queuedCount?: number;
  testID?: string;
}

export function AdminDashboardScreen({
  offline = false,
  queuedCount = 0,
  testID,
}: AdminDashboardScreenProps) {
  const { theme } = useTheme();

  return (
    <View
      testID={testID}
      style={{
        padding: spacing.x3,
        paddingTop: spacing.x4,
        gap: spacing.x3,
        backgroundColor: theme.canvas,
      }}
    >
      {offline ? (
        <View style={{ gap: spacing.x2 }}>
          <ConnectivityBanner
            isOffline
            queuedCount={queuedCount}
            testID={`${testID}-connectivity`}
          />
          <OutboxStatusCard
            state="offline"
            pendingCount={queuedCount}
            testID={`${testID}-outbox`}
          />
        </View>
      ) : null}

      <KCard testID={`${testID}-overview`}>
        <Text style={[typography.heading, { color: theme.textPrimary }]}>
          Operations overview
        </Text>
        <Text
          style={[
            typography.body,
            { color: theme.textSecondary, marginTop: spacing.x1 },
          ]}
        >
          Dispatch and payment reconciliation
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x3,
          }}
        >
          <KBadge label="3 dispatch offers awaiting" tone="warning" />
          <KBadge label="2 payments to reconcile" tone="info" />
        </View>
      </KCard>

      <BentoGrid columns={2} testID={`${testID}-operations`}>
        <BentoTile
          title="Dispatch queue"
          subtitle="3 offers awaiting assignment"
          testID={`${testID}-dispatch`}
        />
        <BentoTile
          title="Payment reconciliation"
          subtitle="2 provider confirmations to review"
          testID={`${testID}-reconciliation`}
        />
        <BentoTile
          title="Queue & offline telemetry"
          subtitle={
            offline
              ? `${queuedCount} operations preserved for sync`
              : 'All queues connected'
          }
          testID={`${testID}-telemetry`}
        />
        <BentoTile
          title="Network health"
          subtitle={offline ? 'Offline simulation active' : '12 corridors online'}
          testID={`${testID}-network`}
        />
      </BentoGrid>

      <KCard testID={`${testID}-emergency`}>
        <Text style={[typography.title, { color: theme.textPrimary }]}>
          Emergency & incident oversight
        </Text>
        <View style={{ marginTop: spacing.x2 }}>
          <KBadge label="1 open incident" tone="danger" />
        </View>
        <Text
          style={[
            typography.body,
            { color: theme.textSecondary, marginTop: spacing.x2 },
          ]}
        >
          Monitor SOS response status and review active safety reports.
        </Text>
      </KCard>
    </View>
  );
}

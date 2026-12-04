import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { BentoGrid } from '../../components/bento/BentoGrid';
import { BentoTile } from '../../components/bento/BentoTile';
import { RoleHeroCard } from '../../components/bento/RoleHeroCard';
import { ConnectivityBanner } from '../../components/feedback/ConnectivityBanner';
import { OutboxStatusCard } from '../../components/feedback/OutboxStatusCard';
import { KButton, KSkeleton, KStateView } from '../../components/ui/primitives';
import { StatusPill } from '../../components/financial/primitives';

export type PassengerTripState =
  | 'idle_booking'
  | 'driver_assigned'
  | 'in_progress'
  | 'pending_payment'
  | 'queued_offline'
  | 'payment_secured'
  | 'journey_complete';

export type PassengerHubDisplayState =
  | 'loading'
  | 'empty'
  | 'offline'
  | 'error'
  | 'success';

export interface PassengerHubProps {
  tripState: PassengerTripState;
  displayState?: PassengerHubDisplayState;
  offlineQueuedCount?: number;
  isOffline?: boolean;
  errorMessage?: string;
  onBook?: () => void;
  onPayments?: () => void;
  onLanguage?: () => void;
  onCommunity?: () => void;
  onHelpline?: () => void;
  onRefreshOutbox?: () => void;
  testID?: string;
}

const TRIP_COPY: Record<
  PassengerTripState,
  { title: string; subtitle: string; status: 'pending' | 'succeeded' | 'queued' | 'success' }
> = {
  idle_booking: {
    title: 'Where are you going?',
    subtitle: 'Choose a destination to begin.',
    status: 'pending',
  },
  driver_assigned: {
    title: 'Driver assigned',
    subtitle: 'Your ride is being prepared.',
    status: 'pending',
  },
  in_progress: {
    title: 'Journey in progress',
    subtitle: 'Follow your active trip here.',
    status: 'pending',
  },
  pending_payment: {
    title: 'Payment pending',
    subtitle: 'Confirm or reconcile your fare payment.',
    status: 'pending',
  },
  queued_offline: {
    title: 'Journey queued',
    subtitle: 'Your action is preserved for retry.',
    status: 'queued',
  },
  payment_secured: {
    title: 'Payment secured',
    subtitle: 'Your trip payment is verified.',
    status: 'succeeded',
  },
  journey_complete: {
    title: 'Journey complete',
    subtitle: 'Review your completed trip.',
    status: 'success',
  },
};

export function PassengerHubScreen({
  tripState,
  displayState = 'success',
  offlineQueuedCount = 0,
  isOffline = false,
  errorMessage,
  onBook,
  onPayments,
  onLanguage,
  onCommunity,
  onHelpline,
  onRefreshOutbox,
  testID,
}: PassengerHubProps) {
  const { theme } = useTheme();
  if (displayState === 'loading') {
    return (
      <View testID={testID} style={{ padding: spacing.x4, gap: spacing.x3 }}>
        <KSkeleton height={176} testID={`${testID}-skeleton`} />
        <KSkeleton height={96} />
      </View>
    );
  }
  if (displayState === 'empty' || displayState === 'error') {
    return (
      <View testID={testID}>
        <KStateView
          state={displayState}
          title={displayState === 'empty' ? 'No active trip' : 'Passenger hub unavailable'}
          description={displayState === 'error' ? errorMessage : 'Start a booking when ready.'}
          onRetry={displayState === 'error' ? onRefreshOutbox : onBook}
        />
      </View>
    );
  }
  const copy = TRIP_COPY[tripState];
  const activeTrip = tripState !== 'idle_booking';
  return (
    <View testID={testID} style={{ backgroundColor: theme.canvas, padding: spacing.x3 }}>
      {isOffline ? (
        <View style={{ marginBottom: spacing.x3 }}>
          <ConnectivityBanner
            isOffline
            queuedCount={offlineQueuedCount}
            onRefresh={onRefreshOutbox}
            testID={`${testID}-connectivity`}
          />
        </View>
      ) : null}
      {displayState === 'offline' ? (
        <View style={{ marginBottom: spacing.x3 }}>
          <OutboxStatusCard
            state="offline"
            pendingCount={offlineQueuedCount}
            testID={`${testID}-outbox`}
          />
        </View>
      ) : null}
      <RoleHeroCard
        role="passenger"
        title={copy.title}
        subtitle={copy.subtitle}
        status={<StatusPill status={copy.status} />}
        action={
          !activeTrip && onBook ? (
            <KButton
              label="Book a trip"
              onPress={onBook}
              testID={`${testID}-book`}
              style={{ minHeight: touchTargets.primaryMin }}
            />
          ) : undefined
        }
        testID={`${testID}-hero`}
      />
      <View style={{ height: spacing.x3 }} />
      <BentoGrid testID={`${testID}-bento`}>
        <BentoTile title="Payments" subtitle="Trip and allowance" onPress={onPayments} testID={`${testID}-payments`} />
        <BentoTile title="Language" subtitle="Bundle and dialect" onPress={onLanguage} testID={`${testID}-language`} />
        <BentoTile title="Community" subtitle="Updates and follows" onPress={onCommunity} testID={`${testID}-community`} />
        <BentoTile title="Helpline" subtitle="Safety and complaints" onPress={onHelpline} testID={`${testID}-helpline`} />
      </BentoGrid>
      {displayState === 'success' && tripState === 'journey_complete' ? (
        <Text
          testID={`${testID}-success`}
          style={[typography.caption, { color: theme.success, marginTop: spacing.x3 }]}
        >
          Success
        </Text>
      ) : null}
    </View>
  );
}

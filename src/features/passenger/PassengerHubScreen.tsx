import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { SemanticTheme } from '../../theme/tokens';
import { BentoGrid } from '../../components/bento/BentoGrid';
import { BentoTile } from '../../components/bento/BentoTile';
import { ConnectivityBanner } from '../../components/feedback/ConnectivityBanner';
import { OutboxStatusCard } from '../../components/feedback/OutboxStatusCard';
import {
  KBadge,
  KButton,
  KCard,
  KSkeleton,
  KStateView,
} from '../../components/ui/primitives';
import { StatusPill } from '../../components/financial/primitives';
import type { LocaleMetadata, PassengerOrder } from '../../client/types';
import { LanguageChip } from '../i18n/LanguageChip';

export type PassengerTripState =
  | 'idle_booking'
  | 'driver_assigned'
  | 'in_progress'
  | 'pending_payment'
  | 'queued_offline'
  | 'payment_secured'
  | 'journey_complete'
  | 'cancelled';

export type PassengerHubDisplayState =
  | 'loading'
  | 'empty'
  | 'offline'
  | 'error'
  | 'success';

export type PassengerVehicleTier =
  | 'BODA_BODA'
  | 'SMALL_CAR_TAXI'
  | 'MINIBUS_BUS'
  | 'CARGO_LORRY';

export type PassengerTerrainType = 'PAVED' | 'GRAVEL' | 'MUD_TRACK';
export type PassengerOrderMode = 'NORMAL' | 'EMERGENCY';
export type PassengerBroadcastState =
  | 'loading'
  | 'empty'
  | 'ready'
  | 'offline_queued'
  | 'error'
  | 'confirmed';

export interface PassengerBookingDraft {
  pickup: string;
  destination: string;
  vehicleTier: PassengerVehicleTier;
  terrainType: PassengerTerrainType;
  orderMode: PassengerOrderMode;
}

export interface PassengerBookingEstimate {
  tripDistanceMeters: number;
  pickupDistanceMeters: number | null;
  tripEtaMinutes: number;
  pickupEtaMinutes: number | null;
  fare: {
    currency: string;
    baseMinor: number;
    terrainAdjustmentMinor: number;
    totalMinor: number;
  };
  fareByTierMinor?: Partial<Record<PassengerVehicleTier, number>>;
  terrainAdjustmentsMinor?: Partial<Record<PassengerTerrainType, number>>;
}

export interface PassengerBookingTelemetry {
  h3Cell?: string;
  bleSignalDbm?: number;
  nearbyUnits?: number;
}

export interface PassengerHubProps {
  tripState: PassengerTripState;
  displayState?: PassengerHubDisplayState;
  offlineQueuedCount?: number;
  isOffline?: boolean;
  bookingDraft?: PassengerBookingDraft;
  bookingState?: PassengerBroadcastState;
  bookingError?: string;
  estimate?: PassengerBookingEstimate;
  liveOrder?: PassengerOrder;
  telemetry?: PassengerBookingTelemetry;
  previewOnly?: boolean;
  errorMessage?: string;
  onBook?: (draft: PassengerBookingDraft) => void | Promise<void>;
  onQuote?: (draft: PassengerBookingDraft) => Promise<PassengerBookingEstimate>;
  onCancelTrip?: () => void | Promise<void>;
  onBookingDraftChange?: (draft: PassengerBookingDraft) => void;
  onPayments?: () => void;
  onLanguage?: () => void;
  onCommunity?: () => void;
  onHelpline?: () => void;
  onRefreshOutbox?: () => void;
  activeLocale?: LocaleMetadata;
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
  cancelled: {
    title: 'Order cancelled',
    subtitle: 'This passenger order was cancelled.',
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

const DEFAULT_BOOKING_DRAFT: PassengerBookingDraft = {
  pickup: '',
  destination: '',
  vehicleTier: 'BODA_BODA',
  terrainType: 'PAVED',
  orderMode: 'NORMAL',
};

const RIDE_TIERS: Array<{
  id: PassengerVehicleTier;
  label: string;
  icon: string;
  description: string;
  capacity: string;
  etaMinutes: number;
}> = [
  {
    id: 'BODA_BODA',
    label: 'Boda-Boda',
    icon: '🛵',
    description: 'Motorcycle transport',
    capacity: '1 pax',
    etaMinutes: 3,
  },
  {
    id: 'SMALL_CAR_TAXI',
    label: 'Small Car-Taxi',
    icon: '🚕',
    description: 'Private car transport',
    capacity: '4 pax',
    etaMinutes: 6,
  },
  {
    id: 'MINIBUS_BUS',
    label: 'Minibus / Bus',
    icon: '🚌',
    description: 'Shared or group transport',
    capacity: '14 pax',
    etaMinutes: 9,
  },
  {
    id: 'CARGO_LORRY',
    label: 'Cargo Lorry',
    icon: '🚚',
    description: 'Goods and cargo transport',
    capacity: '3.5 t',
    etaMinutes: 14,
  },
];

const TERRAIN_OPTIONS: Array<{
  id: PassengerTerrainType;
  label: string;
  icon: string;
  etaAdjustmentMinutes: number;
}> = [
  { id: 'PAVED', label: 'Paved', icon: '🛣️', etaAdjustmentMinutes: 0 },
  { id: 'GRAVEL', label: 'Gravel', icon: '🪨', etaAdjustmentMinutes: 2 },
  { id: 'MUD_TRACK', label: 'Mud track', icon: '🟫', etaAdjustmentMinutes: 5 },
];

const ORDER_MODES: Array<{
  id: PassengerOrderMode;
  label: string;
}> = [
  { id: 'NORMAL', label: 'Normal' },
  { id: 'EMERGENCY', label: 'Emergency' },
];

export function PassengerHubScreen({
  tripState,
  displayState = 'success',
  offlineQueuedCount = 0,
  isOffline = false,
  bookingDraft = DEFAULT_BOOKING_DRAFT,
  bookingState = 'empty',
  bookingError,
  estimate,
  liveOrder,
  telemetry,
  previewOnly = false,
  errorMessage,
  onBook,
  onQuote,
  onCancelTrip,
  onBookingDraftChange,
  onPayments,
  onLanguage,
  onCommunity,
  onHelpline,
  onRefreshOutbox,
  activeLocale,
  testID,
}: PassengerHubProps) {
  const { theme } = useTheme();
  const [sosAlertVisible, setSosAlertVisible] = useState(false);
  const [quotedEstimate, setQuotedEstimate] = useState<PassengerBookingEstimate>();
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [journeyView, setJourneyView] = useState<'booking' | 'live'>(
    tripState === 'idle_booking' ? 'booking' : 'live',
  );
  const displayedEstimate = quotedEstimate ?? estimate;
  const updateDraft = (patch: Partial<PassengerBookingDraft>) => {
    setQuotedEstimate(undefined);
    setQuoteError(undefined);
    onBookingDraftChange?.({ ...bookingDraft, ...patch });
  };
  const requestQuote = async () => {
    if (!onQuote) return;
    setQuoteBusy(true);
    setQuoteError(undefined);
    try {
      setQuotedEstimate(await onQuote(bookingDraft));
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : 'Quote request failed.');
    } finally {
      setQuoteBusy(false);
    }
  };
  const submitBooking = async () => {
    if (!onBook) return;
    setActionError(undefined);
    try {
      await onBook(bookingDraft);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Passenger order request failed.');
    }
  };
  const cancelBooking = async () => {
    if (!onCancelTrip) return;
    setActionError(undefined);
    try {
      await onCancelTrip();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Passenger order cancellation failed.');
    }
  };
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
          onRetry={
            displayState === 'error'
              ? onRefreshOutbox
              : onBook
                ? () => onBook(bookingDraft)
                : undefined
          }
        />
      </View>
    );
  }
  const copy = TRIP_COPY[tripState];
  const activeTrip = tripState !== 'idle_booking';
  const routeSelected =
    bookingDraft.pickup.trim().length > 0 &&
    bookingDraft.destination.trim().length > 0;
  const bookingStateCopy: Record<
    PassengerBroadcastState,
    { label: string; description: string; color: string }
  > = {
    loading: {
      label: 'Preparing broadcast',
      description: 'Preparing the pre-acceptance trip and pickup details.',
      color: theme.info,
    },
    empty: {
      label: 'No route or broadcast selected',
      description: 'Enter pickup and destination to preview a route.',
      color: theme.textSecondary,
    },
    ready: {
      label: 'Route ready',
      description: 'Review the pre-acceptance estimate before requesting a ride.',
      color: theme.info,
    },
    offline_queued: {
      label: 'Offline / queued',
      description: previewOnly
        ? 'Preview state only: local persistence is not connected here.'
        : 'Saved in the durable outbox. The order will be submitted when the connection returns.',
      color: theme.warning,
    },
    error: {
      label: 'Request needs attention',
      description: bookingError ?? 'Enter both pickup and destination, then try again.',
      color: theme.danger,
    },
    confirmed: {
      label: 'Broadcast confirmed',
      description: previewOnly
        ? 'Preview state only: no request was sent to the KONA backend.'
        : 'Order saved by KONA and awaiting payment or a separate dispatch integration.',
      color: theme.success,
    },
  };
  const stateCopy = bookingStateCopy[bookingState];
  return (
    <View testID={testID} style={{ backgroundColor: theme.canvas, padding: spacing.x2 }}>
      <View
        testID={`${testID}-top-header`}
        accessibilityLabel="KONA passenger console"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: spacing.x2,
          minHeight: 56,
          padding: spacing.x2,
          marginBottom: spacing.x2,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: radii.md,
          backgroundColor: theme.surface,
        }}
      >
        <View
          accessibilityElementsHidden
          style={{
            width: 36,
            height: 36,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: radii.sm,
            backgroundColor: theme.primary,
          }}
        >
          <Text style={[typography.label, { color: theme.textInverse }]}>K</Text>
        </View>
        <View style={{ flexGrow: 1, minWidth: 138 }}>
          <Text style={[typography.label, { color: theme.textPrimary }]}>KONA</Text>
          <Text
            style={[
              typography.caption,
              typography.mono,
              { color: theme.textSecondary, fontSize: 9, lineHeight: 12 },
            ]}
          >
            RESILIENT TRANSPORT OS · PASSENGER
          </Text>
        </View>
        <View
          testID={`${testID}-header-connectivity`}
          style={{
            minHeight: 30,
            justifyContent: 'center',
            paddingHorizontal: spacing.x2,
            borderWidth: 1,
            borderColor: isOffline ? theme.warning : theme.info,
            borderRadius: radii.pill,
            backgroundColor: theme.surfaceRaised,
          }}
        >
          <Text
            style={[
              typography.caption,
              { color: isOffline ? theme.warning : theme.info },
            ]}
          >
            {isOffline
              ? `OFFLINE · ${offlineQueuedCount} QUEUED`
              : previewOnly
                ? 'H3 PREVIEW'
                : telemetry?.h3Cell
                  ? 'H3 LIVE SYNC'
                  : 'H3 LOCATING'}
          </Text>
        </View>
        {activeLocale ? (
          <LanguageChip
            locale={activeLocale}
            onPress={onLanguage ?? (() => undefined)}
            testID={`${testID}-language-chip`}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Trigger SOS preview alert"
          onPress={() => setSosAlertVisible(true)}
          testID={`${testID}-header-sos`}
          style={{
            minWidth: 56,
            minHeight: touchTargets.minimum,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.x2,
            borderRadius: radii.md,
            backgroundColor: theme.emergency,
          }}
        >
          <Text style={[typography.label, { color: theme.canvas }]}>SOS</Text>
        </Pressable>
      </View>
      {isOffline ? (
        <View style={{ marginBottom: spacing.x2 }}>
          <ConnectivityBanner
            isOffline
            queuedCount={offlineQueuedCount}
            onRefresh={onRefreshOutbox}
            testID={`${testID}-connectivity`}
          />
        </View>
      ) : null}
      {displayState === 'offline' ? (
        <View style={{ marginBottom: spacing.x2 }}>
          <OutboxStatusCard
            state="offline"
            pendingCount={offlineQueuedCount}
            testID={`${testID}-outbox`}
          />
        </View>
      ) : null}
      {sosAlertVisible ? (
        <View
          testID={`${testID}-sos-alert`}
          accessibilityRole="alert"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.x2,
            padding: spacing.x2,
            marginBottom: spacing.x2,
            borderWidth: 1,
            borderColor: theme.emergency,
            borderRadius: radii.md,
            backgroundColor: theme.surface,
          }}
        >
          <View style={{ flex: 1, minWidth: 170 }}>
            <Text style={[typography.label, { color: theme.emergency }]}>
              {previewOnly ? 'SOS alert · Preview only' : 'SOS request ready'}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              {previewOnly
                ? 'No emergency request was sent. Open Helpline for support.'
                : 'Open Helpline to send an authenticated emergency request.'}
            </Text>
          </View>
          {onHelpline ? (
            <Pressable
              accessibilityRole="button"
              onPress={onHelpline}
              testID={`${testID}-sos-alert-helpline`}
              style={{
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x2,
              }}
            >
              <Text style={[typography.label, { color: theme.info }]}>
                Open Helpline
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss SOS preview alert"
            onPress={() => setSosAlertVisible(false)}
            testID={`${testID}-sos-alert-dismiss`}
            style={{
              minWidth: touchTargets.minimum,
              minHeight: touchTargets.minimum,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radii.md,
              backgroundColor: theme.surfaceRaised,
            }}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              Dismiss
            </Text>
          </Pressable>
        </View>
      ) : null}
      <KCard
        testID={`${testID}-telemetry`}
        style={{
          padding: 0,
          marginBottom: spacing.x2,
          overflow: 'hidden',
          borderColor: theme.borderStrong,
        }}
      >
        <H3TelemetryMap
          testID={testID}
          theme={theme}
          telemetry={telemetry}
          estimate={displayedEstimate}
          routeSelected={routeSelected}
          isOffline={isOffline}
          previewOnly={previewOnly}
        />
      </KCard>
      <JourneySwitcher
        testID={testID}
        journeyView={journeyView}
        onChange={setJourneyView}
        theme={theme}
      />
      <View
        testID={`${testID}-hero`}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.x2,
          paddingHorizontal: spacing.x1,
          marginBottom: spacing.x2,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            Passenger console
          </Text>
          <Text
            testID={`${testID}-hero-title`}
            style={[typography.title, { color: theme.textPrimary }]}
          >
            {journeyView === 'live' && !activeTrip ? 'No live trip yet' : copy.title}
          </Text>
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            {journeyView === 'live' && !activeTrip
              ? 'Your live-trip details appear after a ride is accepted.'
              : copy.subtitle}
          </Text>
        </View>
        <StatusPill status={copy.status} />
      </View>
      {journeyView === 'booking' ? (
        <>
      <KCard
        testID={`${testID}-route`}
        style={{ padding: spacing.x3, marginBottom: spacing.x2 }}
      >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            Pickup & dropoff
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.x2,
              marginTop: spacing.x2,
            }}
          >
            <View
              accessibilityElementsHidden
              style={{
                width: 12,
                height: 12,
                borderRadius: radii.pill,
                backgroundColor: theme.info,
              }}
            />
            <TextInput
              accessibilityLabel="Pickup location"
              placeholder="Pickup location"
              placeholderTextColor={theme.textSecondary}
              value={bookingDraft.pickup}
              onChangeText={(pickup) => updateDraft({ pickup })}
              testID={`${testID}-pickup`}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: touchTargets.minimum,
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
                color: theme.textPrimary,
                paddingHorizontal: spacing.x3,
              }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.x2,
              marginTop: spacing.x2,
            }}
          >
            <View
              accessibilityElementsHidden
              style={{
                width: 12,
                height: 12,
                borderRadius: radii.pill,
                backgroundColor: theme.focusRing,
              }}
            />
            <TextInput
              accessibilityLabel="Destination location"
              placeholder="Dropoff location"
              placeholderTextColor={theme.textSecondary}
              value={bookingDraft.destination}
              onChangeText={(destination) => updateDraft({ destination })}
              testID={`${testID}-destination`}
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: touchTargets.minimum,
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
                color: theme.textPrimary,
                paddingHorizontal: spacing.x3,
              }}
            />
          </View>
      </KCard>
      <KCard
        testID={`${testID}-ride-tiers`}
        style={{ padding: spacing.x3, marginBottom: spacing.x2 }}
      >
        <OrderModeSelector
          testID={testID}
          value={bookingDraft.orderMode}
          onChange={(orderMode) => updateDraft({ orderMode })}
          theme={theme}
        />
        <Text
          style={[
            typography.title,
            { color: theme.textPrimary, marginTop: spacing.x3 },
          ]}
        >
          Ride & fleet tier
        </Text>
        <Text
          style={[
            typography.caption,
            { color: theme.textSecondary, marginTop: spacing.x1 },
          ]}
        >
          Choose a vehicle for your booking.
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          {RIDE_TIERS.map((tier) => {
            const selected = bookingDraft.vehicleTier === tier.id;
            const tierFare =
              displayedEstimate?.fareByTierMinor?.[tier.id] ??
              (selected ? displayedEstimate?.fare.totalMinor : undefined);
            return (
              <Pressable
                key={tier.id}
                accessibilityRole="button"
                accessibilityLabel={`${tier.label}, ${tier.id}, ${tier.capacity}, ${tier.etaMinutes} minute pickup${tierFare === undefined ? '' : `, estimated ${formatMinorFare(tierFare, displayedEstimate?.fare.currency ?? 'KES')}`}`}
                accessibilityState={{ selected }}
                onPress={() => updateDraft({ vehicleTier: tier.id })}
                testID={`${testID}-tier-${tier.id}`}
                style={{
                  minWidth: touchTargets.minimum,
                  minHeight: 116,
                  flexBasis: '47%',
                  flexGrow: 1,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? theme.info : theme.border,
                  borderRadius: radii.md,
                  backgroundColor: selected ? theme.surfaceRaised : theme.surface,
                  padding: spacing.x2,
                }}
              >
                <View
                  style={[
                    {
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: spacing.x1,
                      marginBottom: spacing.x1,
                    },
                  ]}
                >
                  <View
                    accessibilityElementsHidden
                    style={{
                      width: 34,
                      height: 34,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: radii.md,
                      backgroundColor: theme.canvas,
                    }}
                  >
                    <Text style={{ fontSize: 22 }}>{tier.icon}</Text>
                  </View>
                  <Text
                    style={[
                      typography.caption,
                      typography.mono,
                      { color: theme.secondary },
                    ]}
                  >
                    {`${tier.etaMinutes} min`}
                  </Text>
                </View>
                <Text
                  style={[
                    typography.label,
                    { color: selected ? theme.info : theme.textPrimary },
                  ]}
                >
                  {tier.label}
                </Text>
                <Text
                  style={[
                    typography.caption,
                    typography.mono,
                    { color: theme.textSecondary, fontSize: 10, lineHeight: 14 },
                  ]}
                >
                  {tier.id}
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: spacing.x1,
                    marginTop: spacing.x1,
                  }}
                >
                  <Text style={[typography.caption, { color: theme.textSecondary }]}>
                    {tier.capacity}
                  </Text>
                  <Text
                    style={[
                      typography.caption,
                      typography.mono,
                      { color: selected ? theme.info : theme.textPrimary },
                    ]}
                  >
                    {tierFare === undefined
                      ? 'Route estimate'
                      : formatMinorFare(tierFare, displayedEstimate?.fare.currency ?? 'KES')}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text
          testID={`${testID}-tier-selected`}
          style={[
            typography.caption,
            { color: theme.textSecondary, marginTop: spacing.x1 },
          ]}
        >
          {`Selected fleet tier: ${RIDE_TIERS.find((tier) => tier.id === bookingDraft.vehicleTier)?.label ?? 'Boda-Boda'}`}
        </Text>
        <Text
          style={[
            typography.label,
            { color: theme.textPrimary, marginTop: spacing.x2 },
          ]}
        >
          Terrain
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x1,
          }}
        >
          {TERRAIN_OPTIONS.map((terrain) => {
            const selected = bookingDraft.terrainType === terrain.id;
            const terrainFare =
              displayedEstimate?.terrainAdjustmentsMinor?.[terrain.id] ??
              (selected ? displayedEstimate?.fare.terrainAdjustmentMinor : undefined);
            return (
              <Pressable
                key={terrain.id}
                accessibilityRole="button"
                accessibilityLabel={`${terrain.label} terrain, ${terrain.etaAdjustmentMinutes} minute impact${terrainFare === undefined ? '' : `, ${terrainFare === 0 ? 'no fare surcharge' : `additional ${formatMinorFare(terrainFare, displayedEstimate?.fare.currency ?? 'KES')}`}`}`}
                accessibilityState={{ selected }}
                onPress={() => updateDraft({ terrainType: terrain.id })}
                testID={`${testID}-terrain-${terrain.id}`}
                style={{
                  minWidth: 68,
                  minHeight: 92,
                  flexBasis: '30%',
                  flexGrow: 1,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? theme.secondary : theme.border,
                  borderRadius: radii.md,
                  backgroundColor: selected ? theme.surfaceRaised : theme.surface,
                  paddingHorizontal: spacing.x2,
                  paddingVertical: spacing.x1,
                  justifyContent: 'center',
                }}
              >
                <Text
                  accessibilityElementsHidden
                  style={{ fontSize: 20, marginBottom: spacing.x1 }}
                >
                  {terrain.icon}
                </Text>
                <Text
                  style={[
                    typography.label,
                    {
                      color: selected ? theme.secondary : theme.textPrimary,
                      fontSize: 13,
                    },
                  ]}
                >
                  {terrain.label}
                </Text>
                <Text
                  style={[
                    typography.caption,
                    typography.mono,
                    { color: theme.textSecondary, fontSize: 10, lineHeight: 14 },
                  ]}
                >
                  {`+${terrain.etaAdjustmentMinutes} min`}
                </Text>
                <Text
                  style={[
                    typography.caption,
                    { color: theme.textSecondary, fontSize: 10, lineHeight: 14 },
                  ]}
                >
                  {terrainFare === undefined
                    ? 'Route fare'
                    : terrainFare === 0
                      ? 'No surcharge'
                      : `+${formatMinorFare(terrainFare, displayedEstimate?.fare.currency ?? 'KES')}`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </KCard>
      <KCard
        testID={`${testID}-broadcast`}
        style={{ padding: spacing.x3, marginBottom: spacing.x2 }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.x2,
          }}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            Pre-acceptance broadcast
          </Text>
          <KBadge
            label={stateCopy.label}
            tone={
              bookingState === 'error'
                ? 'danger'
                : bookingState === 'offline_queued'
                  ? 'warning'
                  : bookingState === 'confirmed'
                    ? 'success'
                    : bookingState === 'ready' || bookingState === 'loading'
                      ? 'info'
                      : 'neutral'
            }
          />
        </View>
        <Text
          testID={`${testID}-broadcast-description`}
          style={[
            typography.body,
            { color: stateCopy.color, marginTop: spacing.x1 },
          ]}
        >
          {stateCopy.description}
        </Text>
        {previewOnly ? (
          <Text
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            Stage preview only; sample route and fare data are not a live quote.
          </Text>
        ) : null}
        {bookingState === 'loading' ? (
          <View style={{ marginTop: spacing.x2 }}>
            <KSkeleton height={touchTargets.minimum} testID={`${testID}-broadcast-loading`} />
          </View>
        ) : null}
        {bookingState === 'empty' ? (
          <Text
            testID={`${testID}-broadcast-empty`}
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x2 },
            ]}
          >
            No route selected yet.
          </Text>
        ) : null}
        {routeSelected && displayedEstimate ? (
          <View
            testID={`${testID}-estimate`}
            style={{
              marginTop: spacing.x2,
              padding: spacing.x2,
              borderRadius: radii.md,
              borderWidth: 1,
              borderColor: theme.info,
              backgroundColor: theme.surfaceRaised,
              gap: spacing.x2,
            }}
          >
            <Text style={[typography.label, { color: theme.info }]}>
              {quotedEstimate ? 'Live KONA quote · before driver acceptance' : 'Illustrative estimate before driver acceptance'}
            </Text>
            <Text style={[typography.body, { color: theme.textPrimary }]}>
              {`Trip distance: ${(displayedEstimate.tripDistanceMeters / 1000).toFixed(1)} km`}
            </Text>
            <Text style={[typography.body, { color: theme.textPrimary }]}>
              {displayedEstimate.pickupDistanceMeters === null ||
              displayedEstimate.pickupEtaMinutes === null
                ? 'Pickup distance and ETA: available after driver acceptance'
                : `Pickup distance: ${(displayedEstimate.pickupDistanceMeters / 1000).toFixed(1)} km · ${displayedEstimate.pickupEtaMinutes} min`}
            </Text>
            <Text style={[typography.body, { color: theme.textPrimary }]}>
              {`Trip ETA: ${displayedEstimate.tripEtaMinutes} min`}
            </Text>
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: theme.border,
                paddingTop: spacing.x2,
                gap: spacing.x1,
              }}
            >
              <Text style={[typography.caption, { color: theme.textSecondary }]}>
                {`Base fare: ${formatMinorFare(displayedEstimate.fare.baseMinor, displayedEstimate.fare.currency)}`}
              </Text>
              <Text style={[typography.caption, { color: theme.textSecondary }]}>
                {`Terrain adjustment: ${formatMinorFare(displayedEstimate.fare.terrainAdjustmentMinor, displayedEstimate.fare.currency)}`}
              </Text>
              <Text style={[typography.label, { color: theme.textPrimary }]}>
                {`Estimated total: ${formatMinorFare(displayedEstimate.fare.totalMinor, displayedEstimate.fare.currency)}`}
              </Text>
            </View>
          </View>
        ) : null}
        {quoteError ? (
          <Text
            testID={`${testID}-quote-error`}
            accessibilityRole="alert"
            style={[typography.caption, { color: theme.danger, marginTop: spacing.x2 }]}
          >
            {quoteError}
          </Text>
        ) : null}
        {actionError ? (
          <Text
            testID={`${testID}-action-error`}
            accessibilityRole="alert"
            style={[typography.caption, { color: theme.danger, marginTop: spacing.x2 }]}
          >
            {actionError}
          </Text>
        ) : null}
        {bookingState === 'offline_queued' ? (
          <View style={{ marginTop: spacing.x2 }}>
            <KBadge
              label={`Offline · ${offlineQueuedCount} queued`}
              tone="warning"
              style={{ borderColor: theme.warning }}
            />
          </View>
        ) : null}
        {!activeTrip && routeSelected && onQuote ? (
          <View style={{ marginTop: spacing.x2 }}>
            <KButton
              label="Get live quote"
              tone="secondary"
              onPress={() => void requestQuote()}
              loading={quoteBusy}
              testID={`${testID}-quote`}
            />
          </View>
        ) : null}
        {!activeTrip && onBook ? (
          <View style={{ marginTop: spacing.x2 }}>
            <KButton
              label={
                bookingDraft.orderMode === 'EMERGENCY'
                  ? 'Request emergency ride'
                  : 'Request ride'
              }
              onPress={() => void submitBooking()}
              loading={bookingState === 'loading'}
              testID={`${testID}-book`}
              style={{
                width: '100%',
                minHeight: touchTargets.primaryMin,
                borderColor:
                  bookingDraft.orderMode === 'EMERGENCY'
                    ? theme.emergency
                    : theme.primary,
              }}
            />
          </View>
        ) : null}
      </KCard>
      <KCard
        testID={`${testID}-fallback`}
        style={{
          padding: spacing.x3,
          marginBottom: spacing.x2,
          borderColor: isOffline ? theme.warning : theme.border,
        }}
      >
        <View
          style={[
            {
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.x2,
            },
          ]}
        >
          <View style={{ flex: 1, minWidth: 140 }}>
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              {isOffline ? 'Offline booking' : 'Low-connectivity fallback'}
            </Text>
            <Text
              style={[
                typography.caption,
                { color: theme.textSecondary, marginTop: spacing.x1 },
              ]}
            >
              USSD *384*88# · SMS fallback available
            </Text>
          </View>
          <View
            style={{
              minHeight: touchTargets.minimum,
              justifyContent: 'center',
              paddingHorizontal: spacing.x2,
              borderRadius: radii.md,
              backgroundColor: theme.surfaceRaised,
            }}
          >
            <Text
              style={[
                typography.caption,
                typography.mono,
                { color: isOffline ? theme.warning : theme.secondary },
              ]}
            >
              {isOffline ? `${offlineQueuedCount} QUEUED` : 'SMS READY'}
            </Text>
          </View>
        </View>
      </KCard>
        </>
      ) : (
        <KCard
          testID={`${testID}-live-trip`}
          style={{ marginBottom: spacing.x2 }}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            {activeTrip ? copy.title : 'No active trip'}
          </Text>
          <Text
            style={[
              typography.body,
              { color: theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            {activeTrip
              ? copy.subtitle
              : 'Your trip status and pickup details appear here after a driver accepts.'}
          </Text>
          <View style={{ marginTop: spacing.x2 }}>
            <StatusPill
              status={activeTrip ? copy.status : isOffline ? 'queued' : 'pending'}
            />
          </View>
          {activeTrip ? (
            <View
              testID={`${testID}-live-details`}
              style={{
                marginTop: spacing.x3,
                padding: spacing.x3,
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
                gap: spacing.x2,
              }}
            >
              <Text testID={`${testID}-live-proximity`} style={[typography.body, { color: theme.textPrimary }]}>
                {displayedEstimate?.pickupDistanceMeters !== null &&
                displayedEstimate?.pickupDistanceMeters !== undefined &&
                displayedEstimate.pickupEtaMinutes !== null
                  ? `Driver proximity: ${(displayedEstimate.pickupDistanceMeters / 1000).toFixed(1)} km · ${displayedEstimate.pickupEtaMinutes} min`
                  : 'Driver proximity: awaiting driver acceptance'}
              </Text>
              {liveOrder ? (
                <>
                  <Text
                    testID={`${testID}-live-order`}
                    style={[typography.caption, typography.mono, { color: theme.textSecondary }]}
                  >
                    {`Order ${liveOrder.order_id} · ${liveOrder.status}`}
                  </Text>
                  <Text style={[typography.caption, { color: theme.textSecondary }]}>
                    {liveOrder.active_driver_id
                      ? `Driver ID: ${liveOrder.active_driver_id}`
                      : 'Dispatch is a separate integration; no driver assigned yet.'}
                  </Text>
                </>
              ) : null}
              <Text style={[typography.caption, typography.mono, { color: theme.info }]}>
                {`H3 ${telemetry?.h3Cell ?? 'Locating'} · BLE ${telemetry?.bleSignalDbm ?? '—'} dBm`}
              </Text>
              <Text testID={`${testID}-live-payment`} style={[typography.caption, { color: theme.textSecondary }]}>
                {tripState === 'pending_payment'
                  ? 'Payment: M-Pesa STK pending'
                  : tripState === 'payment_secured'
                    ? 'Payment: secured · receipt available'
                    : tripState === 'journey_complete'
                      ? 'Payment: closed-loop receipt ready'
                      : 'Payment: fare settles after trip confirmation'}
              </Text>
              {onPayments ? (
                <KButton
                  label="Open payments"
                  tone="secondary"
                  onPress={onPayments}
                  testID={`${testID}-live-payments`}
                />
              ) : null}
              {onCancelTrip &&
              (liveOrder?.status === 'pending_payment' ||
                liveOrder?.status === 'awaiting_driver') ? (
                <KButton
                  label="Cancel passenger order"
                  tone="secondary"
                  onPress={() => void cancelBooking()}
                  testID={`${testID}-cancel-order`}
                  style={{ borderColor: theme.emergency }}
                />
              ) : null}
            </View>
          ) : null}
        </KCard>
      )}
      <BentoGrid testID={`${testID}-bento`}>
        <BentoTile title="Payments" subtitle="Trip and allowance" onPress={onPayments} testID={`${testID}-payments`} />
        <BentoTile title="Language" subtitle="Bundle and dialect" onPress={onLanguage} testID={`${testID}-language`} />
        <BentoTile title="Community" subtitle="Updates and follows" onPress={onCommunity} testID={`${testID}-community`} />
        <BentoTile title="Helpline" subtitle="Safety and complaints" onPress={onHelpline} testID={`${testID}-helpline`} />
      </BentoGrid>
      {onHelpline ? (
        <View style={{ marginTop: spacing.x3 }}>
          <KButton
            label="Safety & SOS"
            onPress={onHelpline}
            tone="secondary"
            testID={`${testID}-sos`}
            style={{ borderColor: theme.emergency }}
          />
        </View>
      ) : null}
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

function formatMinorFare(amountMinor: number, currency: string): string {
  return `${currency} ${(amountMinor / 100).toFixed(2)}`;
}

interface OrderModeSelectorProps {
  testID?: string;
  value: PassengerOrderMode;
  onChange: (mode: PassengerOrderMode) => void;
  theme: SemanticTheme;
}

function OrderModeSelector({
  testID,
  value,
  onChange,
  theme,
}: OrderModeSelectorProps) {
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: spacing.x1,
        }}
      >
        <Text style={[typography.label, { color: theme.textPrimary }]}>
          Order mode
        </Text>
        <Text style={[typography.caption, { color: theme.secondary }]}>
          {value === 'EMERGENCY' ? 'Priority assistance' : 'Standard dispatch'}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing.x2,
        }}
      >
        {ORDER_MODES.map((mode) => {
          const selected = value === mode.id;
          const accent =
            mode.id === 'EMERGENCY' ? theme.emergency : theme.secondary;
          return (
            <Pressable
              key={mode.id}
              accessibilityRole="button"
              accessibilityLabel={
                mode.id === 'EMERGENCY'
                  ? 'Emergency order mode · priority assistance'
                  : 'Normal order mode · standard dispatch'
              }
              accessibilityState={{ selected }}
              onPress={() => onChange(mode.id)}
              testID={`${testID}-mode-${mode.id}`}
              style={{
                minWidth: touchTargets.minimum,
                minHeight: touchTargets.minimum,
                flexBasis: '47%',
                flexGrow: 1,
                borderWidth: selected ? 2 : 1,
                borderColor: selected ? accent : theme.border,
                borderRadius: radii.md,
                backgroundColor: selected ? theme.surfaceRaised : theme.surface,
                paddingHorizontal: spacing.x3,
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.x2,
              }}
            >
              {selected ? (
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: radii.pill,
                    backgroundColor: accent,
                  }}
                />
              ) : null}
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    typography.label,
                    { color: selected ? accent : theme.textPrimary },
                  ]}
                >
                  {mode.label}
                </Text>
                <Text style={[typography.caption, { color: theme.textSecondary }]}>
                  {mode.id === 'EMERGENCY' ? 'Priority' : 'Standard dispatch'}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

interface JourneySwitcherProps {
  testID?: string;
  journeyView: 'booking' | 'live';
  onChange: (journeyView: 'booking' | 'live') => void;
  theme: SemanticTheme;
}

function JourneySwitcher({
  testID,
  journeyView,
  onChange,
  theme,
}: JourneySwitcherProps) {
  const options: Array<{ id: 'booking' | 'live'; label: string }> = [
    { id: 'booking', label: 'Book Ride' },
    { id: 'live', label: 'Live Trip' },
  ];
  return (
    <View
      testID={`${testID}-journey-switcher`}
      style={{
        flexDirection: 'row',
        gap: spacing.x1,
        padding: spacing.x1,
        marginBottom: spacing.x2,
        borderWidth: 1,
        borderColor: theme.border,
        borderRadius: radii.md,
        backgroundColor: theme.surface,
      }}
    >
      {options.map((option) => {
        const selected = journeyView === option.id;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.id)}
            testID={`${testID}-journey-${option.id}`}
            style={{
              flex: 1,
              minHeight: touchTargets.minimum,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: selected ? theme.info : 'transparent',
              borderRadius: radii.sm,
              backgroundColor: selected ? theme.surfaceRaised : theme.surface,
            }}
          >
            <Text
              style={[
                typography.label,
                { color: selected ? theme.info : theme.textSecondary },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface H3TelemetryMapProps {
  testID?: string;
  theme: SemanticTheme;
  telemetry?: PassengerBookingTelemetry;
  estimate?: PassengerBookingEstimate;
  routeSelected: boolean;
  isOffline: boolean;
  previewOnly: boolean;
}

function H3TelemetryMap({
  testID,
  theme,
  telemetry,
  estimate,
  routeSelected,
  isOffline,
  previewOnly,
}: H3TelemetryMapProps) {
  const routeVisible = routeSelected || previewOnly;
  const distance =
    routeVisible && estimate
      ? `${(estimate.tripDistanceMeters / 1000).toFixed(1)} km`
      : '--';
  const eta =
    routeVisible && estimate ? `${estimate.tripEtaMinutes} min` : '--';
  const units =
    telemetry?.nearbyUnits === undefined
      ? '--'
      : `${telemetry.nearbyUnits} units`;
  const markerStyle = {
    position: 'absolute' as const,
    width: 7,
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: theme.textPrimary,
  };
  const routeSegmentStyle = {
    position: 'absolute' as const,
    height: 2,
    borderRadius: radii.pill,
    backgroundColor: theme.info,
  };

  return (
    <View
      testID={`${testID}-map`}
      accessibilityLabel="Illustrative H3 spatial and route preview"
      style={{
        height: 246,
        overflow: 'hidden',
        backgroundColor: theme.canvas,
      }}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ ...fillAbsolute, overflow: 'hidden' }}
      >
        {[0, 1, 2, 3].map((row) => (
          <View
            key={row}
            style={{
              position: 'absolute',
              top: 13 + row * 46,
              left: row % 2 === 0 ? -8 : 13,
              right: -8,
              height: 54,
              flexDirection: 'row',
              justifyContent: 'space-around',
            }}
          >
            {[0, 1, 2, 3, 4, 5].map((cell) => (
              <Text
                key={`${row}-${cell}`}
                style={{
                  width: 45,
                  color: theme.border,
                  fontSize: 43,
                  lineHeight: 50,
                  textAlign: 'center',
                }}
              >
                ⬡
              </Text>
            ))}
          </View>
        ))}
        <View
          style={{
            position: 'absolute',
            left: '22%',
            top: 66,
            width: 128,
            height: 128,
            borderWidth: 1,
            borderColor: `${theme.secondary}55`,
            borderRadius: radii.pill,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: '28%',
            top: 89,
            width: 82,
            height: 82,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: theme.secondary,
            borderRadius: radii.pill,
          }}
        />
        <Text
          style={{
            position: 'absolute',
            left: '27%',
            top: 89,
            color: theme.info,
            fontSize: 58,
            lineHeight: 66,
          }}
        >
          ⬡
        </Text>
        {routeVisible ? (
          <>
            <View
              style={{
                ...routeSegmentStyle,
                left: '34%',
                top: 130,
                width: '13%',
              }}
            />
            <View
              style={{
                ...routeSegmentStyle,
                left: '45%',
                top: 121,
                width: '12%',
                transform: [{ rotate: '-32deg' }],
              }}
            />
            <View
              style={{
                ...routeSegmentStyle,
                left: '55%',
                top: 106,
                width: '12%',
                transform: [{ rotate: '22deg' }],
              }}
            />
            <View
              style={{
                ...routeSegmentStyle,
                left: '66%',
                top: 118,
                width: '14%',
                transform: [{ rotate: '40deg' }],
              }}
            />
            <View
              style={{
                ...markerStyle,
                left: '33%',
                top: 127,
                width: 12,
                height: 12,
                backgroundColor: theme.info,
              }}
            />
            <View
              style={{
                ...markerStyle,
                left: '79%',
                top: 145,
                width: 12,
                height: 12,
                backgroundColor: theme.primary,
              }}
            />
          </>
        ) : null}
        <View style={{ ...markerStyle, left: '28%', top: 79, backgroundColor: theme.secondary }} />
        <View style={{ ...markerStyle, left: '53%', top: 168, backgroundColor: theme.secondary }} />
        <View style={{ ...markerStyle, left: '72%', top: 76 }} />
        <View style={{ ...markerStyle, left: '82%', top: 177 }} />
      </View>
      <View
        style={{
          position: 'absolute',
          top: spacing.x2,
          left: spacing.x2,
          right: spacing.x2,
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: spacing.x1,
        }}
      >
        <View
          testID={`${testID}-telemetry-h3`}
          style={{
            minHeight: touchTargets.minimum,
            justifyContent: 'center',
            paddingHorizontal: spacing.x2,
            borderWidth: 1,
            borderColor: theme.info,
            borderRadius: radii.md,
            backgroundColor: theme.surfaceRaised,
            flexShrink: 1,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            H3 CELL
          </Text>
          <Text
            style={[
              typography.caption,
              typography.mono,
              { color: theme.info, maxWidth: 132, fontSize: 10, lineHeight: 12 },
            ]}
          >
            {telemetry?.h3Cell ?? 'Awaiting fix'}
          </Text>
        </View>
        <View
          testID={`${testID}-telemetry-ble`}
          style={{
            minHeight: touchTargets.minimum,
            justifyContent: 'center',
            alignItems: 'flex-end',
            paddingHorizontal: spacing.x2,
            borderWidth: 1,
            borderColor: theme.secondary,
            borderRadius: radii.md,
            backgroundColor: theme.surfaceRaised,
            flexShrink: 1,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            {previewOnly ? 'BLE HOMING · PREVIEW' : 'BLE HOMING'}
          </Text>
          <Text
            style={[
              typography.caption,
              typography.mono,
              { color: theme.secondary, maxWidth: 134, fontSize: 10, lineHeight: 12 },
            ]}
          >
            {telemetry?.bleSignalDbm === undefined
              ? `Unavailable · ${isOffline ? 'Offline' : 'Online'}`
              : `${telemetry.bleSignalDbm} dBm · ${isOffline ? 'Offline' : 'Online'}`}
          </Text>
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          left: spacing.x2,
          right: spacing.x2,
          bottom: spacing.x2,
          flexDirection: 'row',
          justifyContent: 'space-around',
          gap: spacing.x1,
          paddingHorizontal: spacing.x1,
          paddingVertical: spacing.x1,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: radii.md,
          backgroundColor: theme.surface,
        }}
      >
        <TelemetryMetric
          testID={`${testID}-telemetry-distance`}
          label="Route"
          value={distance}
          color={theme.info}
          labelColor={theme.textSecondary}
        />
        <TelemetryMetric
          testID={`${testID}-telemetry-eta`}
          label="Pre-accept ETA"
          value={eta}
          color={theme.secondary}
          labelColor={theme.textSecondary}
        />
        <TelemetryMetric
          testID={`${testID}-telemetry-units`}
          label="Nearby units"
          value={units}
          color={theme.success}
          labelColor={theme.textSecondary}
        />
      </View>
    </View>
  );
}

interface TelemetryMetricProps {
  testID: string;
  label: string;
  value: string;
  color: string;
  labelColor: string;
}

function TelemetryMetric({
  testID,
  label,
  value,
  color,
  labelColor,
}: TelemetryMetricProps) {
  return (
    <View
      testID={testID}
      style={{ flex: 1, minWidth: 0, alignItems: 'center' }}
    >
      <Text
        style={[
          typography.caption,
          { color: labelColor, fontSize: 10, lineHeight: 12 },
        ]}
      >
        {label}
      </Text>
      <Text
        style={[
          typography.caption,
          typography.mono,
          { color, marginTop: 2 },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const fillAbsolute = {
  position: 'absolute' as const,
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
};

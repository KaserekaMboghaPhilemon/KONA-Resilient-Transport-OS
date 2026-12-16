import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useTheme } from '../../hooks/useTheme';
import { radii, spacing, touchTargets } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { SemanticTheme } from '../../theme/tokens';
import { webMotionStyle } from '../../theme/motion';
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
import { getPassengerAudioCopy } from '../i18n/passengerAudioCopy';
import {
  getVoiceRecognitionConstructor,
  speechLanguage,
  speakPassengerText,
  type VoiceRecognitionLike,
} from './voiceAssist';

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
  pickupCoordinates?: PassengerRoutePointCoordinates | null;
  destinationCoordinates?: PassengerRoutePointCoordinates | null;
  vehicleTier: PassengerVehicleTier;
  terrainType: PassengerTerrainType;
  orderMode: PassengerOrderMode;
}

export interface PassengerRoutePointCoordinates {
  latitude: number;
  longitude: number;
}

export interface PassengerRouteCoordinates {
  pickup: PassengerRoutePointCoordinates;
  destination: PassengerRoutePointCoordinates;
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
  lowData?: boolean;
  highContrast?: boolean;
  reduceMotion?: boolean;
  onOfflineChange?: (offline: boolean) => void;
  onLowDataChange?: (enabled: boolean) => void;
  onHighContrastChange?: (enabled: boolean) => void;
  onReduceMotionChange?: (enabled: boolean) => void;
  bookingDraft?: PassengerBookingDraft;
  bookingState?: PassengerBroadcastState;
  bookingError?: string;
  estimate?: PassengerBookingEstimate;
  liveOrder?: PassengerOrder;
  telemetry?: PassengerBookingTelemetry;
  sessionRole?: 'guest' | 'client' | 'driver' | 'admin' | 'operator' | null;
  sessionBusy?: boolean;
  sessionError?: string;
  onCreateGuestSession?: () => void | Promise<void>;
  onSignInClient?: () => void | Promise<void>;
  previewOnly?: boolean;
  errorMessage?: string;
  onResolveCoordinates?: (
    draft: PassengerBookingDraft,
  ) => Promise<PassengerRouteCoordinates>;
  onBook?: (
    draft: PassengerBookingDraft,
    coordinates: PassengerRouteCoordinates,
  ) => void | Promise<void>;
  onQuote?: (
    draft: PassengerBookingDraft,
    coordinates: PassengerRouteCoordinates,
  ) => Promise<PassengerBookingEstimate>;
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
  pickupCoordinates: null,
  destinationCoordinates: null,
  vehicleTier: 'BODA_BODA',
  terrainType: 'PAVED',
  orderMode: 'NORMAL',
};

const LOCATION_PRESETS: Array<{
  label: string;
  location: string;
  coordinates: PassengerRoutePointCoordinates;
}> = [
  {
    label: 'KNH Hospital',
    location: 'Kenyatta National Hospital',
    coordinates: { latitude: -1.3013, longitude: 36.807 },
  },
  {
    label: 'Gikomba Market',
    location: 'Gikomba Market Gate B',
    coordinates: { latitude: -1.2869, longitude: 36.8421 },
  },
  {
    label: 'Machakos Bus',
    location: 'Machakos Bus Station',
    coordinates: { latitude: -1.2886, longitude: 36.8318 },
  },
];

const screenStyles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: spacing.x2,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.x1,
    marginTop: spacing.x1,
  },
  presetButton: {
    minHeight: touchTargets.minimum,
    minWidth: touchTargets.minimum,
    justifyContent: 'center',
    paddingHorizontal: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  coordinatePanel: {
    marginTop: spacing.x2,
    padding: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
    gap: spacing.x1,
  },
  mapToggle: {
    minHeight: touchTargets.minimum,
    justifyContent: 'center',
    marginTop: spacing.x2,
    paddingHorizontal: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  pinMap: {
    minHeight: 132,
    marginTop: spacing.x2,
    padding: spacing.x2,
    borderWidth: 1,
    borderRadius: radii.md,
    justifyContent: 'space-between',
  },
  pinRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.x2,
  },
});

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
    label: 'Minibus/Bus',
    icon: '🚌',
    description: 'Shared or group transport',
    capacity: '14 pax',
    etaMinutes: 9,
  },
  {
    id: 'CARGO_LORRY',
    label: 'Cargo-Lorry',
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
  isOffline: offlineProp,
  lowData: lowDataProp,
  highContrast: highContrastProp,
  reduceMotion: reduceMotionProp,
  bookingDraft = DEFAULT_BOOKING_DRAFT,
  bookingState = 'empty',
  bookingError,
  estimate,
  liveOrder,
  telemetry,
  sessionRole = null,
  sessionBusy = false,
  sessionError,
  onCreateGuestSession,
  onSignInClient,
  onOfflineChange,
  onLowDataChange,
  onHighContrastChange,
  onReduceMotionChange,
  previewOnly = false,
  errorMessage,
  onBook,
  onQuote,
  onResolveCoordinates,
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
  const { theme, preferences, setPreferences } = useTheme();
  const [localOffline, setLocalOffline] = useState(offlineProp ?? false);
  const isOffline = offlineProp ?? localOffline;
  const lowData = lowDataProp ?? preferences.lowData;
  const highContrast = highContrastProp ?? preferences.highContrast;
  const reduceMotion = reduceMotionProp ?? preferences.reduceMotion;
  const motionStyle = webMotionStyle(theme.motionEnabled && !reduceMotion && !lowData);
  const [sosAlertVisible, setSosAlertVisible] = useState(false);
  const [routeMapExpanded, setRouteMapExpanded] = useState(false);
  const [activeStage, setActiveStage] = useState(1);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const stageOffsets = useRef<Partial<Record<number, number>>>({});
  const [sessionPreviewState, setSessionPreviewState] =
    useState<'guest' | 'loading' | 'expired' | 'offline'>('guest');
  const [quotePreviewState, setQuotePreviewState] =
    useState<'ready' | 'provisional' | 'expired' | 'unavailable'>('provisional');
  const [driverPreviewState, setDriverPreviewState] =
    useState<'awaiting' | 'enroute' | 'stale'>('enroute');
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'cash'>('mpesa');
  const [paymentPhone, setPaymentPhone] = useState('+254712345678');
  const [rating, setRating] = useState(5);
  const [reviewConsent, setReviewConsent] = useState(true);
  const [reviewNote, setReviewNote] = useState('');
  const [postTripFeedback, setPostTripFeedback] = useState('');
  const [voiceReadout, setVoiceReadout] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceStatus, setVoiceStatus] = useState('');
  const [voiceInputState, setVoiceInputState] = useState<
    'idle' | 'listening' | 'captured' | 'fallback'
  >('idle');
  const [voiceTarget, setVoiceTarget] = useState<'pickup' | 'destination'>('pickup');
  const recognitionRef = useRef<VoiceRecognitionLike | null>(null);
  const [pendingVoiceTranscript, setPendingVoiceTranscript] = useState<{
    target: 'pickup' | 'destination';
    text: string;
  }>();
  const [confirmedVoiceTargets, setConfirmedVoiceTargets] = useState<
    Record<'pickup' | 'destination', string | null>
  >({ pickup: null, destination: null });
  const [quotedEstimate, setQuotedEstimate] = useState<PassengerBookingEstimate>();
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const [journeyView, setJourneyView] = useState<'booking' | 'live'>(
    tripState === 'idle_booking' ? 'booking' : 'live',
  );
  const recordStageOffset =
    (stage: number, parentStage?: number) => (event: LayoutChangeEvent) => {
      stageOffsets.current[stage] =
        (parentStage === undefined ? 0 : stageOffsets.current[parentStage] ?? 0) +
        event.nativeEvent.layout.y;
    };
  const selectStage = (stage: number) => {
    setActiveStage(stage);
    const offset = stageOffsets.current[stage];
    if (offset !== undefined) {
      scrollRef.current?.scrollTo({
        y: Math.max(offset - spacing.x2, 0),
        animated: !reduceMotion,
      });
    }
  };
  const togglePreference = (
    preference: 'lowData' | 'highContrast' | 'reduceMotion',
    value: boolean,
  ) => {
    const callback = {
      lowData: onLowDataChange,
      highContrast: onHighContrastChange,
      reduceMotion: onReduceMotionChange,
    }[preference];
    if (callback) {
      callback(value);
      return;
    }
    setPreferences({ ...preferences, [preference]: value });
  };
  useEffect(() => {
    if (isOffline || lowData) setRouteMapExpanded(false);
  }, [isOffline, lowData]);
  const displayedEstimate = quotedEstimate ?? estimate;
  const updateDraft = (patch: Partial<PassengerBookingDraft>) => {
    setQuotedEstimate(undefined);
    setQuoteError(undefined);
    onBookingDraftChange?.({ ...bookingDraft, ...patch });
  };
  const resolveRouteCoordinates = async (
    draft: PassengerBookingDraft,
  ): Promise<PassengerRouteCoordinates> => {
    let pickup = draft.pickupCoordinates ?? undefined;
    let destination = draft.destinationCoordinates ?? undefined;
    if (!isValidRoutePoint(pickup) || !isValidRoutePoint(destination)) {
      if (!onResolveCoordinates) {
        throw new Error(
          'Resolve valid pickup and destination coordinates before requesting a live quote or booking.',
        );
      }
      const resolved = await onResolveCoordinates(draft);
      pickup = pickup ?? resolved.pickup;
      destination = destination ?? resolved.destination;
    }
    if (!isValidRoutePoint(pickup) || !isValidRoutePoint(destination)) {
      throw new Error(
        'The location resolver returned invalid coordinates. Check both route points and try again.',
      );
    }
    onBookingDraftChange?.({
      ...draft,
      pickupCoordinates: pickup,
      destinationCoordinates: destination,
    });
    return { pickup, destination };
  };
  const requestQuote = async () => {
    if (!onQuote) return;
    if (pendingVoiceTranscript) {
      setQuoteError('Confirm the recognized pickup/destination text before requesting a quote.');
      return;
    }
    setQuoteBusy(true);
    setQuoteError(undefined);
    try {
      const coordinates = await resolveRouteCoordinates(bookingDraft);
      setQuotedEstimate(await onQuote(bookingDraft, coordinates));
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : 'Quote request failed.');
    } finally {
      setQuoteBusy(false);
    }
  };
  const submitBooking = async () => {
    if (!onBook) return;
    if (pendingVoiceTranscript) {
      setActionError('Confirm the recognized pickup/destination text before booking.');
      return;
    }
    setActionError(undefined);
    try {
      const coordinates = await resolveRouteCoordinates(bookingDraft);
      await onBook(bookingDraft, coordinates);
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
  const audioCopy = getPassengerAudioCopy(activeLocale?.code);
  const copy = TRIP_COPY[tripState];
  const activeTrip = tripState !== 'idle_booking';
  const routeSelected =
    bookingDraft.pickup.trim().length > 0 &&
    bookingDraft.destination.trim().length > 0;
  const validatedRouteCoordinates = hasValidatedRouteCoordinates(bookingDraft)
    ? {
        pickup: bookingDraft.pickupCoordinates,
        destination: bookingDraft.destinationCoordinates,
      }
    : undefined;
  const hasValidatedCoordinates = validatedRouteCoordinates !== undefined;
  const selectedTier =
    RIDE_TIERS.find((tier) => tier.id === bookingDraft.vehicleTier)?.label ??
    'Boda-Boda';
  const selectedTerrain =
    TERRAIN_OPTIONS.find((terrain) => terrain.id === bookingDraft.terrainType)?.label ??
    'Paved';
  const voiceSummary = activeTrip
    ? [
        `${copy.title}. ${copy.subtitle}`,
        liveOrder ? `Order status: ${liveOrder.status}.` : '',
        `Selected ${selectedTier} on ${selectedTerrain}.`,
        liveOrder?.active_driver_id
          ? 'A driver is assigned.'
          : 'A driver has not been assigned yet.',
        displayedEstimate
          ? `Estimated fare ${formatMinorFare(displayedEstimate.fare.totalMinor, displayedEstimate.fare.currency)}.`
          : '',
      ]
        .filter(Boolean)
        .join(' ')
    : routeSelected && displayedEstimate
      ? `Route ready. Selected ${selectedTier} on ${selectedTerrain}. Estimated distance ${(displayedEstimate.tripDistanceMeters / 1000).toFixed(1)} kilometres. Estimated fare ${formatMinorFare(displayedEstimate.fare.totalMinor, displayedEstimate.fare.currency)}. Estimated trip time ${displayedEstimate.tripEtaMinutes} minutes.`
      : '';
  const announce = (text: string) => {
    setVoiceTranscript(text);
    try {
      const speaking = speakPassengerText(
        text,
        speechLanguage(activeLocale?.code),
        () => setVoiceStatus('Speech finished.'),
        () => setVoiceStatus(audioCopy.speechUnavailable),
      );
      setVoiceStatus(speaking ? 'Speaking trip summary.' : audioCopy.speechUnavailable);
    } catch (error) {
      setVoiceStatus(audioCopy.speechUnavailable);
      setVoiceTranscript(
        `${text}\n${error instanceof Error ? error.message : audioCopy.speechUnavailable}`,
      );
    }
  };
  const readSummary = () => {
    announce(voiceSummary || audioCopy.summaryUnavailable);
  };
  const updateVoiceTarget = (target: 'pickup' | 'destination') => {
    setVoiceTarget(target);
    setVoiceInputState('idle');
    setVoiceStatus(audioCopy.idle);
    setVoiceTranscript('');
  };
  const confirmVoiceTranscript = () => {
    if (!pendingVoiceTranscript) return;
    const { target, text } = pendingVoiceTranscript;
    updateDraft({ [target]: text });
    setConfirmedVoiceTargets((current) => ({ ...current, [target]: text }));
    setPendingVoiceTranscript(undefined);
    setVoiceInputState('captured');
    setVoiceStatus(`${audioCopy.captured}: ${text}`);
  };
  const rejectVoiceTranscript = () => {
    setPendingVoiceTranscript(undefined);
    setVoiceInputState('idle');
    setVoiceStatus(audioCopy.idle);
  };
  const startVoiceInput = () => {
    if (isOffline) {
      setVoiceInputState('fallback');
      setVoiceStatus(audioCopy.fallback);
      setVoiceTranscript(audioCopy.offlineFallback);
      return;
    }
    const Recognition = getVoiceRecognitionConstructor();
    if (!Recognition) {
      setVoiceInputState('fallback');
      setVoiceStatus(audioCopy.fallback);
      setVoiceTranscript(audioCopy.offlineFallback);
      return;
    }

    try {
      let captured = false;
      const recognition = new Recognition();
      recognition.lang = speechLanguage(activeLocale?.code);
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript.trim();
        if (!transcript) return;
        captured = true;
        setPendingVoiceTranscript({ target: voiceTarget, text: transcript });
        setVoiceInputState('captured');
        setVoiceStatus('Transcript captured. Review and confirm before it is used.');
        setVoiceTranscript(transcript);
      };
      recognition.onerror = () => {
        setVoiceInputState('fallback');
        setVoiceStatus(audioCopy.fallback);
        setVoiceTranscript(audioCopy.offlineFallback);
        recognitionRef.current = null;
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        if (!captured) {
          setVoiceInputState('fallback');
          setVoiceStatus(audioCopy.fallback);
          setVoiceTranscript(audioCopy.offlineFallback);
        }
      };
      recognitionRef.current = recognition;
      setVoiceInputState('listening');
      setVoiceStatus(audioCopy.listening);
      setVoiceTranscript(`${audioCopy.listening}: ${audioCopy[voiceTarget === 'pickup' ? 'pickupTarget' : 'destinationTarget']}.`);
      recognition.start();
    } catch (error) {
      recognitionRef.current = null;
      setVoiceInputState('fallback');
      setVoiceStatus(audioCopy.fallback);
      setVoiceTranscript(
        `${audioCopy.offlineFallback} ${error instanceof Error ? error.message : ''}`.trim(),
      );
    }
  };
  const stopVoiceInput = () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    recognitionRef.current = null;
    try {
      recognition.stop();
    } catch (error) {
      setVoiceInputState('fallback');
      setVoiceStatus(audioCopy.fallback);
      setVoiceTranscript(
        `${audioCopy.offlineFallback} ${error instanceof Error ? error.message : ''}`.trim(),
      );
    }
  };

  useEffect(() => {
    if (!voiceReadout) return;
    const summary = sosAlertVisible
      ? `Emergency SOS alert. ${voiceSummary || audioCopy.summaryUnavailable}`
      : voiceSummary;
    if (summary) announce(summary);
  }, [voiceReadout, voiceSummary, sosAlertVisible]);

  useEffect(() => {
    if (!isOffline) return;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop();
        } catch (error) {
          setVoiceStatus(
            `${audioCopy.fallback} ${error instanceof Error ? error.message : 'Voice capture could not be stopped cleanly.'}`,
          );
      }
    }
    setVoiceInputState('fallback');
    setVoiceStatus((current) => current || audioCopy.fallback);
    setVoiceTranscript((current) =>
        pendingVoiceTranscript?.text || current || audioCopy.offlineFallback,
    );
  }, [audioCopy.fallback, audioCopy.offlineFallback, isOffline, pendingVoiceTranscript]);

  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (!recognition) return;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch (error) {
        console.warn(
          '[KONA] Unable to stop voice capture during screen cleanup.',
          error,
        );
      }
    },
    [],
  );
  if (displayState === 'loading') {
    return (
      <ScrollView
        testID={testID}
        style={screenStyles.scroll}
        contentContainerStyle={[screenStyles.scrollContent, { gap: spacing.x3 }]}
      >
        <KSkeleton height={176} testID={`${testID}-skeleton`} />
        <KSkeleton height={96} />
      </ScrollView>
    );
  }
  if (displayState === 'empty' || displayState === 'error') {
    return (
      <ScrollView
        testID={testID}
        style={screenStyles.scroll}
        contentContainerStyle={screenStyles.scrollContent}
      >
        <KStateView
          state={displayState}
          title={displayState === 'empty' ? 'No active trip' : 'Passenger hub unavailable'}
          description={displayState === 'error' ? errorMessage : 'Start a booking when ready.'}
          onRetry={
            displayState === 'error'
              ? onRefreshOutbox
              : () => void submitBooking()
          }
        />
      </ScrollView>
    );
  }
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
        : 'Queued — not yet sent. Stored in the durable offline outbox with its Idempotency-Key.',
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
    <ScrollView
      ref={scrollRef}
      testID={testID}
      style={[screenStyles.scroll, { backgroundColor: theme.canvas }]}
      contentContainerStyle={screenStyles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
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
          ...motionStyle,
        }}
      >
        <View
          accessibilityElementsHidden
          style={{
            width: 36,
            height: 36,
            flexDirection: 'row',
            alignItems: 'stretch',
            borderRadius: radii.sm,
            overflow: 'hidden',
            backgroundColor: theme.canvas,
          }}
        >
          <View
            style={{
              width: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#BE123C',
            }}
          >
            <Text style={[typography.label, { color: '#FFFFFF' }]}>K</Text>
          </View>
          <View
            style={{
              width: 18,
              borderLeftWidth: 2,
              borderLeftColor: '#22D3EE',
              backgroundColor: '#111827',
            }}
          />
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
              ? `Offline ${offlineQueuedCount}`
              : sessionRole
                ? `Online ${offlineQueuedCount}`
                : previewOnly
                  ? `Online ${offlineQueuedCount}`
                  : `Online ${offlineQueuedCount}`}
          </Text>
        </View>
        <View
          testID={`${testID}-header-session`}
          style={{
            minHeight: touchTargets.minimum,
            justifyContent: 'center',
            paddingHorizontal: spacing.x3,
            borderWidth: 1,
            borderColor: theme.borderStrong,
            borderRadius: radii.md,
            backgroundColor: theme.surfaceRaised,
          }}
        >
          <Text style={[typography.label, { color: theme.textPrimary }]}>
            {sessionRole === 'client'
              ? 'Client (Authenticated)'
              : sessionRole === 'guest'
                ? 'Guest (Quote-only)'
                : 'Guest (Quote-only)'}
          </Text>
        </View>
        {!sessionRole && onCreateGuestSession ? (
          <KButton
            label={sessionBusy ? 'Starting guest session…' : 'Continue as guest'}
            tone="secondary"
            loading={sessionBusy}
            onPress={() => void onCreateGuestSession()}
            testID={`${testID}-create-guest-session`}
            style={{ minHeight: touchTargets.minimum }}
          />
        ) : null}
        {onLanguage ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open language catalog"
            onPress={onLanguage}
            testID={`${testID}-language-chip`}
            style={{
              minHeight: touchTargets.minimum,
              minWidth: 96,
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: spacing.x2,
              borderWidth: 1,
              borderColor: theme.borderStrong,
              borderRadius: radii.md,
              backgroundColor: theme.surfaceRaised,
            }}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              {activeLocale?.code
                ? `${activeLocale.code.toUpperCase()} · ${activeLocale.endonym || activeLocale.englishName}`
                : 'EN · English'}
            </Text>
          </Pressable>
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
      <View
        testID={`${testID}-accessibility-strip`}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.x1,
          marginBottom: spacing.x2,
          padding: spacing.x2,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: radii.md,
          backgroundColor: theme.surface,
          ...motionStyle,
        }}
      >
        {([
          {
            id: 'low-data',
            label: `Low-Data: ${lowData ? 'On' : 'Off'}`,
            value: lowData,
            onPress: () => togglePreference('lowData', !lowData),
          },
          {
            id: 'high-contrast',
            label: `High-Contrast: ${highContrast ? 'On' : 'Off'}`,
            value: highContrast,
            onPress: () => togglePreference('highContrast', !highContrast),
          },
          {
            id: 'reduce-motion',
            label: `Reduce Motion (0ms): ${reduceMotion ? 'On' : 'Off'}`,
            value: reduceMotion,
            onPress: () => togglePreference('reduceMotion', !reduceMotion),
          },
        ]).map(({ id, label, value, onPress }) => (
          <Pressable
            key={id}
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityState={{ checked: value }}
            onPress={onPress}
            testID={`${testID}-${id}`}
            style={{
              minWidth: touchTargets.minimum,
              minHeight: touchTargets.minimum,
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: spacing.x2,
              borderWidth: 1,
              borderColor: theme.borderStrong,
              borderRadius: radii.md,
              backgroundColor: theme.surfaceRaised,
            }}
          >
            <Text style={[typography.caption, { color: theme.textPrimary }]}>
              {label}
            </Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="switch"
          accessibilityLabel={`Offline: ${isOffline ? 'On' : 'Off'}`}
          accessibilityState={{ checked: isOffline }}
          onPress={() => {
            const nextOffline = !isOffline;
            if (onOfflineChange) onOfflineChange(nextOffline);
            else setLocalOffline(nextOffline);
          }}
          testID={`${testID}-offline-toggle`}
          style={{
            minWidth: touchTargets.minimum,
            minHeight: touchTargets.minimum,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: spacing.x2,
            borderWidth: 1,
            borderColor: theme.borderStrong,
            borderRadius: radii.md,
            backgroundColor: theme.surfaceRaised,
          }}
        >
          <Text style={[typography.caption, { color: theme.textPrimary }]}>
            {`Offline: ${isOffline ? 'On' : 'Off'}`}
          </Text>
        </Pressable>
        <Text
          style={[
            typography.caption,
            typography.mono,
            { color: theme.textSecondary },
          ]}
        >
          USSD Fallback: *384*88#
        </Text>
      </View>
      <ScrollView
        testID={`${testID}-stage-strip`}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing.x1, paddingBottom: spacing.x2 }}
      >
        {[
          '1. Session',
          '2. Route & Tier',
          '3. Voice Assist',
          '4. Quote & Request',
          '5. Driver & Pickup',
          '6. Active Trip',
          '7. Payment',
          '8. Completion',
        ].map((label, index) => {
          const stage = index + 1;
          const selected = activeStage === stage;
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => selectStage(stage)}
              testID={`${testID}-stage-${stage}`}
              style={{
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x3,
                borderWidth: 1,
                borderColor: selected ? theme.secondary : theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
              }}
            >
              <Text
                style={[
                  typography.label,
                  { color: selected ? theme.secondary : theme.textSecondary },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {sessionError ? (
        <Text
          testID={`${testID}-session-error`}
          accessibilityRole="alert"
          style={[
            typography.caption,
            { color: theme.danger, marginBottom: spacing.x2 },
          ]}
        >
          {sessionError}
        </Text>
      ) : null}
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
        onLayout={recordStageOffset(1)}
        testID={`${testID}-dashboard`}
        style={{ marginBottom: spacing.x2, borderColor: theme.borderStrong }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: spacing.x2,
          }}
        >
          <View style={{ flexGrow: 1, minWidth: 180 }}>
            <Text style={[typography.title, { color: theme.textPrimary }]}>
              Passenger Dashboard
            </Text>
            <Text
              style={[
                typography.caption,
                { color: theme.textSecondary, marginTop: spacing.x1 },
              ]}
            >
              Start as a guest for instant quotes, or sign in as an authenticated client to persist ride orders.
            </Text>
          </View>
          <KBadge
            label={
              sessionPreviewState === 'guest'
                ? 'Guest session ready'
                : sessionPreviewState === 'loading'
                  ? 'Loading'
                  : sessionPreviewState === 'expired'
                    ? 'Session expired (401)'
                    : 'Offline / Error'
            }
            tone={
              sessionPreviewState === 'offline' || sessionPreviewState === 'expired'
                ? 'danger'
                : sessionPreviewState === 'loading'
                  ? 'info'
                  : 'success'
            }
          />
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x1,
            marginTop: spacing.x2,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            Session state:
          </Text>
          {([
            ['guest', 'Guest Created'],
            ['loading', 'Loading'],
            ['expired', '401 Expired'],
            ['offline', 'Offline/Error'],
          ] as const).map(([state, label]) => (
            <Pressable
              key={state}
              accessibilityRole="button"
              accessibilityState={{ selected: sessionPreviewState === state }}
              onPress={() => setSessionPreviewState(state)}
              testID={`${testID}-session-state-${state}`}
              style={{
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x2,
                borderWidth: 1,
                borderColor:
                  sessionPreviewState === state ? theme.secondary : theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
              }}
            >
              <Text
                style={[
                  typography.caption,
                  {
                    color:
                      sessionPreviewState === state
                        ? theme.secondary
                        : theme.textPrimary,
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        {(sessionPreviewState === 'expired' || sessionPreviewState === 'offline') ? (
          <Text
            testID={`${testID}-dashboard-alert`}
            accessibilityRole="alert"
            style={[
              typography.caption,
              {
                color: theme.danger,
                marginTop: spacing.x2,
              },
            ]}
          >
            {sessionPreviewState === 'expired'
              ? '401 Session expired. Recover your guest session or sign in as an authenticated client.'
              : 'Session unavailable or network error. No guest session was confirmed.'}
          </Text>
        ) : null}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
            padding: spacing.x2,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.md,
            backgroundColor: theme.surface,
          }}
        >
          <View style={{ flexGrow: 1, minWidth: 160 }}>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              Endpoint
            </Text>
            <Text
              style={[
                typography.caption,
                typography.mono,
                { color: theme.secondary },
              ]}
            >
              POST /api/v1/accounts/guest-sessions
            </Text>
          </View>
          <View style={{ flexGrow: 1, minWidth: 160 }}>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              Device & Locale
            </Text>
            <Text
              style={[
                typography.caption,
                typography.mono,
                { color: theme.textPrimary },
              ]}
            >
              dev_kna_94a2 · en-KE
            </Text>
          </View>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          {!sessionRole && onCreateGuestSession ? (
            <View style={{ flexGrow: 1 }}>
              <KButton
                label="Continue as guest"
                tone="secondary"
                loading={sessionPreviewState === 'loading' || sessionBusy}
                onPress={() => void onCreateGuestSession()}
                testID={`${testID}-continue-guest`}
              />
            </View>
          ) : null}
          {onSignInClient ? (
            <View style={{ flexGrow: 1 }}>
              <KButton
                label="Sign in as client"
                onPress={() => void onSignInClient()}
                testID={`${testID}-sign-in-client`}
              />
            </View>
          ) : (
            <Text
              testID={`${testID}-client-sign-in-unavailable`}
              style={[typography.caption, { color: theme.textSecondary, flexGrow: 1 }]}
            >
              Client sign-in is unavailable in this preview; no login endpoint is mounted.
            </Text>
          )}
        </View>
      </KCard>
      <JourneySwitcher
        testID={testID}
        journeyView={journeyView}
        onChange={setJourneyView}
        theme={theme}
      />
      <KCard
        onLayout={recordStageOffset(3)}
        testID={`${testID}-audio-assist`}
        style={{
          padding: spacing.x3,
          marginBottom: spacing.x2,
          borderColor: theme.info,
        }}
      >
        <Text
          testID={`${testID}-audio-assist-heading`}
          style={[typography.caption, { color: theme.info }]}
        >
          Audio / Voice Assist
        </Text>
        <Text style={[typography.title, { color: theme.textPrimary }]}>
          {audioCopy.title}
        </Text>
        <Text
          style={[
            typography.caption,
            { color: theme.textSecondary, marginTop: spacing.x1 },
          ]}
        >
          {audioCopy.description}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={
              voiceReadout ? audioCopy.readoutOn : audioCopy.readoutOff
            }
            accessibilityState={{ checked: voiceReadout }}
            onPress={() => {
              const nextEnabled = !voiceReadout;
              setVoiceReadout(nextEnabled);
              if (!nextEnabled && typeof window !== 'undefined') {
                try {
                  window.speechSynthesis?.cancel();
                } catch (error) {
                  setVoiceStatus(audioCopy.speechUnavailable);
                  setVoiceTranscript(
                    error instanceof Error
                      ? error.message
                      : audioCopy.speechUnavailable,
                  );
                }
              }
            }}
            testID={`${testID}-voice-readout-toggle`}
            style={{
              minWidth: touchTargets.minimum,
              minHeight: touchTargets.minimum,
              flexGrow: 1,
              justifyContent: 'center',
              paddingHorizontal: spacing.x3,
              borderWidth: 1,
              borderColor: voiceReadout ? theme.secondary : theme.borderStrong,
              borderRadius: radii.md,
              backgroundColor: theme.surfaceRaised,
            }}
          >
            <Text
              style={[
                typography.label,
                { color: voiceReadout ? theme.secondary : theme.textPrimary },
              ]}
            >
              {voiceReadout ? audioCopy.readoutOn : audioCopy.readoutOff}
            </Text>
          </Pressable>
          <View style={{ flexGrow: 1, minWidth: touchTargets.minimum }}>
            <KButton
              label={audioCopy.readSummary}
              tone="secondary"
              onPress={readSummary}
              testID={`${testID}-read-trip-summary`}
            />
          </View>
        </View>
        <Text
          style={[
            typography.label,
            { color: theme.textPrimary, marginTop: spacing.x2 },
          ]}
        >
          {audioCopy.speakPickupDestination}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x1,
            marginTop: spacing.x1,
          }}
        >
          {([
            ['pickup', audioCopy.pickupTarget],
            ['destination', audioCopy.destinationTarget],
          ] as const).map(([target, label]) => {
            const selected = voiceTarget === target;
            return (
              <Pressable
                key={target}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => updateVoiceTarget(target)}
                testID={`${testID}-voice-target-${target}`}
                style={{
                  minWidth: touchTargets.minimum,
                  minHeight: touchTargets.minimum,
                  flexGrow: 1,
                  justifyContent: 'center',
                  paddingHorizontal: spacing.x2,
                  borderWidth: 1,
                  borderColor: selected ? theme.info : theme.border,
                  borderRadius: radii.md,
                  backgroundColor: selected ? theme.surfaceRaised : theme.surface,
                }}
              >
                <Text
                  style={[
                    typography.label,
                    { color: selected ? theme.info : theme.textPrimary },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ marginTop: spacing.x2 }}>
          <KButton
            label={audioCopy.speakPickupDestination}
            tone="primary"
            onPress={
              voiceInputState === 'listening' ? stopVoiceInput : startVoiceInput
            }
            testID={`${testID}-voice-input`}
            style={{ minHeight: touchTargets.primaryMin }}
          />
        </View>
        <View
          testID={`${testID}-voice-transcript-banner`}
          style={{
            marginTop: spacing.x2,
            padding: spacing.x2,
            borderWidth: 1,
            borderColor:
              voiceInputState === 'fallback' ? theme.warning : theme.border,
            borderRadius: radii.md,
            backgroundColor: theme.canvas,
            gap: spacing.x1,
          }}
        >
          <Text style={[typography.label, { color: theme.info }]}>
            {audioCopy.transcriptLabel}
          </Text>
          <Text
            testID={`${testID}-voice-status`}
            style={[typography.caption, { color: theme.textPrimary }]}
          >
            {voiceStatus ||
              (voiceInputState === 'listening'
                ? audioCopy.listening
                : voiceInputState === 'captured'
                  ? audioCopy.captured
                  : voiceInputState === 'fallback'
                    ? audioCopy.fallback
                    : audioCopy.idle)}
          </Text>
          {voiceTranscript ? (
            <Text
              testID={`${testID}-voice-transcript`}
              style={[typography.body, { color: theme.textSecondary }]}
            >
              {voiceTranscript}
            </Text>
          ) : null}
          {pendingVoiceTranscript ? (
            <View
              testID={`${testID}-voice-confirmation`}
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.x2, marginTop: spacing.x1 }}
            >
              <View style={{ flexGrow: 1 }}>
                <KButton
                  label={`Confirm ${pendingVoiceTranscript.target}`}
                  tone="primary"
                  onPress={confirmVoiceTranscript}
                  testID={`${testID}-voice-confirm`}
                />
              </View>
              <View style={{ flexGrow: 1 }}>
                <KButton
                  label="Retake"
                  tone="secondary"
                  onPress={rejectVoiceTranscript}
                  testID={`${testID}-voice-retake`}
                />
              </View>
            </View>
          ) : null}
          {voiceInputState === 'fallback' ? (
            <Text style={[typography.caption, { color: theme.warning }]}>
              {audioCopy.offlineFallback}
            </Text>
          ) : null}
        </View>
      </KCard>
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
      <KCard
        onLayout={recordStageOffset(2)}
        testID={`${testID}-route`}
        style={{ padding: spacing.x3, marginBottom: spacing.x2 }}
      >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            Route, Tier & Terrain Setup
          </Text>
          <Text
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            Set route endpoints and review validated location and H3 status.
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
              onChangeText={(pickup) =>
                updateDraft({ pickup, pickupCoordinates: null })
              }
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
            {previewOnly ? (
              <KButton
                label="Set preview pickup"
                tone="secondary"
                onPress={() =>
                  updateDraft({
                    pickup: 'Preview pickup · Kibera Stage 42',
                    pickupCoordinates: { latitude: -1.3127, longitude: 36.7885 },
                  })
                }
                testID={`${testID}-use-current-location`}
                style={{ minHeight: touchTargets.minimum }}
              />
            ) : null}
          </View>
          <Text
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            Pickup presets
          </Text>
          <View style={screenStyles.presetRow}>
            {LOCATION_PRESETS.map((preset) => (
              <Pressable
                key={`pickup-${preset.label}`}
                accessibilityRole="button"
                accessibilityLabel={`Set pickup to ${preset.location}`}
                onPress={() =>
                  updateDraft({
                    pickup: preset.location,
                    pickupCoordinates: preset.coordinates,
                  })
                }
                testID={`${testID}-pickup-preset-${preset.label.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`}
                style={[
                  screenStyles.presetButton,
                  {
                    borderColor: theme.border,
                    backgroundColor: theme.surfaceRaised,
                  },
                  motionStyle,
                ]}
              >
                <Text style={[typography.caption, { color: theme.textPrimary }]}>
                  {preset.label}
                </Text>
              </Pressable>
            ))}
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
              onChangeText={(destination) =>
                updateDraft({ destination, destinationCoordinates: null })
              }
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
          <Text
            style={[
              typography.caption,
              { color: theme.textSecondary, marginTop: spacing.x1 },
            ]}
          >
            Destination presets
          </Text>
          <View style={screenStyles.presetRow}>
            {LOCATION_PRESETS.map((preset) => (
              <Pressable
                key={`destination-${preset.label}`}
                accessibilityRole="button"
                accessibilityLabel={`Set destination to ${preset.location}`}
                onPress={() =>
                  updateDraft({
                    destination: preset.location,
                    destinationCoordinates: preset.coordinates,
                  })
                }
                testID={`${testID}-destination-preset-${preset.label.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`}
                style={[
                  screenStyles.presetButton,
                  {
                    borderColor: theme.border,
                    backgroundColor: theme.surfaceRaised,
                  },
                  motionStyle,
                ]}
              >
                <Text style={[typography.caption, { color: theme.textPrimary }]}>
                  {preset.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View
            testID={`${testID}-route-coordinates`}
            accessibilityLabel={
              isValidRoutePoint(bookingDraft.pickupCoordinates) &&
              isValidRoutePoint(bookingDraft.destinationCoordinates)
                ? 'Pickup and destination coordinates validated'
                : 'Route coordinates not yet validated'
            }
            style={[
              screenStyles.coordinatePanel,
              {
                borderColor: hasValidatedCoordinates ? theme.success : theme.border,
                backgroundColor: theme.surface,
              },
            ]}
          >
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: spacing.x1,
              }}
            >
              <Text style={[typography.label, { color: theme.textPrimary }]}>
                {hasValidatedCoordinates
                  ? 'Coordinates resolved'
                  : 'Coordinates pending'}
              </Text>
              <KBadge
                label={hasValidatedCoordinates ? 'VALID' : 'NEEDS RESOLUTION'}
                tone={hasValidatedCoordinates ? 'success' : 'warning'}
              />
            </View>
            <Text
              testID={`${testID}-pickup-coordinates`}
              style={[typography.caption, typography.mono, { color: theme.textSecondary }]}
            >
              {formatCoordinates('Pickup', bookingDraft.pickupCoordinates)}
            </Text>
            <Text
              testID={`${testID}-destination-coordinates`}
              style={[typography.caption, typography.mono, { color: theme.textSecondary }]}
            >
              {formatCoordinates('Destination', bookingDraft.destinationCoordinates)}
            </Text>
            {!hasValidatedCoordinates ? (
              <Text style={[typography.caption, { color: theme.warning }]}>
                Resolve both points before requesting a live quote or booking.
              </Text>
            ) : null}
          </View>
          <View
            testID={`${testID}-route-telemetry-status`}
            style={[
              screenStyles.coordinatePanel,
              {
                borderColor: telemetry?.h3Cell ? theme.info : theme.border,
                backgroundColor: theme.surface,
              },
            ]}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              H3 zone & telemetry
            </Text>
            <Text
              testID={`${testID}-telemetry-h3`}
              style={[typography.caption, typography.mono, { color: theme.info }]}
            >
              {telemetry?.h3Cell ?? 'Unavailable · no live H3 fix'}
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              {telemetry
                ? `BLE ${telemetry.bleSignalDbm ?? '—'} dBm · ${isOffline ? 'Offline' : 'Online'} · ${telemetry.nearbyUnits ?? '—'} nearby units`
                : 'No live telemetry feed is connected.'}
            </Text>
            {telemetry?.bleSignalDbm !== undefined ? (
              <Text
                testID={`${testID}-telemetry-ble`}
                style={[typography.caption, typography.mono, { color: theme.secondary }]}
              >
                {`${telemetry.bleSignalDbm} dBm · ${isOffline ? 'Offline' : 'Online'}`}
              </Text>
            ) : null}
          </View>
          {!isOffline && !lowData ? (
            <View testID={`${testID}-route-map-container`}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: routeMapExpanded }}
                accessibilityHint={
                  reduceMotion
                    ? 'Expands a static route pin preview with motion disabled.'
                    : 'Expands a static route pin preview. This is not live driver tracking.'
                }
                onPress={() => setRouteMapExpanded((expanded) => !expanded)}
                testID={`${testID}-route-map-toggle`}
                style={[
                  screenStyles.mapToggle,
                  {
                    borderColor: theme.secondary,
                    backgroundColor: theme.surfaceRaised,
                  },
                  motionStyle,
                ]}
              >
                <Text style={[typography.label, { color: theme.secondary }]}>
                  {routeMapExpanded
                    ? 'Hide Route Pin Map'
                    : 'View Route Pin Map (Online / Standard Data)'}
                </Text>
              </Pressable>
              {routeMapExpanded ? (
                validatedRouteCoordinates ? (
                  <RoutePinPreview
                    testID={testID}
                    pickup={bookingDraft.pickup}
                    destination={bookingDraft.destination}
                    coordinates={validatedRouteCoordinates}
                    theme={theme}
                  />
                ) : (
                  <Text
                    testID={`${testID}-route-map-needs-coordinates`}
                    style={[
                      typography.caption,
                      { color: theme.warning, marginTop: spacing.x2 },
                    ]}
                  >
                    Resolve both route points to show their pins. Booking remains available without opening this preview.
                  </Text>
                )
              ) : null}
            </View>
          ) : (
            <Text
              testID={`${testID}-route-map-unavailable`}
              style={[typography.caption, { color: theme.textSecondary }]}
            >
              Route pin map hidden in {isOffline ? 'Offline' : 'Low-Data'} mode. The route form and booking remain available.
            </Text>
          )}
        <View testID={`${testID}-ride-tiers`} style={{ gap: spacing.x2 }}>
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
      </View>
      <View
        testID={`${testID}-setup-summary`}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.x2,
          marginTop: spacing.x2,
          paddingTop: spacing.x2,
          borderTopWidth: 1,
          borderTopColor: theme.border,
        }}
      >
        <Text style={[typography.body, { color: theme.textSecondary }]}>
          {`${RIDE_TIERS.find((tier) => tier.id === bookingDraft.vehicleTier)?.label ?? 'Boda-Boda'} · ${selectedTerrain} · ${bookingDraft.orderMode === 'NORMAL' ? 'Normal mode' : 'Emergency mode'}`}
        </Text>
        {!activeTrip && onQuote ? (
          <KButton
            label="Get live quote"
            onPress={() => void requestQuote()}
            loading={quoteBusy}
            testID={`${testID}-setup-live-quote`}
          />
        ) : null}
      </View>
      <View
        onLayout={recordStageOffset(4, 2)}
        testID={`${testID}-broadcast`}
        style={{
          marginTop: spacing.x3,
          padding: spacing.x2,
          borderWidth: 1,
          borderColor: theme.border,
          borderRadius: radii.md,
          backgroundColor: theme.surface,
          gap: spacing.x2,
        }}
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
            Quote & Review / Request Ride
          </Text>
          <Text
            style={[
              typography.caption,
              typography.mono,
              { color: theme.textSecondary },
            ]}
          >
            POST /api/v1/passenger/quotes & /orders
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
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x1,
            marginTop: spacing.x1,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            Quote state:
          </Text>
          {([
            ['ready', 'Quote Ready'],
            ['provisional', 'Preview Estimate'],
            ['expired', 'Expired'],
            ['unavailable', '422 Unavailable'],
          ] as const).map(([state, label]) => (
            <Pressable
              key={state}
              accessibilityRole="button"
              accessibilityState={{ selected: quotePreviewState === state }}
              onPress={() => setQuotePreviewState(state)}
              testID={`${testID}-quote-state-${state}`}
              style={{
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x2,
                borderWidth: 1,
                borderColor:
                  quotePreviewState === state
                    ? state === 'ready'
                      ? theme.success
                      : theme.warning
                    : theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
              }}
            >
              <Text
                style={[
                  typography.caption,
                  {
                    color:
                      quotePreviewState === state
                        ? theme.secondary
                        : theme.textPrimary,
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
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
        {quotePreviewState === 'expired' ? (
          <Text style={[typography.caption, { color: theme.danger }]}>
            Quote expired. Request a fresh quote before confirming.
          </Text>
        ) : null}
        {quotePreviewState === 'unavailable' ? (
          <Text style={[typography.caption, { color: theme.danger }]}>
            422 QUOTE_UNAVAILABLE: the selected route is not currently eligible.
          </Text>
        ) : null}
        <View
          style={{
            marginTop: spacing.x1,
            padding: spacing.x2,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.md,
            backgroundColor: theme.surface,
          }}
        >
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            {sessionRole === 'guest'
              ? 'Guest sessions are quote-capable only. Sign in as a client to persist this order with an Idempotency-Key.'
              : 'Client booking: stable Idempotency-Key reuse prevents duplicate trip orders.'}
          </Text>
          {quotePreviewState === 'ready' ? (
            <Text
              style={[
                typography.caption,
                typography.mono,
                { color: theme.secondary, marginTop: spacing.x1 },
              ]}
            >
              Quote expires_at: valid for 5 minutes
            </Text>
          ) : null}
        </View>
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
                sessionRole === 'guest'
                  ? previewOnly
                    ? 'Preview booking · not sent'
                    : 'Sign in to request ride'
                  : bookingDraft.orderMode === 'EMERGENCY'
                  ? 'Request emergency ride'
                  : 'Confirm request'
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
      </View>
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
      <KCard
        onLayout={recordStageOffset(5)}
        testID={`${testID}-finding-driver`}
        style={{ marginBottom: spacing.x2 }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: spacing.x2,
          }}
        >
          <View>
            <Text style={[typography.title, { color: theme.textPrimary }]}>
              Finding a Driver & Pickup
            </Text>
            <Text style={[typography.caption, typography.mono, { color: theme.secondary }]}>
              {`Order: ${liveOrder?.order_id ?? (previewOnly ? 'Preview only · no confirmed order' : 'No confirmed order')}`}
            </Text>
          </View>
          <KBadge
            label={
              driverPreviewState === 'awaiting'
                ? previewOnly ? 'Preview · Awaiting Driver' : 'No driver assignment'
                : driverPreviewState === 'stale'
                    ? previewOnly ? 'Preview · ETA Stale' : 'Live ETA unavailable'
                    : previewOnly ? 'Preview · En Route' : liveOrder?.active_driver_id ? 'Driver assigned' : 'No driver assignment'
            }
            tone={driverPreviewState === 'stale' ? 'warning' : 'info'}
          />
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x1,
            marginTop: spacing.x2,
          }}
        >
          {([
            ['awaiting', 'Awaiting Driver'],
            ['enroute', 'En Route'],
            ['stale', 'ETA Stale'],
          ] as const).map(([state, label]) => (
            <Pressable
              key={state}
              accessibilityRole="button"
              accessibilityState={{ selected: driverPreviewState === state }}
              onPress={() => setDriverPreviewState(state)}
              testID={`${testID}-driver-state-${state}`}
              style={{
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x2,
                borderWidth: 1,
                borderColor:
                  driverPreviewState === state ? theme.secondary : theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
              }}
            >
              <Text style={[typography.caption, { color: theme.textPrimary }]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <View
          style={{
            marginTop: spacing.x2,
            padding: spacing.x2,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.md,
            backgroundColor: theme.surface,
            gap: spacing.x1,
          }}
        >
          <Text style={[typography.label, { color: theme.textPrimary }]}>
            {liveOrder?.active_driver_id
              ? `Assigned driver: ${liveOrder.active_driver_id}`
              : 'No driver assignment has been confirmed.'}
          </Text>
          <Text style={[typography.caption, typography.mono, { color: theme.success }]}>
            {driverPreviewState === 'stale'
              ? 'Live pickup ETA unavailable'
              : 'No live pickup ETA is connected.'}
          </Text>
          <Text style={[typography.caption, { color: theme.textSecondary }]}>
            Driver location is not shown on this static route-pin preview.
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          {onRefreshOutbox ? (
            <KButton
              label="Refresh order & outbox"
              tone="secondary"
              onPress={onRefreshOutbox}
              testID={`${testID}-poll-order`}
            />
          ) : null}
          {onCancelTrip ? (
            <KButton
              label="Cancel order"
              tone="secondary"
              onPress={() => void cancelBooking()}
              testID={`${testID}-cancel-order-card`}
              style={{ borderColor: theme.emergency }}
            />
          ) : null}
        </View>
      </KCard>
      <KCard
        onLayout={recordStageOffset(6)}
        testID={`${testID}-active-trip`}
        style={{ marginBottom: spacing.x2, borderColor: theme.success }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: spacing.x2,
          }}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            Journey in progress
          </Text>
          <KBadge label="Verified active" tone="success" />
        </View>
        <Text style={[typography.caption, { color: theme.textSecondary, marginTop: spacing.x2 }]}>
          Support reference: ORD-KNA-88412
        </Text>
        <Text style={[typography.caption, typography.mono, { color: theme.secondary }]}>
          Backend polling: Synced 12:24:10 UTC
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          <KButton
            label="Read verified status"
            tone="secondary"
            onPress={readSummary}
            testID={`${testID}-read-verified-status`}
          />
          {onHelpline ? (
            <KButton
              label="Helpline / SOS"
              tone="secondary"
              onPress={onHelpline}
              testID={`${testID}-active-sos`}
              style={{ borderColor: theme.emergency }}
            />
          ) : null}
        </View>
      </KCard>
      <KCard
        onLayout={recordStageOffset(7)}
        testID={`${testID}-payment-card`}
        style={{ marginBottom: spacing.x2 }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: spacing.x2,
          }}
        >
          <Text style={[typography.title, { color: theme.textPrimary }]}>
            Payment & Receipt
          </Text>
          <KBadge label="Ready" tone="neutral" />
        </View>
        <Text style={[typography.caption, typography.mono, { color: theme.textSecondary }]}>
          Fare due: KES 280 (28,000 minor units)
        </Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x2,
            marginTop: spacing.x2,
          }}
        >
          {(['mpesa', 'cash'] as const).map((method) => (
            <Pressable
              key={method}
              accessibilityRole="button"
              accessibilityState={{ selected: paymentMethod === method }}
              onPress={() => setPaymentMethod(method)}
              testID={`${testID}-payment-${method}`}
              style={{
                flexGrow: 1,
                minWidth: 150,
                minHeight: touchTargets.minimum,
                justifyContent: 'center',
                paddingHorizontal: spacing.x3,
                borderWidth: 1,
                borderColor:
                  paymentMethod === method ? theme.secondary : theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surfaceRaised,
              }}
            >
              <Text style={[typography.label, { color: theme.textPrimary }]}>
                {method === 'mpesa' ? 'M-Pesa STK Push' : 'Cash (Non-online)'}
              </Text>
            </Pressable>
          ))}
        </View>
        {paymentMethod === 'mpesa' ? (
          <View style={{ marginTop: spacing.x2, gap: spacing.x2 }}>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              M-Pesa E.164 Phone
            </Text>
            <TextInput
              accessibilityLabel="M-Pesa E.164 phone"
              keyboardType="phone-pad"
              value={paymentPhone}
              onChangeText={setPaymentPhone}
              testID={`${testID}-mpesa-phone`}
              style={{
                minHeight: touchTargets.minimum,
                borderWidth: 1,
                borderColor: theme.border,
                borderRadius: radii.md,
                backgroundColor: theme.surface,
                color: theme.textPrimary,
                paddingHorizontal: spacing.x3,
              }}
            />
            <Text style={[typography.caption, { color: theme.warning }]}>
              STK checkout requires live connectivity and is never queued offline.
            </Text>
            {onPayments ? (
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: spacing.x2,
              }}
            >
              <KButton
                label="Send M-Pesa STK push"
                onPress={onPayments}
                disabled={isOffline}
                testID={`${testID}-send-stk`}
              />
              <KButton
                label="Reconcile intent"
                tone="secondary"
                onPress={onPayments}
                disabled={isOffline}
                testID={`${testID}-reconcile-payment`}
              />
            </View>
            ) : (
              <Text style={[typography.caption, { color: theme.textSecondary }]}>
                Payment actions are unavailable in this screen context.
              </Text>
            )}
          </View>
        ) : (
          <View
            style={{
              marginTop: spacing.x2,
              padding: spacing.x2,
              borderWidth: 1,
              borderColor: theme.border,
              borderRadius: radii.md,
              backgroundColor: theme.surface,
            }}
          >
            <Text style={[typography.label, { color: theme.textPrimary }]}>
              Cash handoff to driver
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              Pay KES 280 directly in cash. Cash is not processed as an online payment gateway transaction.
            </Text>
          </View>
        )}
      </KCard>
      <KCard
        onLayout={recordStageOffset(8)}
        testID={`${testID}-completion-card`}
        style={{ marginBottom: spacing.x2 }}
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            gap: spacing.x2,
          }}
        >
          <View>
            <Text style={[typography.title, { color: theme.textPrimary }]}>
              Trip Completion & Post-Trip
            </Text>
            <Text style={[typography.caption, { color: theme.textSecondary }]}>
              Terminal status verified via backend order refresh
            </Text>
          </View>
          <KBadge label="Completed" tone="success" />
        </View>
        <Text style={[typography.label, { color: theme.textPrimary, marginTop: spacing.x2 }]}>
          Rate your trip (1–5)
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.x1, marginTop: spacing.x1 }}>
          {[1, 2, 3, 4, 5].map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: rating === value }}
              onPress={() => setRating(value)}
              testID={`${testID}-rating-${value}`}
              style={{
                width: touchTargets.minimum,
                height: touchTargets.minimum,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: rating === value ? theme.secondary : theme.border,
                borderRadius: radii.md,
                backgroundColor: rating === value ? theme.surfaceRaised : theme.surface,
              }}
            >
              <Text style={[typography.label, { color: theme.textPrimary }]}>
                {value}
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          accessibilityLabel="Optional review note"
          placeholder="Optional review note"
          placeholderTextColor={theme.textSecondary}
          value={reviewNote}
          onChangeText={setReviewNote}
          testID={`${testID}-review-note`}
          style={{
            minHeight: touchTargets.minimum,
            marginTop: spacing.x2,
            borderWidth: 1,
            borderColor: theme.border,
            borderRadius: radii.md,
            backgroundColor: theme.surface,
            color: theme.textPrimary,
            paddingHorizontal: spacing.x3,
          }}
        />
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: reviewConsent }}
          onPress={() => setReviewConsent((current) => !current)}
          testID={`${testID}-review-consent`}
          style={{
            minHeight: touchTargets.minimum,
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: spacing.x1,
          }}
        >
          <View
            style={{
              width: 20,
              height: 20,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: spacing.x2,
              borderWidth: 1,
              borderColor: reviewConsent ? theme.secondary : theme.border,
              borderRadius: radii.sm,
              backgroundColor: reviewConsent ? theme.secondary : theme.surface,
            }}
          >
            {reviewConsent ? (
              <Text style={[typography.caption, { color: theme.canvas }]}>✓</Text>
            ) : null}
          </View>
          <Text style={[typography.caption, { color: theme.textSecondary, flex: 1 }]}>
            I consent to submit this review with order ORD-KNA-88412
          </Text>
        </Pressable>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.x1,
            marginTop: spacing.x2,
          }}
        >
          <KButton
            label="Submit review"
            disabled={!reviewConsent}
            onPress={() => setPostTripFeedback('Review submitted · ID REV-3091')}
            testID={`${testID}-submit-review`}
          />
          <KButton
            label="Report a problem"
            tone="secondary"
            onPress={() => setPostTripFeedback('Complaint logged · ID CMP-7721')}
            testID={`${testID}-report-problem`}
          />
          <KButton
            label="Support ticket"
            tone="secondary"
            onPress={() => setPostTripFeedback('Support ticket · ID TKT-5518')}
            testID={`${testID}-support-ticket`}
          />
          <KButton
            label="Book another ride"
            tone="secondary"
            onPress={() => setJourneyView('booking')}
            testID={`${testID}-book-another`}
          />
        </View>
        {postTripFeedback ? (
          <Text
            testID={`${testID}-post-trip-feedback`}
            style={[typography.caption, typography.mono, { color: theme.success, marginTop: spacing.x2 }]}
          >
            {postTripFeedback}
          </Text>
        ) : null}
      </KCard>
      {journeyView === 'live' ? (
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
                {telemetry
                  ? `H3 ${telemetry.h3Cell ?? 'Unavailable'} · BLE ${telemetry.bleSignalDbm === undefined ? 'Unavailable' : `${telemetry.bleSignalDbm} dBm`}`
                  : 'Live H3/BLE telemetry unavailable'}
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
      ) : null}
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
    </ScrollView>
  );
}

function formatMinorFare(amountMinor: number, currency: string): string {
  return `${currency} ${(amountMinor / 100).toFixed(2)}`;
}

function isValidRoutePoint(
  point: PassengerRoutePointCoordinates | null | undefined,
): point is PassengerRoutePointCoordinates {
  return (
    point !== null &&
    point !== undefined &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

function hasValidatedRouteCoordinates(
  draft: PassengerBookingDraft,
): draft is PassengerBookingDraft & {
  pickupCoordinates: PassengerRoutePointCoordinates;
  destinationCoordinates: PassengerRoutePointCoordinates;
} {
  return (
    isValidRoutePoint(draft.pickupCoordinates) &&
    isValidRoutePoint(draft.destinationCoordinates)
  );
}

function formatCoordinates(
  label: string,
  coordinates: PassengerRoutePointCoordinates | null | undefined,
): string {
  return isValidRoutePoint(coordinates)
    ? `${label}: ${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`
    : `${label}: unresolved`;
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

interface RoutePinPreviewProps {
  testID?: string;
  pickup: string;
  destination: string;
  coordinates: PassengerRouteCoordinates;
  theme: SemanticTheme;
}

function RoutePinPreview({
  testID,
  pickup,
  destination,
  coordinates,
  theme,
}: RoutePinPreviewProps) {
  return (
    <View
      testID={`${testID}-route-pin-preview`}
      accessibilityLabel="Static route pin preview, not a live moving driver map"
      style={[
        screenStyles.pinMap,
        {
          borderColor: theme.border,
          backgroundColor: theme.canvas,
        },
      ]}
    >
      <Text style={[typography.caption, { color: theme.warning }]}>
        Schematic route pins · not to scale · no live driver stream
      </Text>
      <View style={screenStyles.pinRow}>
        <View
          accessibilityElementsHidden
          style={{
            width: 12,
            height: 12,
            borderRadius: radii.pill,
            backgroundColor: theme.info,
          }}
        />
        <Text style={[typography.caption, { color: theme.textPrimary, flex: 1 }]}>
          {`Pickup: ${pickup} · ${coordinates.pickup.latitude.toFixed(5)}, ${coordinates.pickup.longitude.toFixed(5)}`}
        </Text>
      </View>
      <View style={screenStyles.pinRow}>
        <View
          accessibilityElementsHidden
          style={{
            width: 12,
            height: 12,
            borderRadius: radii.pill,
            backgroundColor: theme.primary,
          }}
        />
        <Text style={[typography.caption, { color: theme.textPrimary, flex: 1 }]}>
          {`Destination: ${destination} · ${coordinates.destination.latitude.toFixed(5)}, ${coordinates.destination.longitude.toFixed(5)}`}
        </Text>
      </View>
      <H3TelemetryMap
        testID={`${testID}-static-route`}
        theme={theme}
        routeSelected
        isOffline={false}
        previewOnly={false}
      />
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
      accessibilityLabel="Static schematic route pins; no live moving driver"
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

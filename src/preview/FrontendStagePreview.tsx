import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type {
  AuthIdentity,
  DisplayPreferences,
  LocaleMetadata,
  PaymentCheckoutLifecycle,
  PaymentIntent,
  PassengerBookingRequest,
  PassengerOrder,
  PassengerQuote,
} from '../client/types';
import { ApiClient, ApiClientError } from '../client/apiClient';
import { generateIdempotencyKey } from '../client/idempotency';
import { endpoints } from '../client/endpoints';
import type { OfflineStore } from '../client/offlineStore';
import { WebAppShell, type WebNavigationItem } from '../web/WebAppShell';
import {
  PassengerHubScreen,
  type PassengerBookingDraft,
  type PassengerBroadcastState,
  type PassengerTripState,
  type PassengerTerrainType,
  type PassengerBookingEstimate,
  type PassengerRouteCoordinates,
} from '../features/passenger/PassengerHubScreen';
import { DriverHubScreen } from '../features/driver/DriverHubScreen';
import { AdminDashboardScreen } from '../features/admin/AdminDashboardScreen';
import { LanguageChip } from '../features/i18n/LanguageChip';
import { LanguageSwitcherModal } from '../features/i18n/LanguageSwitcherModal';
import { MultiRailCheckoutModal } from '../features/payments/MultiRailCheckoutModal';
import { DriverEarningsScreen } from '../features/earnings/DriverEarningsScreen';
import { CommunityScreen } from '../features/community/CommunityScreen';
import { HelplineScreen } from '../features/helpline/HelplineScreen';
import { ConnectivityBanner } from '../components/feedback/ConnectivityBanner';
import { OutboxStatusCard } from '../components/feedback/OutboxStatusCard';

const PREVIEW_LOCALES: LocaleMetadata[] = [
  {
    code: 'sw',
    endonym: 'Kiswahili',
    englishName: 'Swahili',
    aliases: ['Swahili'],
    category: 'national_official',
    countries: [
      { iso2: 'KE', name: 'Kenya', flag: '🇰🇪' },
      { iso2: 'TZ', name: 'Tanzania', flag: '🇹🇿' },
      { iso2: 'UG', name: 'Uganda', flag: '🇺🇬' },
    ],
    flags: ['🇰🇪', '🇹🇿', '🇺🇬'],
    rtl: false,
    hasCustomUiBundle: true,
  },
  {
    code: 'lg',
    endonym: 'Luganda',
    englishName: 'Luganda',
    aliases: ['Ganda'],
    category: 'regional_indigenous',
    countries: [{ iso2: 'UG', name: 'Uganda', flag: '🇺🇬' }],
    flags: ['🇺🇬'],
    rtl: false,
    hasCustomUiBundle: true,
  },
  {
    code: 'din',
    endonym: 'Thuɔŋjäŋ',
    englishName: 'Dinka',
    aliases: ['Jieng', 'Thuongjang'],
    category: 'regional_indigenous',
    countries: [{ iso2: 'SS', name: 'South Sudan', flag: '🇸🇸' }],
    flags: ['🇸🇸'],
    rtl: false,
    hasCustomUiBundle: false,
  },
];

export interface FrontendStagePreviewProps {
  initialSection?: WebNavigationItem;
  initialOffline?: boolean;
  initialPassengerBookingState?: PassengerBroadcastState;
  apiClient?: ApiClient;
  offlineStore?: OfflineStore;
  resolvePassengerCoordinates?: (
    draft: PassengerBookingDraft,
  ) => Promise<PassengerRouteCoordinates>;
  paymentPhoneE164?: string;
}

export function FrontendStagePreview({
  initialSection = 'passenger',
  initialOffline = false,
  initialPassengerBookingState = 'empty',
  apiClient,
  offlineStore,
  resolvePassengerCoordinates,
  paymentPhoneE164,
}: FrontendStagePreviewProps) {
  const [preferences, setPreferences] = useState<DisplayPreferences>({
    theme: 'dark',
    highContrast: false,
    lowData: false,
    reduceMotion: false,
  });
  const [offline, setOffline] = useState(initialOffline);
  const [driverOnline, setDriverOnline] = useState(true);
  const [bookingDraft, setBookingDraft] = useState<PassengerBookingDraft>({
    pickup: 'Kibera Stage 42, Nairobi',
    destination: 'Kenyatta National Hospital',
    pickupCoordinates: { latitude: -1.3127, longitude: 36.7885 },
    destinationCoordinates: { latitude: -1.3013, longitude: 36.807 },
    vehicleTier: 'BODA_BODA',
    terrainType: 'PAVED',
    orderMode: 'NORMAL',
  });
  const [bookingState, setBookingState] = useState<PassengerBroadcastState>(
    initialPassengerBookingState,
  );
  const [bookingError, setBookingError] = useState<string>();
  const [tripState, setTripState] = useState<PassengerTripState>('idle_booking');
  const [sessionIdentity, setSessionIdentity] = useState<AuthIdentity | null>(null);
  const [sessionError, setSessionError] = useState<string>();
  const [sessionResolved, setSessionResolved] = useState(!apiClient);
  const [guestSessionBusy, setGuestSessionBusy] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string>();
  const [liveOrder, setLiveOrder] = useState<PassengerOrder>();
  const [queuedOrder, setQueuedOrder] = useState<{
    booking: PassengerBookingRequest;
    idempotencyKey: string;
  }>();
  const [outboxCount, setOutboxCount] = useState(0);
  const [livePaymentIntent, setLivePaymentIntent] = useState<PaymentIntent>();
  const [sosError, setSosError] = useState<string>();
  const [sosConfirmation, setSosConfirmation] = useState<string>();
  const [paymentLifecycle, setPaymentLifecycle] =
    useState<PaymentCheckoutLifecycle>(
      initialOffline
        ? 'queued_offline'
        : apiClient
          ? 'idle'
          : 'awaiting_provider_confirmation',
    );
  const [paymentError, setPaymentError] = useState<string>();
  const [languageOpen, setLanguageOpen] = useState(false);
  const selectedLocale =
    PREVIEW_LOCALES.find((locale) => locale.code === preferences.locale) ??
    PREVIEW_LOCALES[0];
  const handleUnauthorized = (error: unknown) => {
    if (!(error instanceof ApiClientError) || error.normalized.error.status !== 401) {
      return;
    }
    setSessionIdentity(null);
    setSessionResolved(true);
    setSessionError('401 Unauthorized. Recover your passenger guest session to continue; queued orders are preserved.');
  };

  useEffect(() => {
    let active = true;
    if (!apiClient) {
      setSessionIdentity(null);
      setSessionError(undefined);
      setSessionResolved(true);
      return () => {
        active = false;
      };
    }
    void apiClient
      .getSessionIdentity()
      .then((identity) => {
        if (active) {
          setSessionIdentity(identity);
          setSessionResolved(true);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          handleUnauthorized(error);
          setSessionResolved(true);
          setSessionError(
            error instanceof Error ? error.message : 'Unable to inspect the saved session.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [apiClient]);

  const handleCreateGuestSession = async () => {
    if (!apiClient) {
      setSessionError('The KONA API client is not configured.');
      return;
    }
    if (offline) {
      setSessionError('Guest session creation requires a network connection.');
      return;
    }
    setGuestSessionBusy(true);
    setSessionError(undefined);
    try {
      await apiClient.createGuestSession({
        preferredLocale: selectedLocale.code,
      });
      const identity = await apiClient.getSessionIdentity();
      if (!identity || identity.role !== 'guest') {
        throw new Error('The saved guest session could not be restored.');
      }
      setSessionIdentity(identity);
      setSessionResolved(true);
    } catch (error) {
      handleUnauthorized(error);
      setSessionError(
        error instanceof Error
          ? error.message
          : 'Unable to create a passenger guest session.',
      );
    } finally {
      setGuestSessionBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!offlineStore) {
      setOutboxCount(0);
      return () => {
        active = false;
      };
    }
    const refreshOutbox = async () => {
      const pending = await offlineStore.list('pending');
      const retrying = await offlineStore.list('retrying');
      if (active) {
        setOutboxCount(pending.length + retrying.length);
        if (retrying.some((record) => record.last_error === 'Authentication required.')) {
          setSessionIdentity(null);
          setSessionResolved(true);
          setSessionError('401 Unauthorized. Recover your passenger guest session to continue; queued orders are preserved.');
        }
      }
    };
    void refreshOutbox().catch((error: unknown) => {
      if (active) {
        setBookingError(
          error instanceof Error ? error.message : 'Unable to read the passenger outbox.',
        );
      }
    });
    if (!offline && sessionIdentity?.role === 'client') {
      void offlineStore
        .process()
        .then(refreshOutbox)
        .catch((error: unknown) => {
          if (active) {
            handleUnauthorized(error);
            setBookingError(
              error instanceof Error ? error.message : 'Passenger outbox replay failed.',
            );
          }
        });
    }
    return () => {
      active = false;
    };
  }, [offline, offlineStore, sessionIdentity]);

  useEffect(() => {
    if (
      !apiClient ||
      !sessionIdentity ||
      sessionIdentity.role !== 'client' ||
      !activeOrderId ||
      offline
    ) {
      return;
    }
    let active = true;
    const refreshOrder = async () => {
      try {
        const response = await apiClient.getPassengerOrder(activeOrderId);
        if (active) {
          setLiveOrder(response.order);
          setTripState(mapPassengerTripState(response.order.status));
        }
      } catch (error) {
        if (active) {
          handleUnauthorized(error);
          setBookingError(
            error instanceof Error ? error.message : 'Unable to refresh passenger order status.',
          );
        }
      }
    };
    void refreshOrder();
    const timer = setInterval(() => void refreshOrder(), 5_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeOrderId, apiClient, offline, sessionIdentity]);

  useEffect(() => {
    if (
      !apiClient ||
      !queuedOrder ||
      offline ||
      sessionIdentity?.role !== 'client'
    ) {
      return;
    }
    let active = true;
    void apiClient
      .createPassengerOrder(
        queuedOrder.booking,
        queuedOrder.idempotencyKey,
      )
      .then((response) => {
        if (!active) return;
        setLiveOrder(response.order);
        setActiveOrderId(response.order.order_id);
        setTripState(mapPassengerTripState(response.order.status));
        setBookingState('confirmed');
        setBookingError(undefined);
        setQueuedOrder(undefined);
      })
      .catch((error: unknown) => {
        if (active) {
          handleUnauthorized(error);
          setBookingError(
            error instanceof Error ? error.message : 'Queued order replay failed.',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [apiClient, offline, queuedOrder, sessionIdentity]);

  useEffect(() => {
    if (
      !apiClient ||
      !livePaymentIntent ||
      paymentLifecycle !== 'awaiting_provider_confirmation' ||
      offline
    ) {
      return;
    }
    let active = true;
    const refreshPayment = async () => {
      try {
        const response = await apiClient.getPaymentIntent(
          livePaymentIntent.intent_id,
        );
        if (!active) return;
        setLivePaymentIntent(response.intent);
        if (response.intent.status === 'succeeded') {
          setPaymentLifecycle('payment_secured');
        } else if (
          response.intent.status === 'failed' ||
          response.intent.status === 'cancelled' ||
          response.intent.status === 'expired'
        ) {
          setPaymentLifecycle('failed');
          setPaymentError(response.intent.result_desc ?? 'Payment was not completed.');
        }
      } catch (error) {
        if (active) {
          setPaymentError(
            error instanceof Error ? error.message : 'Unable to refresh payment status.',
          );
        }
      }
    };
    const timer = setInterval(() => void refreshPayment(), 5_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiClient, livePaymentIntent, offline, paymentLifecycle]);

  const previewPaymentIntent: PaymentIntent = {
    intent_id: '550e8400-e29b-41d4-a716-446655440100',
    idempotency_key: 'stage-payment-preview-key',
    purpose: 'trip_fare',
    payment_method: 'mpesa_stk',
    payer_id: '550e8400-e29b-41d4-a716-446655440101',
    payer_role: 'client',
    payer_phone_e164: '+254700000000',
    order_id: null,
    amount_minor: 125000,
    currency: 'KES',
    provider: 'mpesa',
    checkout_request_id: 'stage-checkout',
    merchant_request_id: null,
    provider_receipt_number:
      paymentLifecycle === 'payment_secured' || paymentLifecycle === 'settled'
        ? 'KONA-PREVIEW-0001'
        : null,
    account_reference: 'KONA-STAGE',
    status:
      paymentLifecycle === 'payment_secured' || paymentLifecycle === 'settled'
        ? 'succeeded'
        : 'pending_provider',
    result_code: null,
    result_desc: null,
    metadata: {},
    created_at: '2026-12-07T00:00:00.000Z',
    updated_at: '2026-12-07T00:00:00.000Z',
  };
  const terrainAdjustments: Record<PassengerTerrainType, number> = {
    PAVED: 0,
    GRAVEL: 8000,
    MUD_TRACK: 15000,
  };
  const tierBaseFares = {
    BODA_BODA: 45000,
    SMALL_CAR_TAXI: 120000,
    MINIBUS_BUS: 60000,
    CARGO_LORRY: 380000,
  };
  const baseFareMinor = tierBaseFares[bookingDraft.vehicleTier];
  const terrainAdjustmentMinor = terrainAdjustments[bookingDraft.terrainType];
  const estimate = {
    tripDistanceMeters: 12_400,
    pickupDistanceMeters: 1_800,
    tripEtaMinutes: 28,
    pickupEtaMinutes: 7,
    fare: {
      currency: 'KES',
      baseMinor: baseFareMinor,
      terrainAdjustmentMinor,
      totalMinor: baseFareMinor + terrainAdjustmentMinor,
    },
    fareByTierMinor: {
      BODA_BODA: tierBaseFares.BODA_BODA + terrainAdjustmentMinor,
      SMALL_CAR_TAXI: tierBaseFares.SMALL_CAR_TAXI + terrainAdjustmentMinor,
      MINIBUS_BUS: tierBaseFares.MINIBUS_BUS + terrainAdjustmentMinor,
      CARGO_LORRY: tierBaseFares.CARGO_LORRY + terrainAdjustmentMinor,
    },
    terrainAdjustmentsMinor: terrainAdjustments,
  };
  const paymentIntent = livePaymentIntent ?? previewPaymentIntent;
  const toBookingRequest = async (
    draft: PassengerBookingDraft,
    validatedCoordinates?: PassengerRouteCoordinates,
  ): Promise<PassengerBookingRequest> => {
    if (validatedCoordinates) {
      return {
        pickup: {
          label: draft.pickup.trim(),
          ...validatedCoordinates.pickup,
        },
        destination: {
          label: draft.destination.trim(),
          ...validatedCoordinates.destination,
        },
        vehicle_tier: draft.vehicleTier,
        terrain_type: draft.terrainType,
        order_mode: draft.orderMode,
      };
    }
    if (!resolvePassengerCoordinates) {
      throw new Error('Live booking requires a configured pickup/dropoff coordinate resolver.');
    }
    const coordinates = await resolvePassengerCoordinates(draft);
    return {
      pickup: {
        label: draft.pickup.trim(),
        ...coordinates.pickup,
      },
      destination: {
        label: draft.destination.trim(),
        ...coordinates.destination,
      },
      vehicle_tier: draft.vehicleTier,
      terrain_type: draft.terrainType,
      order_mode: draft.orderMode,
    };
  };
  const mapQuote = (quote: PassengerQuote): PassengerBookingEstimate => ({
    tripDistanceMeters: quote.trip_distance_meters,
    pickupDistanceMeters: null,
    tripEtaMinutes: Math.ceil(quote.estimated_trip_eta_seconds / 60),
    pickupEtaMinutes: null,
    fare: {
      currency: quote.fare.currency,
      baseMinor: quote.fare.base_minor,
      terrainAdjustmentMinor: quote.fare.terrain_adjustment_minor,
      totalMinor: quote.fare.total_minor,
    },
    fareByTierMinor: quote.fare_by_tier_minor,
    terrainAdjustmentsMinor: quote.terrain_adjustments_minor,
  });
  const queuePassengerOrder = async (
    booking: PassengerBookingRequest,
    idempotencyKey: string,
  ) => {
    if (!offlineStore) {
      throw new Error(
        'The connection failed and no durable offline storage adapter is configured.',
      );
    }
    const body = { action_type: 'CREATE_TRIP' as const, payload: booking };
    await offlineStore.enqueue({
      method: 'POST',
      url: endpoints.passenger.orders,
      body,
      idempotencyKey,
      reconciliationPayload: {
        action_type: 'CREATE_TRIP',
        order_mode: booking.order_mode,
      },
    });
    const pending = await offlineStore.list('pending');
    const retrying = await offlineStore.list('retrying');
    setOutboxCount(pending.length + retrying.length);
    if (retrying.some((record) => record.last_error === 'Authentication required.')) {
      setSessionIdentity(null);
      setSessionResolved(true);
      setSessionError('401 Unauthorized. Recover your passenger guest session to continue; queued orders are preserved.');
    }
    setQueuedOrder({ booking, idempotencyKey });
    setBookingState('offline_queued');
    setTripState('queued_offline');
    setBookingError(undefined);
  };
  const handleBookingDraftChange = (nextDraft: PassengerBookingDraft) => {
    setBookingDraft(nextDraft);
    setLiveOrder(undefined);
    setActiveOrderId(undefined);
    setBookingError(undefined);
    setBookingState(
      nextDraft.pickup.trim() && nextDraft.destination.trim() ? 'ready' : 'empty',
    );
  };
  const handleQuote = async (
    draft: PassengerBookingDraft,
    coordinates?: PassengerRouteCoordinates,
  ): Promise<PassengerBookingEstimate> => {
    if (!apiClient || !sessionIdentity || !['client', 'guest'].includes(sessionIdentity.role)) {
      throw new Error('Sign in as a passenger to request a live route quote.');
    }
    if (offline) {
      throw new Error('Live quotes require a network connection; the displayed estimate is preview data.');
    }
    try {
      const input = await toBookingRequest(draft, coordinates);
      const response = await apiClient.createPassengerQuote(input);
      return mapQuote(response.quote);
    } catch (error) {
      handleUnauthorized(error);
      throw error;
    }
  };
  const handleBook = async (
    draft: PassengerBookingDraft,
    coordinates?: PassengerRouteCoordinates,
  ) => {
    if (!draft.pickup.trim() || !draft.destination.trim()) {
      setBookingError('Enter both pickup and destination.');
      setBookingState('error');
      return;
    }
    setBookingError(undefined);
    if (apiClient && !sessionResolved) {
      setBookingError('Checking the saved passenger session. Try again in a moment.');
      setBookingState('error');
      return;
    }
    if (apiClient && sessionError) {
      setBookingError(sessionError);
      setBookingState('error');
      return;
    }
    if (!apiClient || !sessionIdentity) {
      setBookingState(offline ? 'offline_queued' : 'confirmed');
      setTripState(offline ? 'queued_offline' : 'driver_assigned');
      setLiveOrder(undefined);
      return;
    }
    if (sessionIdentity.role !== 'client') {
      setBookingError('A client account is required to persist a passenger order. Guest preview remains available.');
      setBookingState('error');
      return;
    }
    setBookingState('loading');
    let resolvedInput: PassengerBookingRequest | undefined;
    const idempotencyKey = generateIdempotencyKey();
    try {
      resolvedInput = await toBookingRequest(draft, coordinates);
      if (offline) {
        await queuePassengerOrder(resolvedInput, idempotencyKey);
        return;
      }
      const response = await apiClient.createPassengerOrder(
        resolvedInput,
        idempotencyKey,
      );
      setLiveOrder(response.order);
      setActiveOrderId(response.order.order_id);
      setTripState(mapPassengerTripState(response.order.status));
      setBookingState('confirmed');
    } catch (error) {
      handleUnauthorized(error);
      const networkFailure =
        error instanceof ApiClientError &&
        (error.normalized.error.status === 0 || error.normalized.retryable);
      if (networkFailure && resolvedInput && sessionIdentity.role === 'client') {
        try {
          await queuePassengerOrder(resolvedInput, idempotencyKey);
          return;
        } catch (queueError) {
          setBookingError(
            queueError instanceof Error
              ? queueError.message
              : 'Unable to save the passenger order for retry.',
          );
          setBookingState('error');
          return;
        }
      }
      setBookingError(
        error instanceof Error ? error.message : 'Passenger order request failed.',
      );
      setBookingState('error');
    }
  };
  const handleCancelOrder = async () => {
    if (!apiClient || !activeOrderId) {
      throw new Error('There is no persisted passenger order to cancel.');
    }
    const response = await apiClient.cancelPassengerOrder(activeOrderId);
    setLiveOrder(response.order);
    setTripState('cancelled');
    setActiveOrderId(undefined);
  };
  const handleRefreshOutbox = async () => {
    try {
      if (offlineStore) {
        await offlineStore.manualRetry();
        if (!offline && sessionIdentity?.role === 'client') {
          await offlineStore.process();
        }
        const pending = await offlineStore.list('pending');
        const retrying = await offlineStore.list('retrying');
        setOutboxCount(pending.length + retrying.length);
      }
      if (apiClient && activeOrderId && !offline) {
        const response = await apiClient.getPassengerOrder(activeOrderId);
        setLiveOrder(response.order);
        setTripState(mapPassengerTripState(response.order.status));
      }
    } catch (error) {
      handleUnauthorized(error);
      setBookingError(
        error instanceof Error ? error.message : 'Unable to refresh passenger order and outbox.',
      );
    }
  };
  const handleInitiateSos = async () => {
    setSosError(undefined);
    setSosConfirmation(undefined);
    if (!apiClient || !sessionIdentity) {
      setSosError('Preview only: no emergency request was sent. Use USSD *384*88# if you need help now.');
      return;
    }
    if (offline) {
      setSosError('No connection is available. Use USSD *384*88# for immediate safety support.');
      return;
    }
    try {
      const result = await apiClient.initiatePassengerSos({
        ...(activeOrderId ? { orderId: activeOrderId } : {}),
        locale: selectedLocale.code,
      });
      setSosConfirmation(`SOS session ${result.session.session_id} opened.`);
    } catch (error) {
      handleUnauthorized(error);
      setSosError(
        error instanceof Error ? error.message : 'Unable to create an SOS session.',
      );
    }
  };
  const handlePaymentSubmit = async (
    rail: 'mpesa_stk' | 'cash',
    phone?: string,
  ) => {
    setPaymentError(undefined);
    if (rail === 'cash') {
      setPaymentError('Cash is recorded after trip completion; no checkout request was sent.');
      setPaymentLifecycle('failed');
      return;
    }
    if (!apiClient || !sessionIdentity || !activeOrderId) {
      setPaymentError('A live client session and persisted passenger order are required for checkout.');
      setPaymentLifecycle('failed');
      return;
    }
    if (offline) {
      setPaymentError('Offline checkout is not queued. No payment request was sent.');
      setPaymentLifecycle('failed');
      return;
    }
    setPaymentLifecycle('submitting');
    try {
      const response = await apiClient.createPaymentIntent({
        rail,
        purpose: 'trip_fare',
        payerId: sessionIdentity.userId,
        payerRole: sessionIdentity.role,
        payerPhoneE164: phone ?? paymentPhoneE164,
        amountMinor: liveOrder?.fare.total_minor ?? estimate.fare.totalMinor,
        currency: liveOrder?.fare.currency ?? 'KES',
        orderId: activeOrderId,
        idempotencyKey: generateIdempotencyKey(),
      });
      setLivePaymentIntent(response.intent);
      setPaymentLifecycle('awaiting_provider_confirmation');
    } catch (error) {
      handleUnauthorized(error);
      setPaymentError(
        error instanceof Error ? error.message : 'Payment checkout request failed.',
      );
      setPaymentLifecycle('failed');
    }
  };
  const handleReconcilePayment = async () => {
    if (!apiClient || !livePaymentIntent) {
      setPaymentError('There is no live payment intent to reconcile.');
      return;
    }
    try {
      const response = await apiClient.reconcilePaymentIntent(
        livePaymentIntent.intent_id,
      );
      setLivePaymentIntent(response.intent);
      setPaymentLifecycle(
        response.intent.status === 'succeeded' ? 'payment_secured' : 'failed',
      );
    } catch (error) {
      handleUnauthorized(error);
      setPaymentError(
        error instanceof Error ? error.message : 'Payment reconciliation failed.',
      );
      setPaymentLifecycle('timed_out_reconciling');
    }
  };

  return (
    <View testID="frontend-stage-preview" style={{ flex: 1 }}>
      <WebAppShell
        preferences={preferences}
        onPreferencesChange={setPreferences}
        initialSection={initialSection}
        offline={offline}
        onOfflineChange={setOffline}
        testID="frontend-shell"
      >
        {(section, navigateToSection) => {
          if (section === 'passenger') {
            return (
              <PassengerHubScreen
                tripState={tripState}
                displayState={offline ? 'offline' : 'success'}
                isOffline={offline}
                lowData={preferences.lowData}
                highContrast={preferences.highContrast}
                reduceMotion={preferences.reduceMotion}
                onOfflineChange={setOffline}
                onLowDataChange={(lowData) =>
                  setPreferences((current) => ({ ...current, lowData }))
                }
                onHighContrastChange={(highContrast) =>
                  setPreferences((current) => ({ ...current, highContrast }))
                }
                onReduceMotionChange={(reduceMotion) =>
                  setPreferences((current) => ({ ...current, reduceMotion }))
                }
                offlineQueuedCount={
                  offlineStore ? outboxCount : offline ? 3 : outboxCount
                }
                bookingDraft={bookingDraft}
                bookingState={bookingState}
                bookingError={bookingError ?? sessionError}
                estimate={estimate}
                liveOrder={liveOrder}
                sessionRole={
                  sessionIdentity?.role ?? (!apiClient ? 'guest' : null)
                }
                sessionBusy={guestSessionBusy}
                sessionError={sessionError}
                onCreateGuestSession={
                  apiClient && !offline && sessionResolved && !sessionIdentity
                    ? handleCreateGuestSession
                    : undefined
                }
                onResolveCoordinates={resolvePassengerCoordinates}
                previewOnly={
                  !apiClient || (sessionResolved && !sessionIdentity)
                }
                activeLocale={selectedLocale}
                onBookingDraftChange={handleBookingDraftChange}
                onBook={
                  !apiClient || sessionIdentity?.role === 'client'
                    ? handleBook
                    : undefined
                }
                onQuote={
                  apiClient &&
                  sessionResolved &&
                  sessionIdentity &&
                  ['client', 'guest'].includes(sessionIdentity.role)
                    ? handleQuote
                    : undefined
                }
                onCancelTrip={activeOrderId ? handleCancelOrder : undefined}
                onRefreshOutbox={handleRefreshOutbox}
                onPayments={() => navigateToSection('payments')}
                onLanguage={() => {
                  setLanguageOpen(true);
                  navigateToSection('language');
                }}
                onCommunity={() => navigateToSection('community')}
                onHelpline={() => navigateToSection('helpline')}
                testID="stage-passenger"
              />
            );
          }

          if (section === 'driver') {
            return (
              <DriverHubScreen
                shiftOnline={driverOnline}
                onShiftToggle={() => setDriverOnline((current) => !current)}
                displayState={offline ? 'offline' : 'success'}
                isOffline={offline}
                offlineQueuedCount={offline ? 2 : 0}
                finances={{
                  grossFareMinor: 125000,
                  platformCommissionMinor: 20000,
                  netPayableMinor: 105000,
                  openCashCommissionDebtMinor: 5000,
                  payoutStatus: 'pending',
                  currency: 'KES',
                }}
                testID="stage-driver"
              />
            );
          }
          if (section === 'admin') {
            return (
              <AdminDashboardScreen
                offline={offline}
                queuedCount={offline ? 4 : 0}
                testID="stage-admin"
              />
            );
          }
          if (section === 'language') {
            return (
              <View testID="stage-language">
                <LanguageChip
                  locale={selectedLocale}
                  onPress={() => setLanguageOpen(true)}
                  testID="stage-language-chip"
                />
                <LanguageSwitcherModal
                  visible={languageOpen}
                  locales={PREVIEW_LOCALES}
                  activeLocaleCode={selectedLocale.code}
                  cached={offline}
                  onClose={() => setLanguageOpen(false)}
                  onSelect={(locale) => {
                    setPreferences((current) => ({
                      ...current,
                      locale: locale.code,
                    }));
                    setLanguageOpen(false);
                  }}
                  testID="stage-language-modal"
                />
              </View>
            );
          }
          if (section === 'payments') {
            return (
              <>
                <View testID="stage-payments-preview-notice">
                  <Text>
                    {apiClient
                      ? 'Live checkout uses the configured KONA payment endpoint; provider status is polled.'
                      : 'Preview only — checkout is not connected to a payment provider.'}
                  </Text>
                  {!apiClient &&
                  !offline &&
                  paymentLifecycle !== 'payment_secured' &&
                  paymentLifecycle !== 'settled' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Simulate provider confirmation for preview"
                      onPress={() => {
                        setPaymentError(undefined);
                        setPaymentLifecycle('payment_secured');
                      }}
                      testID="stage-payments-preview-confirm"
                      style={{ minHeight: 48, justifyContent: 'center' }}
                    >
                      <Text>Simulate provider confirmation · Preview</Text>
                    </Pressable>
                  ) : null}
                </View>
                <MultiRailCheckoutModal
                  visible
                  lifecycle={paymentLifecycle}
                  intent={paymentIntent}
                  error={paymentError}
                  onClose={() => undefined}
                  onSubmit={handlePaymentSubmit}
                  onReconcile={() => void handleReconcilePayment()}
                  testID="stage-payments"
                />
              </>
            );
          }
          if (section === 'earnings') {
            return (
              <DriverEarningsScreen
                summary={{
                  gross_fare_minor: 125000,
                  platform_commission_minor: 20000,
                  net_payable_minor: 105000,
                  open_cash_commission_debt_minor: 5000,
                  currency: 'KES',
                }}
                offline={offline}
                testID="stage-earnings"
              />
            );
          }
          if (section === 'community') {
            return (
              <CommunityScreen
                comments={[]}
                state={offline ? 'offline' : 'empty'}
                targetType="corridor"
                targetId="550e8400-e29b-41d4-a716-446655440200"
                testID="stage-community"
              />
            );
          }
          return (
            <>
              <HelplineScreen
                channels={[]}
                state={offline ? 'offline' : sosError ? 'error' : 'success'}
                error={sosError}
                offline={offline}
                onInitiateSOS={() => void handleInitiateSos()}
                testID="stage-helpline"
              />
              {sosConfirmation ? (
                <Text testID="stage-helpline-sos-confirmation">
                  {sosConfirmation}
                </Text>
              ) : null}
            </>
          );
        }}
      </WebAppShell>
    </View>
  );
}

function mapPassengerTripState(status: PassengerOrder['status']): PassengerTripState {
  switch (status) {
    case 'pending_payment':
      return 'pending_payment';
    case 'escrow_locked':
    case 'awaiting_driver':
    case 'assigned':
    case 'en_route_pickup':
      return 'driver_assigned';
    case 'in_trip':
      return 'in_progress';
    case 'completed':
    case 'settled':
      return 'journey_complete';
    case 'cancelled':
    case 'expired':
    case 'reversed':
      return 'cancelled';
  }
}

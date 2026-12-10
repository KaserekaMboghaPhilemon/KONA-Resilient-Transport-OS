import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type {
  DisplayPreferences,
  LocaleMetadata,
  PaymentCheckoutLifecycle,
  PaymentIntent,
} from '../client/types';
import { WebAppShell, type WebNavigationItem } from '../web/WebAppShell';
import {
  PassengerHubScreen,
  type PassengerBookingDraft,
  type PassengerBroadcastState,
  type PassengerTripState,
  type PassengerTerrainType,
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
}

export function FrontendStagePreview({
  initialSection = 'passenger',
  initialOffline = false,
  initialPassengerBookingState = 'empty',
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
    pickup: '',
    destination: '',
    vehicleTier: 'BODA_BODA',
    terrainType: 'PAVED',
    orderMode: 'NORMAL',
  });
  const [bookingState, setBookingState] = useState<PassengerBroadcastState>(
    initialPassengerBookingState,
  );
  const [bookingError, setBookingError] = useState<string>();
  const [tripState, setTripState] = useState<PassengerTripState>('idle_booking');
  const [paymentLifecycle, setPaymentLifecycle] =
    useState<PaymentCheckoutLifecycle>(
      initialOffline ? 'queued_offline' : 'awaiting_provider_confirmation',
    );
  const [paymentError, setPaymentError] = useState<string>();
  const [languageOpen, setLanguageOpen] = useState(false);
  const selectedLocale =
    PREVIEW_LOCALES.find((locale) => locale.code === preferences.locale) ??
    PREVIEW_LOCALES[0];

  const paymentIntent: PaymentIntent = {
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
  const handleBookingDraftChange = (nextDraft: PassengerBookingDraft) => {
    setBookingDraft(nextDraft);
    setBookingError(undefined);
    setBookingState(
      nextDraft.pickup.trim() && nextDraft.destination.trim() ? 'ready' : 'empty',
    );
  };
  const handleBook = (draft: PassengerBookingDraft) => {
    if (!draft.pickup.trim() || !draft.destination.trim()) {
      setBookingError('Enter both pickup and destination.');
      setBookingState('error');
      return;
    }
    setBookingError(undefined);
    setBookingState(offline ? 'offline_queued' : 'confirmed');
    setTripState(offline ? 'queued_offline' : 'driver_assigned');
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
                offlineQueuedCount={offline ? 3 : 0}
                bookingDraft={bookingDraft}
                bookingState={bookingState}
                bookingError={bookingError}
                estimate={estimate}
                telemetry={{
                  h3Cell: '8928308280fffff',
                  bleSignalDbm: -62,
                  nearbyUnits: 12,
                }}
                previewOnly
                activeLocale={selectedLocale}
                onBookingDraftChange={handleBookingDraftChange}
                onBook={handleBook}
                onPayments={() => navigateToSection('payments')}
                onLanguage={() => navigateToSection('language')}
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
                    Preview only — checkout is not connected to a payment provider.
                  </Text>
                  {!offline &&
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
                  lifecycle={offline ? 'queued_offline' : paymentLifecycle}
                  intent={paymentIntent}
                  error={paymentError}
                  onClose={() => undefined}
                  onSubmit={() => {
                    if (offline) {
                      setPaymentError('Offline preview: payment remains queued; no provider request was sent.');
                      setPaymentLifecycle('queued_offline');
                      return;
                    }
                    setPaymentError('Preview only: no payment request was sent to a provider.');
                    setPaymentLifecycle('failed');
                  }}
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
            <HelplineScreen
              channels={[]}
              state={offline ? 'offline' : 'success'}
              offline={offline}
              onInitiateSOS={() => undefined}
              testID="stage-helpline"
            />
          );
        }}
      </WebAppShell>
    </View>
  );
}

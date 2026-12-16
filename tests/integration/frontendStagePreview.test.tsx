import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');

  type Props = {
    children?: React.ReactNode;
    style?: unknown;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
  };

  const View = ({ children, ...props }: Props) =>
    React.createElement('View', props, children);
  const Text = ({ children, ...props }: Props) =>
    React.createElement('Text', props, children);
  const TextInput = (props: Props & {
    value?: string;
    onChangeText?: (value: string) => void;
  }) => React.createElement('TextInput', props);
  const Pressable = ({
    children,
    style,
    onPress,
    testID,
    accessibilityLabel,
    ...props
  }: Props & { style?: unknown }) =>
    React.createElement(
      'Pressable',
      {
        ...props,
        onPress,
        testID,
        accessibilityLabel,
        style: typeof style === 'function'
          ? (style as (state: { pressed: boolean }) => unknown)({ pressed: false })
          : style,
      },
      typeof children === 'function'
        ? (children as (state: { pressed: boolean }) => React.ReactNode)({
            pressed: false,
          })
        : children,
    );
  const ScrollView = ({ children, ...props }: Props) =>
    React.createElement('ScrollView', props, children);
  const Modal = ({
    children,
    visible,
  }: Props & { visible?: boolean }) =>
    visible ? React.createElement('Modal', {}, children) : null;

  return {
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    Modal,
    ActivityIndicator: () => React.createElement('ActivityIndicator'),
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
    },
    Platform: { OS: 'web' },
    Dimensions: {
      get: () => ({ width: 390, height: 844 }),
    },
    StyleSheet: {
      create: (styles: unknown) => styles,
      flatten: (style: unknown) =>
        Array.isArray(style)
          ? style.flat(Infinity).reduce<Record<string, unknown>>(
              (acc, entry) =>
                entry && typeof entry === 'object'
                  ? { ...acc, ...(entry as Record<string, unknown>) }
                  : acc,
              {},
            )
          : style,
    },
  };
});

import { act, cleanup, render, userEvent, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { FrontendStagePreview } from '../../src/preview/FrontendStagePreview';
import { ApiClient } from '../../src/client/apiClient';
import { OfflineStore } from '../../src/client/offlineStore';
import { endpoints } from '../../src/client/endpoints';
import { MemorySecureStorageAdapter, SessionManager } from '../../src/client/sessionManager';
import type {
  CachedEntity,
  OfflineStorageAdapter,
  OutboxRecord,
  OutboxState,
} from '../../src/storage/storeTypes';
import type { VoiceRecognitionLike } from '../../src/features/passenger/voiceAssist';

afterEach(() => {
  cleanup();
});

describe('Frontend stage preview integration', () => {
  it('navigates all completed frontend slices and toggles offline/display modes', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview
        initialSection="passenger"
        initialOffline={false}
      />,
    );

    expect(view.getByTestId('stage-passenger')).toBeTruthy();
    expect(view.getByTestId('frontend-shell-role-nav')).toBeTruthy();
    expect(view.getByTestId('frontend-shell-support-nav')).toBeTruthy();
    expect(view.getByTestId('frontend-shell-main').props.style.width).toBe('100%');

    const navigation: Array<[string, string]> = [
      ['driver', 'stage-driver'],
      ['language', 'stage-language'],
      ['payments', 'stage-payments'],
      ['earnings', 'stage-earnings'],
      ['community', 'stage-community'],
      ['helpline', 'stage-helpline'],
    ];
    for (const [section, stageTestId] of navigation) {
      await user.press(view.getByTestId(`frontend-shell-nav-${section}`));
      expect(view.getByTestId(stageTestId)).toBeTruthy();
    }

    await user.press(view.getByTestId('frontend-shell-nav-language'));
    await user.press(view.getByTestId('stage-language-chip'));
    const languageSearch = view.getByTestId('stage-language-modal-search');
    await user.type(languageSearch, 'dinka');
    expect(view.getByTestId('stage-language-modal-din')).toBeTruthy();
    expect(view.queryByTestId('stage-language-modal-empty')).toBeNull();

    await user.clear(languageSearch);
    await user.type(languageSearch, 'Uganda');
    expect(view.getByTestId('stage-language-modal-lg')).toBeTruthy();
    expect(view.getByTestId('stage-language-modal-sw')).toBeTruthy();

    await user.clear(languageSearch);
    await user.type(languageSearch, 'Luganda');
    await user.press(view.getByTestId('stage-language-modal-lg'));
    expect(view.getByTestId('stage-language-chip-flag-UG')).toBeTruthy();
    expect(view.getByText('Luganda · Uganda')).toBeTruthy();
    expect(view.getByText('Omugenzi')).toBeTruthy();
    expect(view.getByText('KONA Transport')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-theme-dark'));
    expect(view.getByTestId('frontend-shell').props.style.backgroundColor).toBe(
      '#0B0F19',
    );
    expect(
      view.getByTestId('frontend-shell-header').props.style.backgroundColor,
    ).toBe('#111827');
    expect(view.getByTestId('frontend-shell-nav').props.style.backgroundColor).toBe(
      '#111827',
    );

    await user.press(view.getByTestId('frontend-shell-high-contrast'));
    expect(view.getByTestId('frontend-shell').props.style.backgroundColor).toBe(
      '#000000',
    );
    expect(
      view.getByTestId('frontend-shell-header').props.style.backgroundColor,
    ).toBe('#050505');
    expect(
      view.getByTestId('frontend-shell-nav').props.style.borderRightColor,
    ).toBe(
      '#CBD5E1',
    );

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    const heroStyle = StyleSheet.flatten(
      view.getByTestId('stage-driver-hero').props.style,
    );
    const headingStyle = StyleSheet.flatten(
      view.getByTestId('stage-driver-hero-title').props.style,
    );
    expect(heroStyle.backgroundColor).toBe('#050505');
    expect(heroStyle.borderColor).toBe('#CBD5E1');
    expect(headingStyle.color).toBe('#FFFFFF');
    expect(view.getByTestId('stage-driver').props.style.paddingTop).toBe(24);

    await user.press(view.getByTestId('frontend-shell-low-data'));
    await user.press(view.getByTestId('frontend-shell-reduce-motion'));
    await user.press(view.getByTestId('frontend-shell-offline-toggle'));

    expect(view.getByTestId('frontend-shell-offline')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift online');
    expect(view.getByTestId('stage-driver').props.style.paddingTop).toBe(24);

    await user.press(view.getByTestId('frontend-shell-nav-passenger'));
    expect(view.getByTestId('stage-passenger')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-route-map-unavailable')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-theme-light'));
  }, 120_000);

  it('visibly selects reduce motion and removes web transitions', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview />);
    const reduceMotion = view.getByTestId('frontend-shell-reduce-motion');

    expect(reduceMotion.props.accessibilityState.selected).toBe(false);
    await user.press(reduceMotion);
    expect(
      view.getByTestId('frontend-shell-reduce-motion').props.accessibilityState
        .selected,
    ).toBe(true);
    expect(view.getByText('✓ Reduce Motion')).toBeTruthy();
    expect(view.getByTestId('frontend-shell').props.style.transitionDuration).toBe(
      '0ms',
    );
    expect(
      view.getByTestId('frontend-shell').props.style.transitionProperty,
    ).toBe('none');

    await user.press(view.getByTestId('frontend-shell-reduce-motion'));
    expect(
      view.getByTestId('frontend-shell').props.style.transitionDuration,
    ).toBe('180ms');
  });

  it('provides ride tiers, passenger SOS access, and an admin operations dashboard', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview initialOffline initialSection="passenger" />,
    );

    expect(view.getByTestId('stage-passenger-tier-BODA_BODA').props.accessibilityState.selected).toBe(
      true,
    );
    await user.press(view.getByTestId('stage-passenger-tier-SMALL_CAR_TAXI'));
    expect(view.getByTestId('stage-passenger-tier-selected').props.children).toBe(
      'Selected fleet tier: Small Car-Taxi',
    );
    await user.press(view.getByTestId('stage-passenger-sos'));
    expect(view.getByTestId('stage-helpline')).toBeTruthy();

    await user.press(view.getByTestId('frontend-shell-nav-driver'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift online');
    await user.press(view.getByTestId('stage-driver-shift-toggle'));
    expect(view.getByTestId('stage-driver-hero-title').props.children).toBe('Shift offline');

    await user.press(view.getByTestId('frontend-shell-nav-admin'));
    expect(view.getByTestId('stage-admin-overview')).toBeTruthy();
    expect(view.getByTestId('stage-admin-dispatch')).toBeTruthy();
    expect(view.getByTestId('stage-admin-reconciliation')).toBeTruthy();
    expect(view.getByTestId('stage-admin-telemetry')).toBeTruthy();
    expect(view.getByTestId('stage-admin-emergency')).toBeTruthy();
    expect(view.getByTestId('stage-admin-connectivity')).toBeTruthy();
    expect(view.getByTestId('stage-admin-outbox')).toBeTruthy();
  });

  it('builds a preview-only booking draft with fleet, terrain, mode, estimate, and status states', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview />);

    expect(view.getByTestId('frontend-shell').props.style.backgroundColor).toBe(
      '#0B0F19',
    );
    expect(view.getByTestId('frontend-shell-brand').props.style[1].color).toBe(
      '#BE123C',
    );
    expect(view.getByTestId('stage-passenger-top-header')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-broadcast-empty')).toBeTruthy();
    expect(view.getByText('Online 0')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-telemetry-h3').props.children).toBe(
      'Unavailable · no live H3 fix',
    );
    expect(view.getByText('No live telemetry feed is connected.')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-route-coordinates')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-route-telemetry-status')).toBeTruthy();
    expect(view.getByText('4 pax')).toBeTruthy();
    await user.press(view.getByTestId('frontend-shell-low-data'));
    expect(view.getByTestId('stage-passenger-route-map-unavailable')).toBeTruthy();
    await user.press(view.getByTestId('frontend-shell-low-data'));
    expect(view.getByTestId('stage-passenger-route-map-toggle')).toBeTruthy();
    await user.press(view.getByTestId('stage-passenger-route-map-toggle'));
    expect(
      view.getByTestId('stage-passenger-route-pin-preview'),
    ).toBeTruthy();
    expect(view.getByTestId('stage-passenger-header-sos').props.style.minHeight).toBeGreaterThanOrEqual(
      44,
    );
    expect(
      view.getByTestId('stage-passenger-journey-booking').props.accessibilityState
        .selected,
    ).toBe(true);

     await user.press(view.getByTestId('stage-passenger-header-sos'));
    expect(view.getByTestId('stage-passenger-sos-alert')).toBeTruthy();
    expect(view.getByText('SOS alert · Preview only')).toBeTruthy();
    await user.press(view.getByTestId('stage-passenger-sos-alert-dismiss'));
    expect(view.queryByTestId('stage-passenger-sos-alert')).toBeNull();

    await user.press(view.getByTestId('stage-passenger-journey-live'));
    expect(view.getByTestId('stage-passenger-live-trip')).toBeTruthy();
    expect(
      view.getByTestId('stage-passenger-journey-live').props.accessibilityState
        .selected,
    ).toBe(true);
    expect(view.getByText('No live trip yet')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-language-chip')).toBeTruthy();
    await user.press(view.getByTestId('stage-passenger-journey-booking'));
    expect(view.getByTestId('stage-passenger-pickup')).toBeTruthy();


    await user.type(view.getByTestId('stage-passenger-pickup'), 'Kampala');
    await user.type(view.getByTestId('stage-passenger-destination'), 'Entebbe');
    await user.press(view.getByTestId('stage-passenger-pickup-preset-knh-hospital'));
    await user.press(view.getByTestId('stage-passenger-destination-preset-gikomba-market'));
    expect(view.getByTestId('stage-passenger-estimate')).toBeTruthy();
    expect(
      view.getByTestId('stage-passenger-terrain-PAVED').props.accessibilityState
        .selected,
    ).toBe(true);
    expect(
      view.getByTestId('stage-passenger-mode-NORMAL').props.accessibilityState
        .selected,
    ).toBe(true);

    const fleetTierIds = [
      'BODA_BODA',
      'SMALL_CAR_TAXI',
      'MINIBUS_BUS',
      'CARGO_LORRY',
    ];
    for (const tierId of fleetTierIds) {
      const tier = view.getByTestId(`stage-passenger-tier-${tierId}`);
      expect(tier.props.style.flexBasis).toBe('47%');
      expect(tier.props.style.minHeight).toBeGreaterThanOrEqual(44);
    }

    await user.press(view.getByTestId('stage-passenger-tier-CARGO_LORRY'));
    await user.press(view.getByTestId('stage-passenger-terrain-MUD_TRACK'));
    await user.press(view.getByTestId('stage-passenger-mode-EMERGENCY'));
    expect(
      view.getByTestId('stage-passenger-mode-EMERGENCY').props.accessibilityState
        .selected,
    ).toBe(true);
    expect(view.getByText('Terrain adjustment: KES 150.00')).toBeTruthy();

    await user.press(view.getByTestId('stage-passenger-book'));
    expect(
      view.getByTestId('stage-passenger-broadcast-description').props.children,
    ).toBe('Preview state only: no request was sent to the KONA backend.');
    await user.press(view.getByTestId('stage-passenger-journey-live'));
    expect(view.getByTestId('stage-passenger-hero-title').props.children).toBe(
      'Driver assigned',
    );
    expect(view.getByTestId('stage-passenger-live-details')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-live-proximity')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-live-payment')).toBeTruthy();

  }, 120_000);

  it('shows an offline queued preview broadcast state', async () => {
    const user = userEvent.setup({ delay: 0 });
    const offline = await render(
      <FrontendStagePreview initialOffline initialSection="passenger" />,
    );
    await user.clear(offline.getByTestId('stage-passenger-pickup'));
    await user.clear(offline.getByTestId('stage-passenger-destination'));
    await user.type(offline.getByTestId('stage-passenger-pickup'), 'Gulu');
    await user.type(offline.getByTestId('stage-passenger-destination'), 'Lira');
    await user.press(offline.getByTestId('stage-passenger-pickup-preset-knh-hospital'));
    await user.press(offline.getByTestId('stage-passenger-destination-preset-machakos-bus'));
    await user.press(offline.getByTestId('stage-passenger-book'));
    expect(offline.getAllByText('Offline / queued').length).toBeGreaterThan(0);
    expect(offline.getByText('Offline · 3 queued')).toBeTruthy();
    expect(offline.getByText('No live telemetry feed is connected.')).toBeTruthy();
    await user.press(offline.getByTestId('stage-passenger-journey-live'));
    expect(
      offline.getByTestId('stage-passenger-hero-title').props.children,
    ).toBe('Journey queued');
  }, 120_000);

  it('wires passenger accessibility and connectivity controls to the live preview state', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview />);

    await user.press(view.getByTestId('stage-passenger-stage-4'));
    expect(
      view.getByTestId('stage-passenger-stage-4').props.accessibilityState.selected,
    ).toBe(true);

    await user.press(view.getByTestId('stage-passenger-low-data'));
    expect(view.getByTestId('stage-passenger-low-data').props.accessibilityState.checked).toBe(
      true,
    );
    expect(view.getByTestId('stage-passenger-route-map-unavailable')).toBeTruthy();

    await user.press(view.getByTestId('stage-passenger-low-data'));
    await user.press(view.getByTestId('stage-passenger-high-contrast'));
    expect(
      view.getByTestId('stage-passenger-high-contrast').props.accessibilityState.checked,
    ).toBe(true);
    await user.press(view.getByTestId('stage-passenger-reduce-motion'));
    expect(
      view.getByTestId('stage-passenger-reduce-motion').props.accessibilityState.checked,
    ).toBe(true);

    await user.press(view.getByTestId('stage-passenger-offline-toggle'));
    expect(view.getByTestId('stage-passenger-offline-toggle').props.accessibilityState.checked).toBe(
      true,
    );
    expect(view.getByTestId('stage-passenger-route-map-unavailable')).toBeTruthy();
    await user.press(view.getByTestId('stage-passenger-offline-toggle'));
    expect(view.getByTestId('stage-passenger-route-map-toggle')).toBeTruthy();
  }, 120_000);

  it('opens the searchable language picker directly from the passenger screen', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview />);

    await user.press(view.getByTestId('stage-passenger-language-chip'));

    expect(view.getByTestId('stage-language-modal')).toBeTruthy();
    expect(view.getByTestId('stage-language-modal-search')).toBeTruthy();
  }, 120_000);

  it('creates a guest session and returns to guest recovery after a quote 401', async () => {
    const calls: Array<{ url: string; method: string | undefined; body: string | undefined }> = [];
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    const apiClient = new ApiClient({
      baseUrl: 'https://kona.test',
      sessionManager,
      transport: async (url, init) => {
        calls.push({
          url,
          method: init.method,
          body: typeof init.body === 'string' ? init.body : undefined,
        });
        if (url.endsWith(endpoints.accounts.guestSessions)) {
          const requestBody = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
            device_id: string;
            preferred_locale: string;
          };
          const guestId = '550e8400-e29b-41d4-a716-446655440011';
          const guestSession = {
            guest_session_id: guestId,
            device_id: requestBody.device_id,
            phone_e164: null,
            preferred_locale: requestBody.preferred_locale,
            active_order_id: null,
            converted_client_id: null,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          const tokenPayload = Buffer.from(
            JSON.stringify({
              sub: guestId,
              role: 'guest',
              deviceId: requestBody.device_id,
              familyId: '550e8400-e29b-41d4-a716-446655440012',
              jti: '550e8400-e29b-41d4-a716-446655440013',
              exp: Math.floor(Date.now() / 1000) + 60,
            }),
          ).toString('base64url');
          const body = {
            status: 'ok',
            guest_session: guestSession,
            access_token: `header.${tokenPayload}.signature`,
          };
          return {
            ok: true,
            status: 201,
            json: async () => body,
            text: async () => JSON.stringify(body),
          };
        }
        const body = {
          status: 'error',
          code: 'UNAUTHORIZED',
          message: 'Authentication required.',
        };
        return {
          ok: false,
          status: 401,
          json: async () => body,
          text: async () => JSON.stringify(body),
        };
      },
    });
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview apiClient={apiClient} />);

    await waitFor(() =>
      expect(view.getByTestId('stage-passenger-create-guest-session')).toBeTruthy(),
    );
    await user.press(view.getByTestId('stage-passenger-create-guest-session'));
    await waitFor(() =>
      expect(view.getByText('Guest (Quote-only)')).toBeTruthy(),
    );
    await waitFor(() =>
      expect(view.getByTestId('stage-passenger-quote')).toBeTruthy(),
    );
    expect(calls[0]).toMatchObject({
      url: `https://kona.test${endpoints.accounts.guestSessions}`,
      method: 'POST',
    });
    expect(JSON.parse(calls[0].body ?? '{}')).toMatchObject({
      device_id: expect.any(String),
      preferred_locale: 'sw',
    });

    await user.press(view.getByTestId('stage-passenger-quote'));
    await waitFor(() =>
      expect(view.getByTestId('stage-passenger-session-error').props.children).toContain(
        '401 Unauthorized',
      ),
    );
    expect(view.getByTestId('stage-passenger-create-guest-session')).toBeTruthy();
  }, 120_000);

  it('keeps preview checkout explicit and allows a simulated receipt state', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview initialSection="payments" />);

    expect(view.getByTestId('stage-payments-preview-notice')).toBeTruthy();
    expect(
      view.getByText('Preview only — checkout is not connected to a payment provider.'),
    ).toBeTruthy();
    await user.press(view.getByTestId('stage-payments-preview-confirm'));
    expect(view.getByTestId('stage-payments-receipt')).toBeTruthy();
    expect(
      view.getByTestId('stage-payments-receipt-status').props.accessibilityLabel,
    ).toBe('✓ Succeeded');
    expect(view.getByText('Receipt KONA-PREVIEW-0001')).toBeTruthy();
  });

  it('shows a loading preview broadcast state', async () => {
    const loading = await render(
      <FrontendStagePreview initialPassengerBookingState="loading" />,
    );
    expect(loading.getByTestId('stage-passenger-broadcast-loading')).toBeTruthy();
    expect(
      loading.getByTestId('stage-passenger-book').props.accessibilityState.busy,
    ).toBe(true);
  });

  it('renders localized Audio Assist controls and handles readout and unsupported voice input', async () => {
    const user = userEvent.setup({ delay: 0 });
    const view = await render(<FrontendStagePreview initialSection="passenger" />);
    const audioAssist = view.getByTestId('stage-passenger-audio-assist');
    expect(audioAssist).toBeTruthy();
    expect(view.getByTestId('stage-passenger-audio-assist-heading').props.children).toBe(
      'Audio / Voice Assist',
    );
    expect(view.getByText('Msaada wa Sauti')).toBeTruthy();

    const readoutToggle = view.getByTestId('stage-passenger-voice-readout-toggle');
    expect(readoutToggle.props.accessibilityRole).toBe('switch');
    expect(readoutToggle.props.accessibilityState.checked).toBe(false);
    expect(readoutToggle.props.style.minHeight).toBeGreaterThanOrEqual(44);
    await user.press(readoutToggle);
    expect(
      view.getByTestId('stage-passenger-voice-readout-toggle').props
        .accessibilityState.checked,
    ).toBe(true);

    await user.type(view.getByTestId('stage-passenger-pickup'), 'Kampala');
    await user.type(view.getByTestId('stage-passenger-destination'), 'Entebbe');
    await user.press(view.getByTestId('stage-passenger-read-trip-summary'));
    expect(view.getByTestId('stage-passenger-voice-transcript-banner')).toBeTruthy();
    expect(view.getByTestId('stage-passenger-voice-status').props.children).toBe(
      'Usomaji wa sauti haupatikani. Soma maandishi hapa chini.',
    );
    expect(view.getByTestId('stage-passenger-voice-transcript').props.children).toContain(
      'Route ready. Selected Boda-Boda on Paved.',
    );

    await user.press(view.getByTestId('stage-passenger-voice-target-destination'));
    expect(
      view.getByTestId('stage-passenger-voice-target-destination').props
        .accessibilityState.selected,
    ).toBe(true);
    await user.press(view.getByTestId('stage-passenger-voice-input'));
    expect(view.getByTestId('stage-passenger-voice-status').props.children).toBe(
      'Mbadala wa maandishi / SMS',
    );
    expect(view.getByTestId('stage-passenger-voice-transcript').props.children).toContain(
      'Sauti haipatikani kwenye kifaa hiki au bila mtandao.',
    );
  }, 120_000);

  it('moves voice input from Listening to Captured and requires confirmation before filling a location', async () => {
    let recognition: VoiceRecognitionLike | undefined;
    class MockRecognition implements VoiceRecognitionLike {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      onresult: VoiceRecognitionLike['onresult'] = null;
      onerror: VoiceRecognitionLike['onerror'] = null;
      onend: VoiceRecognitionLike['onend'] = null;

      constructor() {
        recognition = this;
      }

      start(): void {}
      stop(): void {
        this.onend?.();
      }
    }

    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { SpeechRecognition: MockRecognition },
    });
    const user = userEvent.setup({ delay: 0 });
    let view: Awaited<ReturnType<typeof render>> | undefined;
    try {
      view = await render(<FrontendStagePreview initialSection="passenger" />);
      await user.press(view.getByTestId('stage-passenger-voice-input'));
      expect(view.getByTestId('stage-passenger-voice-status').props.children).toBe(
        'Inasikiliza',
      );
      await act(async () => {
        recognition?.onresult?.({
          results: [[{ transcript: 'Kampala Central' }]],
        });
      });
      expect(view.getByTestId('stage-passenger-voice-status').props.children).toBe(
        'Transcript captured. Review and confirm before it is used.',
      );
      expect(view.getByTestId('stage-passenger-pickup').props.value).toBe(
        'Kibera Stage 42, Nairobi',
      );
      expect(view.getByTestId('stage-passenger-voice-transcript').props.children).toBe(
        'Kampala Central',
      );
      expect(view.getByTestId('stage-passenger-voice-confirmation')).toBeTruthy();
      await user.press(view.getByTestId('stage-passenger-voice-confirm'));
      expect(view.getByTestId('stage-passenger-pickup').props.value).toBe(
        'Kampala Central',
      );
    } finally {
      view?.unmount();
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  });

  it('uses live quote and passenger order endpoints for an authenticated client', async () => {
    const calls: Array<{ url: string; method: string; body: string | undefined }> = [];
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'client-token',
      accessExpiresAt: Date.now() + 60_000,
      identity: {
        userId: '550e8400-e29b-41d4-a716-446655440001',
        role: 'client',
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      },
    });
    const apiClient = new ApiClient({
      baseUrl: 'https://kona.test',
      sessionManager,
      transport: async (url, init) => {
        calls.push({
          url,
          method: init.method ?? 'GET',
          body: typeof init.body === 'string' ? init.body : undefined,
        });
        const quote = {
          quote_id: 'quote-1',
          expires_at: '2026-12-10T10:05:00.000Z',
          vehicle_tier: 'BODA_BODA',
          terrain_type: 'PAVED',
          order_mode: 'NORMAL',
          trip_distance_meters: 2400,
          estimated_trip_eta_seconds: 420,
          fare: {
            currency: 'KES',
            base_minor: 45000,
            terrain_adjustment_minor: 0,
            total_minor: 45000,
          },
          fare_by_tier_minor: {
            BODA_BODA: 45000,
            SMALL_CAR_TAXI: 120000,
            MINIBUS_BUS: 60000,
            CARGO_LORRY: 380000,
          },
          terrain_adjustments_minor: { PAVED: 0, GRAVEL: 8000, MUD_TRACK: 15000 },
        };
        const order = {
          order_id: '550e8400-e29b-41d4-a716-446655440002',
          status: 'pending_payment',
          active_driver_id: null,
          pickup_label: 'Gulu',
          destination_label: 'Lira',
          vehicle_tier: 'BODA_BODA',
          terrain_type: 'PAVED',
          order_mode: 'NORMAL',
          trip_distance_meters: 2400,
          estimated_trip_eta_seconds: 420,
          fare: {
            currency: 'KES',
            base_minor: 45000,
            terrain_adjustment_minor: 0,
            total_minor: 45000,
          },
          created_at: '2026-12-10T10:00:00.000Z',
        };
        const body = url.endsWith('/quotes')
          ? { status: 'ok', quote }
          : { status: 'ok', order };
        return {
          ok: true,
          status: url.endsWith('/quotes') ? 200 : 201,
          json: async () => body,
          text: async () => JSON.stringify(body),
        };
      },
    });

    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview
        apiClient={apiClient}
        resolvePassengerCoordinates={async () => ({
          pickup: { latitude: 2.774, longitude: 32.299 },
          destination: { latitude: 2.936, longitude: 32.939 },
        })}
      />,
    );
    await user.clear(view.getByTestId('stage-passenger-pickup'));
    await user.clear(view.getByTestId('stage-passenger-destination'));
    await user.clear(view.getByTestId('stage-passenger-pickup'));
    await user.clear(view.getByTestId('stage-passenger-destination'));
    await user.type(view.getByTestId('stage-passenger-pickup'), 'Gulu');
    await user.type(view.getByTestId('stage-passenger-destination'), 'Lira');
    await waitFor(() => expect(view.getByTestId('stage-passenger-quote')).toBeTruthy());
    await user.press(view.getByTestId('stage-passenger-quote'));
    await waitFor(() =>
      expect(view.getByText('Live KONA quote · before driver acceptance')).toBeTruthy(),
    );
    await user.press(view.getByTestId('stage-passenger-book'));
    await waitFor(() =>
      expect(view.getByTestId('stage-passenger-broadcast-description').props.children).toContain(
        'Order saved by KONA',
      ),
    );

    expect(calls.map((call) => call.url)).toContain(
      `https://kona.test${endpoints.passenger.quotes}`,
    );
    expect(calls.map((call) => call.url)).toContain(
      `https://kona.test${endpoints.passenger.orders}`,
    );
    const orderCall = calls.find((call) => call.url.endsWith('/passenger/orders'));
    expect(JSON.parse(orderCall?.body ?? '{}')).toMatchObject({
      action_type: 'CREATE_TRIP',
      payload: {
        pickup: { label: 'Gulu', latitude: 2.774 },
        destination: { label: 'Lira', longitude: 32.939 },
      },
    });
  }, 120_000);

  it('persists an offline CREATE_TRIP passenger order to the configured outbox', async () => {
    class TestOfflineStorage implements OfflineStorageAdapter {
      readonly records = new Map<string, OutboxRecord>();
      async initialize(): Promise<void> {}
      async close(): Promise<void> {}
      async addOutbox(record: OutboxRecord): Promise<void> {
        this.records.set(record.idempotency_key, record);
      }
      async getOutbox(key: string): Promise<OutboxRecord | null> {
        return this.records.get(key) ?? null;
      }
      async listOutbox(states?: OutboxState[]): Promise<OutboxRecord[]> {
        return [...this.records.values()].filter(
          (record) => !states || states.includes(record.state),
        );
      }
      async updateOutbox(
        key: string,
        patch: Partial<OutboxRecord>,
      ): Promise<void> {
        const record = this.records.get(key);
        if (record) this.records.set(key, { ...record, ...patch });
      }
      async putEntity(): Promise<void> {}
      async getEntity(): Promise<unknown | null> {
        return null;
      }
      async getEntities(): Promise<CachedEntity[]> {
        return [];
      }
      async deleteEntity(): Promise<void> {}
    }

    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'client-token',
      accessExpiresAt: Date.now() + 60_000,
      identity: {
        userId: '550e8400-e29b-41d4-a716-446655440001',
        role: 'client',
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      },
    });
    const apiClient = new ApiClient({
      baseUrl: 'https://kona.test',
      sessionManager,
      transport: async () => {
        throw new Error('Offline transport must not be called.');
      },
    });
    const storage = new TestOfflineStorage();
    const offlineStore = new OfflineStore({ storage, apiClient });
    const user = userEvent.setup({ delay: 0 });
    const view = await render(
      <FrontendStagePreview
        initialOffline
        apiClient={apiClient}
        offlineStore={offlineStore}
        resolvePassengerCoordinates={async () => ({
          pickup: { latitude: 2.774, longitude: 32.299 },
          destination: { latitude: 2.936, longitude: 32.939 },
        })}
      />,
    );
    await user.clear(view.getByTestId('stage-passenger-pickup'));
    await user.clear(view.getByTestId('stage-passenger-destination'));
    await user.type(view.getByTestId('stage-passenger-pickup'), 'Gulu');
    await user.type(view.getByTestId('stage-passenger-destination'), 'Lira');
    await user.press(view.getByTestId('stage-passenger-book'));

    await waitFor(() => expect(storage.records.size).toBe(1));
    const [queued] = [...storage.records.values()];
    expect(queued.url).toBe(endpoints.passenger.orders);
    expect(queued.method).toBe('POST');
    expect(queued.body).toMatchObject({
      action_type: 'CREATE_TRIP',
      payload: {
        pickup: { label: 'Gulu', latitude: 2.774 },
        destination: { label: 'Lira', longitude: 32.939 },
      },
    });
    expect(view.getByText('Offline · 1 queued')).toBeTruthy();
    expect(view.getByText(/Queued — not yet sent/)).toBeTruthy();
  }, 120_000);
});

import React from 'react';

jest.mock('react-native', () => {
  const React = require('react') as typeof import('react');

  type ComponentProps = {
    children?: React.ReactNode;
    style?: unknown;
    onPress?: () => void;
    testID?: string;
    accessibilityLabel?: string;
  };

  const View = ({ children, ...props }: ComponentProps) =>
    React.createElement('View', props, children);
  const Text = ({ children, ...props }: ComponentProps) =>
    React.createElement('Text', props, children);
  const TextInput = (props: ComponentProps & {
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
  }: ComponentProps & { style?: unknown }) =>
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
  const Modal = ({
    children,
    visible,
  }: ComponentProps & { visible?: boolean }) =>
    visible ? React.createElement('Modal', {}, children) : null;

  return {
    View,
    Text,
    TextInput,
    Pressable,
    Modal,
    ActivityIndicator: () => React.createElement('ActivityIndicator'),
    Appearance: {
      getColorScheme: () => 'light',
      addChangeListener: () => ({ remove: () => undefined }),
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

import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { ApiClient, type HttpTransportResponse } from '../../src/client/apiClient';
import { PaymentCheckoutService, validateMobileMoneyPhone } from '../../src/features/payments/paymentCheckoutService';
import { MultiRailCheckoutModal } from '../../src/features/payments/MultiRailCheckoutModal';
import { PaymentRailSelector } from '../../src/features/payments/PaymentRailSelector';
import { DriverEarningsScreen } from '../../src/features/earnings/DriverEarningsScreen';
import type { PaymentIntent, DriverEarningsSummary } from '../../src/client/types';

afterEach(() => {
  cleanup();
});

function httpResponse(
  body: unknown,
  status = 200,
): HttpTransportResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

const intent: PaymentIntent = {
  intent_id: '550e8400-e29b-41d4-a716-446655440000',
  idempotency_key: 'payment-key-123456789',
  purpose: 'trip_fare',
  payment_method: 'mpesa_stk',
  payer_id: '550e8400-e29b-41d4-a716-446655440001',
  payer_role: 'client',
  payer_phone_e164: '+254700000000',
  order_id: '550e8400-e29b-41d4-a716-446655440002',
  amount_minor: 125000,
  currency: 'KES',
  provider: 'mpesa',
  checkout_request_id: 'checkout-1',
  merchant_request_id: 'merchant-1',
  provider_receipt_number: 'RCP-123',
  account_reference: 'KONA-1',
  status: 'pending_provider',
  result_code: null,
  result_desc: null,
  metadata: {},
  created_at: '2026-12-07T00:00:00.000Z',
  updated_at: '2026-12-07T00:00:00.000Z',
};

describe('Slice FE-3 payments and earnings', () => {
  it('attaches one explicit Idempotency-Key on checkout submit', async () => {
    let submittedKey = '';
    const api = new ApiClient({
      baseUrl: 'https://api.test',
      transport: async (_url, init) => {
        submittedKey = String(
          new Headers(init.headers).get('Idempotency-Key') ?? '',
        );
        return httpResponse(
          { status: 'ok', intent },
          201,
        );
      },
    });
    const service = new PaymentCheckoutService({ apiClient: api });
    const key = 'checkout-key-123456789';
    const first = await service.submit({
      rail: 'mpesa_stk',
      purpose: 'trip_fare',
      payerId: '550e8400-e29b-41d4-a716-446655440001',
      payerRole: 'client',
      payerPhoneE164: '+254700000000',
      amountMinor: 125000,
      idempotencyKey: key,
    });
    expect(first.idempotencyKey).toBe(key);
    expect(submittedKey).toBe(key);
  });

  it.each([408, 504])(
    'maps %i timeout to timed_out_reconciling without settlement',
    async (status) => {
      const api = new ApiClient({
        baseUrl: 'https://api.test',
        transport: async () => httpResponse(
          { status: 'error', code: 'TIMEOUT', message: 'Timed out.' },
          status,
        ),
      });
      const service = new PaymentCheckoutService({ apiClient: api });
      const result = await service.submit({
        rail: 'mpesa_stk',
        purpose: 'trip_fare',
        payerId: '550e8400-e29b-41d4-a716-446655440001',
        payerRole: 'client',
        payerPhoneE164: '+254700000000',
        amountMinor: 125000,
        idempotencyKey: 'timeout-key-123456789',
      });
      expect(result.lifecycle).toBe('timed_out_reconciling');
      expect(result.intent).toBeUndefined();
      expect(result.receipt).toBeUndefined();
    },
  );

  it('validates mobile-money phones and renders cash versus M-Pesa selection', async () => {
    expect(validateMobileMoneyPhone('+254700000000')).toBeNull();
    expect(validateMobileMoneyPhone('0700000000')).toContain('E.164');
    const onRail = jest.fn();
    const view = await render(
      <ThemeProvider preferences={{ theme: 'light' }}>
        <PaymentRailSelector
          rail="mpesa_stk"
          onRailChange={onRail}
          phone="+254700000000"
          onPhoneChange={() => undefined}
          testID="rails"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('rails-mpesa_stk')).toBeTruthy();
    fireEvent.press(view.getByTestId('rails-cash'));
    expect(onRail).toHaveBeenCalledWith('cash');
  });

  it('renders separate earnings, debt, and payout states without optimistic settlement', async () => {
    const summary: DriverEarningsSummary = {
      gross_fare_minor: 125000,
      platform_commission_minor: 20000,
      net_payable_minor: 105000,
      open_cash_commission_debt_minor: 5000,
      currency: 'KES',
    };
    const view = await render(
      <ThemeProvider preferences={{ theme: 'dark', lowData: true, highContrast: true }}>
        <DriverEarningsScreen
          summary={summary}
          loading={false}
          offline
          testID="earnings"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('earnings-gross-fare')).toBeTruthy();
    expect(view.getByTestId('earnings-commission')).toBeTruthy();
    expect(view.getByTestId('earnings-net-payable')).toBeTruthy();
    expect(view.getByTestId('earnings-cash-debt')).toBeTruthy();
    expect(view.getByTestId('earnings-payout-empty')).toBeTruthy();
    expect(view.getByTestId('earnings-offline')).toBeTruthy();
  });

  it.each([
    { theme: 'light' as const, highContrast: false, lowData: false, reduceMotion: false },
    { theme: 'dark' as const, highContrast: false, lowData: false, reduceMotion: false },
    { theme: 'dark' as const, highContrast: true, lowData: true, reduceMotion: true },
  ])('renders checkout in supported display preferences', async (preferences) => {
    const view = await render(
      <ThemeProvider preferences={preferences}>
        <MultiRailCheckoutModal
          visible
          lifecycle="idle"
          onClose={() => undefined}
          onSubmit={() => undefined}
          testID="checkout"
        />
      </ThemeProvider>,
    );
    expect(view.getByTestId('checkout-submit')).toBeTruthy();
  });
});

import { ApiClient, type HttpTransportResponse } from '../../src/client/apiClient';
import { endpoints } from '../../src/client/endpoints';
import {
  MemorySecureStorageAdapter,
  SessionManager,
} from '../../src/client/sessionManager';

describe('Passenger API client methods', () => {
  it('uses the additive passenger, payment, and SOS endpoints with typed request bodies', async () => {
    const calls: Array<{
      url: string;
      method: string | undefined;
      headers: RequestInit['headers'];
      body: string | undefined;
    }> = [];
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'client-token',
      accessExpiresAt: Date.now() + 60_000,
      identity: {
        userId: '550e8400-e29b-41d4-a716-446655440001',
        role: 'client',
        deviceId: 'client-device',
        familyId: 'client-family',
        jti: 'client-session',
      },
    });
    const apiClient = new ApiClient({
      baseUrl: 'https://kona.test',
      sessionManager,
      transport: async (url, init): Promise<HttpTransportResponse> => {
        calls.push({
          url,
          method: init.method,
          headers: init.headers,
          body: typeof init.body === 'string' ? init.body : undefined,
        });
        const responseBody = url.endsWith('/sessions')
          ? {
              status: 'ok',
              session: {
                session_id: '550e8400-e29b-41d4-a716-446655440010',
              },
            }
          : url.endsWith('/complaints')
            ? {
                status: 'ok',
                complaint: {
                  complaint_id: 'complaint-1',
                  complainant_id: '550e8400-e29b-41d4-a716-446655440001',
                  order_id: '550e8400-e29b-41d4-a716-446655440002',
                  category: 'fare_dispute',
                  status: 'submitted',
                },
              }
          : { status: 'ok', intent: { intent_id: 'payment-1' } };
        return {
          ok: true,
          status: 200,
          json: async () => responseBody,
          text: async () => JSON.stringify(responseBody),
        };
      },
    });
    const booking = {
      pickup: { label: 'Gulu', latitude: 2.774, longitude: 32.299 },
      destination: { label: 'Lira', latitude: 2.936, longitude: 32.939 },
      vehicle_tier: 'BODA_BODA' as const,
      terrain_type: 'PAVED' as const,
      order_mode: 'NORMAL' as const,
    };

    await apiClient.createPassengerQuote(booking);
    await apiClient.createPassengerOrder(booking, 'passenger-client-order-key');
    await apiClient.getPassengerOrder('550e8400-e29b-41d4-a716-446655440002');
    await apiClient.cancelPassengerOrder('550e8400-e29b-41d4-a716-446655440002');
    await apiClient.createPaymentIntent({
      rail: 'mpesa_stk',
      purpose: 'trip_fare',
      payerId: '550e8400-e29b-41d4-a716-446655440001',
      payerRole: 'client',
      payerPhoneE164: '+254700000000',
      amountMinor: 45_000,
      orderId: '550e8400-e29b-41d4-a716-446655440002',
      idempotencyKey: 'passenger-client-payment-key',
    });
    await apiClient.getPaymentIntent('payment-1');
    await apiClient.reconcilePaymentIntent('payment-1');
    await apiClient.initiatePassengerSos({
      orderId: '550e8400-e29b-41d4-a716-446655440002',
      locale: 'sw',
    });
    await apiClient.submitComplaint({
      category: 'fare_dispute',
      severity: 'medium',
      description: 'The payment status does not match the provider prompt.',
      orderId: '550e8400-e29b-41d4-a716-446655440002',
      sourceLocale: 'en',
    });

    expect(await apiClient.getSessionRole()).toBe('client');
    expect(calls.map((call) => call.url)).toEqual([
      `https://kona.test${endpoints.passenger.quotes}`,
      `https://kona.test${endpoints.passenger.orders}`,
      `https://kona.test${endpoints.passenger.order('550e8400-e29b-41d4-a716-446655440002')}`,
      `https://kona.test${endpoints.passenger.cancelOrder('550e8400-e29b-41d4-a716-446655440002')}`,
      `https://kona.test${endpoints.payments.checkoutStk}`,
      `https://kona.test${endpoints.payments.intent('payment-1')}`,
      `https://kona.test${endpoints.payments.reconcileIntent('payment-1')}`,
      `https://kona.test${endpoints.helpline.sessions}`,
      `https://kona.test${endpoints.helpline.complaints}`,
    ]);
    expect(JSON.parse(calls[1].body ?? '{}')).toEqual({
      action_type: 'CREATE_TRIP',
      payload: booking,
    });
    expect(JSON.parse(calls[4].body ?? '{}')).toMatchObject({
      purpose: 'trip_fare',
      payer_phone_e164: '+254700000000',
      amount_minor: 45_000,
      order_id: '550e8400-e29b-41d4-a716-446655440002',
    });
    expect(JSON.parse(calls[7].body ?? '{}')).toEqual({
      order_id: '550e8400-e29b-41d4-a716-446655440002',
      locale: 'sw',
      urgency: 'sos',
    });
    expect(JSON.parse(calls[8].body ?? '{}')).toEqual({
      category: 'fare_dispute',
      severity: 'medium',
      description: 'The payment status does not match the provider prompt.',
      order_id: '550e8400-e29b-41d4-a716-446655440002',
      source_locale: 'en',
    });
    expect(calls[1].headers).toHaveProperty('Idempotency-Key', 'passenger-client-order-key');
    expect(calls[4].headers).toHaveProperty('Idempotency-Key', 'passenger-client-payment-key');
    expect(calls[8].headers).toHaveProperty('Idempotency-Key');
  });
});

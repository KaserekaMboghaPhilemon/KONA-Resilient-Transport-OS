import { TripPaymentOrchestrator } from '../TripPaymentOrchestrator';

jest.mock('../../database/knex', () => ({ knex: {} }));

const ORDER_ID = '123e4567-e89b-42d3-a456-426614174010';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174011';
const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174012';

describe('TripPaymentOrchestrator', () => {
  it('authorizes and settles M-Pesa, enterprise, mileage, and cash trips', async () => {
    const intent = {
      intent_id: '123e4567-e89b-42d3-a456-426614174013',
      payment_method: 'mpesa_stk' as const,
      status: 'succeeded' as const,
      amount_minor: 1000,
      order_id: ORDER_ID,
    };
    const paymentGateway = {
      getPaymentIntent: jest.fn().mockResolvedValue(intent),
      recordCashTripCommissionDebt: jest.fn().mockResolvedValue({
        debt_id: 'debt-1',
        commission_minor: 200,
      }),
    };
    const enterpriseContractService = {
      reserveContractAllowance: jest.fn().mockResolvedValue({ redemption_id: 'redemption-1' }),
      settleContractAllowance: jest.fn().mockResolvedValue({ redemption_id: 'redemption-1' }),
    };
    const mileageService = {
      reserveMileage: jest.fn().mockResolvedValue({ reservation_id: 'reservation-1' }),
      applyMileageUsage: jest.fn().mockResolvedValue({ usage_id: 'usage-1' }),
    };
    const onMpesaSettlement = jest.fn().mockResolvedValue({ journal_id: 'journal-1' });
    const orchestrator = new TripPaymentOrchestrator({
      paymentGateway,
      enterpriseContractService,
      mileageService,
      onMpesaSettlement,
    });
    const base = {
      order_id: ORDER_ID,
      driver_id: DRIVER_ID,
      gross_fare_minor: 1000,
      driver_share_bps: 8000,
      kona_commission_bps: 2000,
      idempotency_key: 'trip-payment-1',
    };

    const mpesa = await orchestrator.authorizeTripPayment({
      ...base,
      payment_method: 'mpesa_stk',
      payment_intent_id: intent.intent_id,
      payer_id: CLIENT_ID,
      payer_role: 'client',
    });
    expect(await orchestrator.completeTripPayment(mpesa)).toMatchObject({
      status: 'settled',
      driver_amount_minor: 800,
      commission_minor: 200,
      settlement: { journal_id: 'journal-1' },
    });

    const enterprise = await orchestrator.authorizeTripPayment({
      ...base,
      payment_method: 'enterprise_token',
      access_token: 'enterprise-access-token',
      requested_units: 4,
      vehicle_tier: 'car',
    });
    expect(await orchestrator.completeTripPayment(enterprise, { settled_units: 3 })).toMatchObject({
      payment_method: 'enterprise_token',
      status: 'settled',
    });

    const mileage = await orchestrator.authorizeTripPayment({
      ...base,
      payment_method: 'prepaid_mileage',
      client_id: CLIENT_ID,
      reserved_km: 10,
    });
    expect(await orchestrator.completeTripPayment(mileage, { actual_km: 8 })).toMatchObject({
      payment_method: 'prepaid_mileage',
      status: 'settled',
    });

    const cash = await orchestrator.authorizeTripPayment({
      ...base,
      payment_method: 'cash',
    });
    expect(await orchestrator.completeTripPayment(cash)).toMatchObject({
      payment_method: 'cash',
      status: 'completed',
      commission_minor: 200,
    });
    expect(enterpriseContractService.reserveContractAllowance).toHaveBeenCalledTimes(1);
    expect(mileageService.reserveMileage).toHaveBeenCalledTimes(1);
    expect(paymentGateway.recordCashTripCommissionDebt).toHaveBeenCalledWith({
      driver_id: DRIVER_ID,
      order_id: ORDER_ID,
      gross_fare_minor: 1000,
      commission_minor: 200,
    });
  });
});

import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  InMemoryPaymentGatewayStore,
  PaymentGatewayService,
} from '../../services/PaymentGatewayService';
import { createPaymentsRouter } from '../payments';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const ADMIN_ID = '123e4567-e89b-42d3-a456-426614174002';

function createApp(service: PaymentGatewayService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const identities = {
      'Bearer client': { userId: CLIENT_ID, role: 'client' },
      'Bearer driver': { userId: DRIVER_ID, role: 'driver' },
      'Bearer admin': { userId: ADMIN_ID, role: 'admin' },
    } as const;
    const authorization = req.header('authorization');
    const identity = authorization
      ? identities[authorization as keyof typeof identities]
      : undefined;
    if (identity) {
      req.authIdentity = {
        ...identity,
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      };
    }
    next();
  });
  app.use('/api/v1/payments', createPaymentsRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

function createService() {
  return new PaymentGatewayService({
    store: new InMemoryPaymentGatewayStore(),
    darajaClient: {
      initiateStkPush: jest.fn().mockResolvedValue({
        checkout_request_id: 'checkout-route-1',
        merchant_request_id: 'merchant-route-1',
      }),
      queryStkPushStatus: jest.fn().mockResolvedValue({
        ResultCode: '0',
        ResultDesc: 'Processed',
        MpesaReceiptNumber: 'ROUTE123',
      }),
      initiateB2cPayout: jest.fn().mockResolvedValue({
        originator_conversation_id: 'route-originator-1',
        conversation_id: 'route-conversation-1',
      }),
    },
  });
}

describe('payment routes', () => {
  const originalSecret = process.env.MPESA_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.MPESA_WEBHOOK_SECRET = 'payment-test-secret';
  });

  afterAll(() => {
    if (originalSecret === undefined) {
      delete process.env.MPESA_WEBHOOK_SECRET;
    } else {
      process.env.MPESA_WEBHOOK_SECRET = originalSecret;
    }
  });

  it('creates STK intents and enforces payer ownership on reads', async () => {
    const app = createApp(createService());
    const created = await request(app)
      .post('/api/v1/payments/checkout/stk')
      .set('Authorization', 'Bearer client')
      .set('Idempotency-Key', 'route-stk-1')
      .send({
        purpose: 'trip_fare',
        payer_phone_e164: '+254712345678',
        amount_minor: 300,
      });
    expect(created.status).toBe(201);
    expect(created.body.intent).toMatchObject({
      payer_id: CLIENT_ID,
      payer_role: 'client',
      status: 'pending_provider',
    });

    const ownerRead = await request(app)
      .get(`/api/v1/payments/intents/${created.body.intent.intent_id}`)
      .set('Authorization', 'Bearer client');
    const unrelatedRead = await request(app)
      .get(`/api/v1/payments/intents/${created.body.intent.intent_id}`)
      .set('Authorization', 'Bearer driver');
    const adminRead = await request(app)
      .get(`/api/v1/payments/intents/${created.body.intent.intent_id}`)
      .set('Authorization', 'Bearer admin');

    expect(ownerRead.status).toBe(200);
    expect(unrelatedRead.status).toBe(404);
    expect(adminRead.status).toBe(200);
  });

  it('validates checkout input and requires authentication for user routes', async () => {
    const app = createApp(createService());
    const unauthorized = await request(app)
      .post('/api/v1/payments/checkout/stk')
      .send({ purpose: 'trip_fare' });
    const invalid = await request(app)
      .post('/api/v1/payments/checkout/stk')
      .set('Authorization', 'Bearer client')
      .set('Idempotency-Key', 'invalid')
      .send({
        purpose: 'trip_fare',
        payer_phone_e164: 'not-a-phone',
        amount_minor: -1,
      });
    expect(unauthorized.status).toBe(401);
    expect(invalid.status).toBe(400);
  });

  it('accepts duplicate STK callbacks and rejects unauthenticated callbacks', async () => {
    const app = createApp(createService());
    const created = await request(app)
      .post('/api/v1/payments/checkout/stk')
      .set('Authorization', 'Bearer client')
      .set('Idempotency-Key', 'callback-stk-1')
      .send({
        purpose: 'trip_fare',
        payer_phone_e164: '+254712345678',
        amount_minor: 300,
      });
    const callback = {
      Body: {
        stkCallback: {
          CheckoutRequestID: 'checkout-route-1',
          ResultCode: 0,
          ResultDesc: 'Success',
          CallbackMetadata: {
            Item: [{ Name: 'MpesaReceiptNumber', Value: 'CALLBACK123' }],
          },
        },
      },
    };

    const unauthorized = await request(app)
      .post('/api/v1/payments/callbacks/stk')
      .send(callback);
    const first = await request(app)
      .post('/api/v1/payments/callbacks/stk')
      .set('x-mpesa-webhook-secret', 'payment-test-secret')
      .send(callback);
    const duplicate = await request(app)
      .post('/api/v1/payments/callbacks/stk')
      .set('x-mpesa-webhook-secret', 'payment-test-secret')
      .send(callback);
    expect(unauthorized.status).toBe(401);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    expect(duplicate.status).toBe(200);
    expect(created.body.intent.intent_id).toBeTruthy();
  });

  it('validates and confirms C2B callbacks using account reference with masked MSISDN', async () => {
    const service = createService();
    const intent = await service.createC2bPaymentIntent({
      idempotency_key: 'route-c2b-1',
      purpose: 'wallet_topup',
      payer_id: CLIENT_ID,
      payer_role: 'client',
      amount_minor: 400,
    });
    const app = createApp(service);
    const payload = {
      TransID: 'ROUTE-C2B-1',
      TransAmount: '400',
      BillRefNumber: intent.account_reference,
      MSISDN: '2547****5678',
    };
    const validation = await request(app)
      .post('/api/v1/payments/callbacks/c2b/validate')
      .set('x-mpesa-webhook-secret', 'payment-test-secret')
      .send(payload);
    const confirmation = await request(app)
      .post('/api/v1/payments/callbacks/c2b/confirm')
      .set('x-mpesa-webhook-secret', 'payment-test-secret')
      .send(payload);
    expect(validation.status).toBe(200);
    expect(validation.body).toEqual({ ResultCode: '0', ResultDesc: 'Accepted' });
    expect(confirmation.status).toBe(200);
    expect(confirmation.body).toEqual({ ResultCode: '0', ResultDesc: 'Accepted' });
  });

  it('creates B2C payouts, enforces driver ownership, and accepts verified result callbacks', async () => {
    const app = createApp(createService());
    const created = await request(app)
      .post('/api/v1/payments/payouts/b2c')
      .set('Authorization', 'Bearer driver')
      .set('Idempotency-Key', 'route-payout-1')
      .send({ phone_e164: '+254712345678', amount_minor: 1200 });
    expect(created.status).toBe(201);
    expect(created.body.payout).toMatchObject({
      driver_id: DRIVER_ID,
      status: 'pending_provider',
      conversation_id: 'route-conversation-1',
    });

    const owner = await request(app)
      .get(`/api/v1/payments/payouts/${created.body.payout.payout_id}`)
      .set('Authorization', 'Bearer driver');
    const unrelated = await request(app)
      .get(`/api/v1/payments/payouts/${created.body.payout.payout_id}`)
      .set('Authorization', 'Bearer client');
    expect(owner.status).toBe(200);
    expect(unrelated.status).toBe(403);

    const unauthorized = await request(app)
      .post('/api/v1/payments/callbacks/b2c/result')
      .send({ Result: { ConversationID: 'route-conversation-1', ResultCode: 0 } });
    const accepted = await request(app)
      .post('/api/v1/payments/callbacks/b2c/result')
      .set('x-mpesa-webhook-secret', 'payment-test-secret')
      .send({
        Result: {
          ConversationID: 'route-conversation-1',
          ResultCode: 0,
          ResultDesc: 'Success',
          TransactionID: 'B2C-ROUTE-1',
        },
      });
    expect(unauthorized.status).toBe(401);
    expect(accepted.status).toBe(200);
    expect(accepted.body).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  it('supports authorized refunds and cash commission debt settlement routes', async () => {
    const service = createService();
    const intent = await service.createStkPaymentIntent({
      idempotency_key: 'route-refund-1',
      purpose: 'trip_fare',
      payer_id: CLIENT_ID,
      payer_role: 'client',
      payer_phone_e164: '+254712345678',
      amount_minor: 300,
    });
    await service.processStkCallback({
      checkout_request_id: intent.checkout_request_id!,
      result_code: 0,
      raw_payload: { ResultCode: 0 },
    });
    const app = createApp(service);
    const forbiddenRefund = await request(app)
      .post(`/api/v1/payments/intents/${intent.intent_id}/refund`)
      .set('Authorization', 'Bearer client');
    const refunded = await request(app)
      .post(`/api/v1/payments/intents/${intent.intent_id}/refund`)
      .set('Authorization', 'Bearer admin');

    const accrued = await request(app)
      .post('/api/v1/payments/cash-debts')
      .set('Authorization', 'Bearer driver')
      .send({
        order_id: '123e4567-e89b-42d3-a456-426614174003',
        gross_fare_minor: 1000,
        commission_minor: 100,
      });
    const settled = await request(app)
      .post(`/api/v1/payments/cash-debts/${accrued.body.debt.debt_id}/settle`)
      .set('Authorization', 'Bearer driver')
      .send({ amount_minor: 100 });

    expect(forbiddenRefund.status).toBe(403);
    expect(refunded.status).toBe(200);
    expect(refunded.body.intent.status).toBe('refunded');
    expect(accrued.status).toBe(201);
    expect(settled.status).toBe(200);
    expect(settled.body.debt).toMatchObject({ status: 'settled', settled_minor: 100 });
  });
});

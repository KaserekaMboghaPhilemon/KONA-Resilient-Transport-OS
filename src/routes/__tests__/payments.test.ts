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
});

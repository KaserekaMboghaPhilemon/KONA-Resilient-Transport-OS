import express from 'express';
import request from 'supertest';
import { createPassengerRouter } from './passenger';
import { globalErrorHandler } from '../middleware/errorHandler';
import {
  PassengerBookingService,
  type PassengerOrderStore,
} from '../services/PassengerBookingService';
import type {
  CreatePassengerOrderRecord,
  PassengerOrderRow,
} from '../repositories/TripRepository';

const CLIENT_ID = '550e8400-e29b-41d4-a716-446655440001';
const ORDER_ID = '550e8400-e29b-41d4-a716-446655440002';
const booking = {
  pickup: {
    label: 'KONA HQ',
    latitude: -1.286389,
    longitude: 36.817223,
  },
  destination: {
    label: 'Westlands',
    latitude: -1.267,
    longitude: 36.811,
  },
  vehicle_tier: 'BODA_BODA' as const,
  terrain_type: 'GRAVEL' as const,
  order_mode: 'NORMAL' as const,
};

function createStore(): PassengerOrderStore {
  const rows = new Map<string, PassengerOrderRow>();
  const requestKeys = new Map<string, string>();
  const store: PassengerOrderStore = {
    async createPassengerOrder(record: CreatePassengerOrderRecord) {
      const requestKey = `${record.client_id}:${record.client_request_key}`;
      const existingOrderId = requestKeys.get(requestKey);
      if (existingOrderId) {
        const existing = rows.get(existingOrderId);
        if (existing) return existing;
      }
      const row: PassengerOrderRow = {
        ...record,
        order_id: ORDER_ID,
        active_driver_id: null,
        status: 'pending_payment',
        currency_code: 'KES',
        driver_share_bps: 8000,
        kona_commission_bps: 2000,
        created_at: '2026-12-10T10:00:00.000Z',
        updated_at: '2026-12-10T10:00:00.000Z',
      };
      rows.set(ORDER_ID, row);
      requestKeys.set(requestKey, ORDER_ID);
      return row;
    },
    async getPassengerOrder(clientId: string, orderId: string) {
      const row = rows.get(orderId);
      return row?.client_id === clientId ? row : undefined;
    },
    async cancelPassengerOrder(clientId: string, orderId: string) {
      const row = rows.get(orderId);
      if (
        !row ||
        row.client_id !== clientId ||
        !['pending_payment', 'awaiting_driver'].includes(row.status)
      ) {
        return undefined;
      }
      const cancelled = { ...row, status: 'cancelled' as const };
      rows.set(orderId, cancelled);
      return cancelled;
    },
  };
  return store;
}

function createTestApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.header('x-test-role') ?? 'client';
    req.authIdentity = {
      userId: req.header('x-test-user') ?? CLIENT_ID,
      role: role as 'client' | 'guest',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-jti',
    };
    next();
  });
  app.use('/api/v1/passenger', createPassengerRouter({
    service: new PassengerBookingService(createStore(), () =>
      Date.parse('2026-12-10T10:00:00.000Z'),
    ),
  }));
  app.use(globalErrorHandler);
  return app;
}

describe('Passenger quote and order API', () => {
  it('creates a quote for a guest using route distance, ETA, tier and terrain fare fixtures', async () => {
    const response = await request(createTestApp())
      .post('/api/v1/passenger/quotes')
      .set('Authorization', 'Bearer test')
      .set('x-test-role', 'guest')
      .send(booking);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.quote.trip_distance_meters).toBeGreaterThan(0);
    expect(response.body.quote.estimated_trip_eta_seconds).toBeGreaterThan(0);
    expect(response.body.quote.fare.total_minor).toBe(53_000);
    expect(response.body.quote.fare.currency).toBe('KES');
  });

  it('persists client orders, supports idempotent replay, reads status, and cancels pending orders', async () => {
    const app = createTestApp();
    const createOrder = () =>
      request(app)
        .post('/api/v1/passenger/orders')
        .set('Authorization', 'Bearer test')
        .set('Idempotency-Key', 'passenger-order-test-key-0001')
        .send({ action_type: 'CREATE_TRIP', payload: booking });

    const first = await createOrder();
    const replay = await createOrder();
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(first.body.order.order_id).toBe(replay.body.order.order_id);
    expect(first.body.order.status).toBe('pending_payment');

    const read = await request(app)
      .get(`/api/v1/passenger/orders/${ORDER_ID}`)
      .set('Authorization', 'Bearer test');
    expect(read.status).toBe(200);
    expect(read.body.order.pickup_label).toBe('KONA HQ');

    const cancelled = await request(app)
      .post(`/api/v1/passenger/orders/${ORDER_ID}/cancel`)
      .set('Authorization', 'Bearer test');
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order.status).toBe('cancelled');
  });

  it('rejects guest persistence and idempotency key reuse with a different payload', async () => {
    const app = createTestApp();
    const guest = await request(app)
      .post('/api/v1/passenger/orders')
      .set('Authorization', 'Bearer test')
      .set('x-test-role', 'guest')
      .set('Idempotency-Key', 'passenger-order-test-key-0001')
      .send(booking);
    expect(guest.status).toBe(403);

    const first = await request(app)
      .post('/api/v1/passenger/orders')
      .set('Authorization', 'Bearer test')
      .set('Idempotency-Key', 'passenger-order-test-key-0001')
      .send(booking);
    const conflicting = await request(app)
      .post('/api/v1/passenger/orders')
      .set('Authorization', 'Bearer test')
      .set('Idempotency-Key', 'passenger-order-test-key-0001')
      .send({
        ...booking,
        destination: { ...booking.destination, label: 'Different destination' },
      });

    expect(first.status).toBe(201);
    expect(conflicting.status).toBe(409);
  });
});

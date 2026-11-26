import express from 'express';
import request from 'supertest';

const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const ORDER_ID = '123e4567-e89b-42d3-a456-426614174002';
const mockOfferFirst = jest.fn();
const mockOfferQuery = {
  join: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  andWhere: jest.fn().mockReturnThis(),
  whereNull: jest.fn().mockReturnThis(),
  first: mockOfferFirst,
};
const mockKnex = jest.fn(() => mockOfferQuery);

jest.mock('../../database/knex', () => ({
  knex: mockKnex,
}));

jest.mock('../../controllers/SyncController', () => ({
  OfflineLedgerVerificationError: class extends Error {},
  SignatureAuthenticationError: class extends Error {},
  SyncController: {
    ingestOfflineLedgerBatch: jest.fn(),
    executeAction: jest.fn(),
  },
}));

import syncRouter from '../sync';

const app = express();
app.use((req, _res, next) => {
  if (req.header('authorization') === 'Bearer test-driver') {
    req.authIdentity = {
      userId: DRIVER_ID,
      role: 'driver',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-driver-jti',
    };
  } else if (req.header('authorization') === 'Bearer test-client') {
    req.authIdentity = {
      userId: '123e4567-e89b-42d3-a456-426614174000',
      role: 'client',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-client-jti',
    };
  }
  next();
});
app.use('/api/v1/sync', syncRouter);

function offerRow(overrides: Record<string, unknown> = {}) {
  return {
    dispatch_offer_id: '123e4567-e89b-42d3-a456-426614174003',
    order_id: ORDER_ID,
    source_h3_cell: '8928308280fffff',
    proximity_ring: 1,
    allocation_mode: 'fallback_hexagon',
    expires_at: new Date(Date.now() + 60_000),
    driver_id: DRIVER_ID,
    driver_vehicle_tier: 'Boda-Boda',
    requested_vehicle_tier: 'Boda-Boda',
    pickup_latitude: '0',
    pickup_longitude: '0',
    pickup_location_updated_at: new Date(),
    destination_latitude: '0',
    destination_longitude: '0.01',
    destination_location_updated_at: new Date(),
    terrain_type: 'Paved',
    terrain_factor: null,
    ...overrides,
  };
}

describe('GET /api/v1/sync/dispatch-offers/:orderId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOfferFirst.mockResolvedValue(offerRow());
  });

  it('attaches trip distance and vehicle-class estimate to the driver offer payload', async () => {
    const response = await request(app)
      .get(`/api/v1/sync/dispatch-offers/${ORDER_ID}`)
      .set('Authorization', 'Bearer test-driver');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.status).toBe('ok');
    expect(response.body.offer.payload).toMatchObject({
      source_h3_cell: '8928308280fffff',
      estimated_vehicle_tier: 'Boda-Boda',
      distance_estimate_is_stale: false,
    });
    expect(response.body.offer.payload.trip_distance_meters).toBeGreaterThan(1000);
    expect(response.body.offer.payload.estimated_trip_eta_seconds).toBeGreaterThan(0);
    expect(mockOfferQuery.andWhere).toHaveBeenCalledWith('o.driver_id', DRIVER_ID);
    expect(mockOfferQuery.andWhere).toHaveBeenCalledWith('o.status', 'offered');
    expect(mockOfferQuery.whereNull).toHaveBeenCalledWith('ro.active_driver_id');
  });

  it('returns an explicit stale estimate if order coordinates are absent', async () => {
    mockOfferFirst.mockResolvedValueOnce(
      offerRow({ pickup_latitude: null, pickup_longitude: null }),
    );

    const response = await request(app)
      .get(`/api/v1/sync/dispatch-offers/${ORDER_ID}`)
      .set('Authorization', 'Bearer test-driver');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'stale',
      offer: {
        payload: {
          trip_distance_meters: null,
          estimated_trip_eta_seconds: null,
          distance_estimate_is_stale: true,
        },
      },
    });
  });

  it('does not disclose an offer when its tier does not match the driver', async () => {
    mockOfferFirst.mockResolvedValueOnce(
      offerRow({ driver_vehicle_tier: 'Small Car-Taxi' }),
    );

    const response = await request(app)
      .get(`/api/v1/sync/dispatch-offers/${ORDER_ID}`)
      .set('Authorization', 'Bearer test-driver');

    expect(response.status).toBe(404);
  });

  it('requires a driver bearer identity and validates the order ID', async () => {
    const noBearer = await request(app).get(
      `/api/v1/sync/dispatch-offers/${ORDER_ID}`,
    );
    const clientBearer = await request(app)
      .get(`/api/v1/sync/dispatch-offers/${ORDER_ID}`)
      .set('Authorization', 'Bearer test-client');
    const invalidOrder = await request(app)
      .get('/api/v1/sync/dispatch-offers/not-a-uuid')
      .set('Authorization', 'Bearer test-driver');

    expect(noBearer.status).toBe(401);
    expect(clientBearer.status).toBe(403);
    expect(invalidOrder.status).toBe(400);
    expect(mockOfferFirst).not.toHaveBeenCalled();
  });
});

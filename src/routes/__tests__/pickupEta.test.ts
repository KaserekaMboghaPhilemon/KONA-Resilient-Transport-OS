import express from 'express';
import request from 'supertest';

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const TRIP_ID = '123e4567-e89b-42d3-a456-426614174002';
const mockOrder = jest.fn();
const mockLatestTelemetry = jest.fn();
const mockGuestSession = jest.fn();
const mockOrderQuery = {
  leftJoin: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  first: mockOrder,
};
const mockTelemetryQuery = {
  where: jest.fn().mockReturnThis(),
  orderBy: jest.fn().mockReturnThis(),
  first: mockLatestTelemetry,
};
const mockGuestSessionQuery = {
  where: jest.fn().mockReturnThis(),
  first: mockGuestSession,
};
const mockKnex = jest.fn((table: string) => {
  if (table === 'ride_orders as ro') return mockOrderQuery;
  if (table === 'trip_telemetry_points') return mockTelemetryQuery;
  if (table === 'guest_sessions') return mockGuestSessionQuery;
  return {};
});

jest.mock('../../database/knex', () => ({
  knex: mockKnex,
}));

import telemetryRouter from '../telemetry';

const app = express();
app.use((req, _res, next) => {
  const authorization = req.header('authorization');
  if (authorization === 'Bearer test-guest') {
    req.authIdentity = {
      userId: '123e4567-e89b-42d3-a456-426614174003',
      role: 'guest',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-guest-jti',
    };
  } else if (authorization === 'Bearer test-client') {
    req.authIdentity = {
      userId: CLIENT_ID,
      role: 'client',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-client-jti',
    };
  } else if (authorization === 'Bearer test-driver') {
    req.authIdentity = {
      userId: DRIVER_ID,
      role: 'driver',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-driver-jti',
    };
  } else if (authorization === 'Bearer unrelated-driver') {
    req.authIdentity = {
      userId: 'other-driver',
      role: 'driver',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'other-driver-jti',
    };
  }
  next();
});
app.use('/api/v1/telemetry', telemetryRouter);

function assignedOrder(overrides: Record<string, unknown> = {}) {
  return {
    order_id: TRIP_ID,
    client_id: CLIENT_ID,
    active_driver_id: DRIVER_ID,
    status: 'en_route_pickup',
    pickup_latitude: '0',
    pickup_longitude: '0.0001',
    pickup_location_updated_at: new Date(),
    terrain_type: 'Paved',
    terrain_factor: null,
    confirmed_vehicle_tier: 'Boda-Boda',
    driver_vehicle_tier: 'Boda-Boda',
    ...overrides,
  };
}

describe('GET /api/v1/telemetry/pickup-eta/:tripId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOrder.mockResolvedValue(assignedOrder());
    mockLatestTelemetry.mockResolvedValue({
      latitude: '0',
      longitude: '0',
      timestamp: Date.now(),
    });
    mockGuestSession.mockResolvedValue({
      guest_session_id: '123e4567-e89b-42d3-a456-426614174003',
    });
  });

  it('returns live pickup ETA, BLE handoff state and compact channel summaries to the client', async () => {
    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-client');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      status: 'ok',
      pickup_eta: {
        is_stale: false,
        ble_homing_active: true,
        vehicle_tier: 'Boda-Boda',
      },
      sms_summary: expect.stringContaining('BLE HOMING'),
      ussd_summary: expect.stringContaining('BLE HOMING'),
    });
    expect(response.body.sms_summary.length).toBeLessThanOrEqual(160);
    expect(response.body.base45_summary.length).toBeLessThan(160);
    expect(response.body.ble_scan_policy).toMatchObject({
      enabled: false,
      disabled_reason: 'battery_unknown',
      active_scan_duration_ms: expect.any(Number),
      pause_interval_ms: expect.any(Number),
      max_scan_cycles: expect.any(Number),
    });
  });

  it('surfaces optional H3 accuracy and cue guidance without changing legacy summaries', async () => {
    mockOrder.mockResolvedValue(
      assignedOrder({
        pickup_anchor_h3_cell: '8c28308280f1fff',
        pickup_anchor_h3_res: 12,
        pickup_accuracy_meters: '9.5',
        pickup_landmark: 'Near the blue clinic',
        voice_cue_code: 'TURN_LEFT',
        voice_cue_text: 'Turn left at the clinic',
      }),
    );

    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-client');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      pickup_anchor: {
        h3_cell: '8c28308280f1fff',
        h3_resolution: 12,
        accuracy_meters: 9.5,
      },
      unmapped_pickup_guidance: {
        status: 'gps_high_accuracy',
      },
      pickup_cues: {
        app: {
          pickup_landmark: 'Near the blue clinic',
          voice_cue_code: 'TURN_LEFT',
        },
        sms: 'L:Near the blue clinic V:TURN_LEFT',
        ussd: 'LANDMARK Near the blue clinic | CUE TURN_LEFT',
      },
      ble_scan_policy: { enabled: false },
    });
    expect(response.body.sms_summary).not.toContain('blue clinic');
    expect(response.body.ussd_summary).not.toContain('blue clinic');
  });

  it('surfaces an H3-only fallback when pickup coordinates are unavailable', async () => {
    mockOrder.mockResolvedValue(
      assignedOrder({
        pickup_latitude: null,
        pickup_longitude: null,
        pickup_location_updated_at: null,
        pickup_anchor_h3_cell: '8d28308280f1fff',
        pickup_anchor_h3_res: 13,
        pickup_accuracy_meters: '75',
      }),
    );

    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-client');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'stale',
      pickup_anchor: {
        h3_cell: '8d28308280f1fff',
        h3_resolution: 13,
        accuracy_meters: 75,
      },
      unmapped_pickup_guidance: {
        status: 'h3_anchor_fallback',
        guidance: expect.stringContaining('pickup grid anchor'),
      },
      ble_scan_policy: { enabled: false },
    });
  });

  it('returns an explicit stale fallback when no driver telemetry is available', async () => {
    mockLatestTelemetry.mockResolvedValue(undefined);

    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-driver');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'stale',
      pickup_eta: {
        pickup_distance_meters: null,
        pickup_eta_seconds: null,
        is_stale: true,
        ble_homing_active: false,
      },
      sms_summary: 'PICKUP GPS STALE ETA N/A',
      ussd_summary: 'GPS STALE - ETA N/A',
      ble_scan_policy: { enabled: false },
    });
  });

  it('does not disclose ETA to a bearer identity unrelated to the trip', async () => {
    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer unrelated-driver');

    expect(response.status).toBe(404);
    expect(mockLatestTelemetry).not.toHaveBeenCalled();
  });

  it('allows a guest only when its active unexpired session owns the order', async () => {
    const response = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-guest');

    expect(response.status).toBe(200);
    expect(mockGuestSessionQuery.where).toHaveBeenCalledWith({
      guest_session_id: '123e4567-e89b-42d3-a456-426614174003',
      active_order_id: TRIP_ID,
    });

    mockGuestSession.mockResolvedValueOnce(undefined);
    const unrelated = await request(app)
      .get(`/api/v1/telemetry/pickup-eta/${TRIP_ID}`)
      .set('Authorization', 'Bearer test-guest');
    expect(unrelated.status).toBe(404);
  });

  it('requires an authenticated driver or client and validates trip IDs', async () => {
    const missingIdentity = await request(app).get(
      `/api/v1/telemetry/pickup-eta/${TRIP_ID}`,
    );
    const invalidTripId = await request(app)
      .get('/api/v1/telemetry/pickup-eta/not-a-uuid')
      .set('Authorization', 'Bearer test-client');

    expect(missingIdentity.status).toBe(401);
    expect(invalidTripId.status).toBe(400);
    expect(mockOrder).not.toHaveBeenCalled();
  });
});

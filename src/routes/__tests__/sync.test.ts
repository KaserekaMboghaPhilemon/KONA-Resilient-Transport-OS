import express, { Application } from 'express';
import request from 'supertest';

jest.mock('../../controllers/SyncController', () => {
  class MockOfflineLedgerVerificationError extends Error {
    public readonly breachType: string;

    public readonly failedRowId?: number;

    constructor(breachType: string, failedRowId?: number) {
      super('mock breach');
      this.name = 'OfflineLedgerVerificationError';
      this.breachType = breachType;
      this.failedRowId = failedRowId;
    }
  }

  class MockSignatureAuthenticationError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'SignatureAuthenticationError';
    }
  }

  return {
    OfflineLedgerVerificationError: MockOfflineLedgerVerificationError,
    SignatureAuthenticationError: MockSignatureAuthenticationError,
    SyncController: {
      ingestOfflineLedgerBatch: jest.fn(),
      executeAction: jest.fn(),
    },
  };
});

import syncRouter from '../sync';
import {
  OfflineLedgerVerificationError,
  SyncController,
} from '../../controllers/SyncController';

const mockSyncController = SyncController as jest.Mocked<typeof SyncController>;

describe('POST /api/v1/sync/offline-batch', () => {
  const app: Application = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.header('authorization') === 'Bearer guest-token') {
      req.authIdentity = {
        userId: '90000000-0000-4000-8000-000000000009',
        role: 'guest',
        deviceId: 'guest-device',
        familyId: 'guest-family',
        jti: 'guest-jti',
      };
    }
    next();
  });
  app.use('/api/v1/sync', syncRouter);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects a guest bearer on driver-only dispatch routes', async () => {
    const response = await request(app)
      .get('/api/v1/sync/dispatch-offers/123e4567-e89b-42d3-a456-426614174000')
      .set('Authorization', 'Bearer guest-token');

    expect(response.status).toBe(403);
  });

  it('accepts a single offline action using the controller action contract', async () => {
    mockSyncController.executeAction.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/api/v1/sync/action')
      .send({
        idempotency_key: 'http-idem-1',
        order_id: 'order-1',
        action_type: 'order_status_update',
        payload: { status: 'in_trip' },
      });

    expect(res.status).toBe(200);
    expect(mockSyncController.executeAction).toHaveBeenCalledWith({
      idempotency_key: 'http-idem-1',
      order_id: 'order-1',
      action_type: 'ORDER_STATUS_UPDATE',
      payload: { status: 'in_trip', order_id: 'order-1' },
    });
  });

  it('normalizes MileageDeduction without changing the existing action envelope shape', async () => {
    mockSyncController.executeAction.mockResolvedValue(undefined);

    const res = await request(app)
      .post('/api/v1/sync/action')
      .send({
        idempotency_key: 'mileage-http-idem',
        order_id: 'order-mileage-1',
        action_type: 'mileage_deduction',
        payload: { actual_km: '4.125', phase: 'complete' },
      });

    expect(res.status).toBe(200);
    expect(mockSyncController.executeAction).toHaveBeenCalledWith({
      idempotency_key: 'mileage-http-idem',
      order_id: 'order-mileage-1',
      action_type: 'MILEAGE_DEDUCTION',
      payload: {
        actual_km: '4.125',
        phase: 'complete',
        order_id: 'order-mileage-1',
      },
    });
  });

  it('returns 200 on successful reconciliation', async () => {
    mockSyncController.ingestOfflineLedgerBatch.mockResolvedValue({
      success: true,
      acceptedRows: 2,
    });

    const res = await request(app)
      .post('/api/v1/sync/offline-batch')
      .send({
        driverId: 'driver-1',
        deviceId: 'device-1',
        rows: [],
        batchSignatureHex: '00',
        lastValidServerHash: null,
      });

    expect(res.status).toBe(200);
    expect(res.body.acceptedRows).toBe(2);
  });

  it('returns 400 with breach details when reconciliation fails', async () => {
    mockSyncController.ingestOfflineLedgerBatch.mockRejectedValue(
      new OfflineLedgerVerificationError('INVALID_SIGNATURE', 42),
    );

    const res = await request(app)
      .post('/api/v1/sync/offline-batch')
      .send({
        driverId: 'driver-2',
        deviceId: 'device-2',
        rows: [],
        batchSignatureHex: '00',
        lastValidServerHash: null,
      });

    expect(res.status).toBe(400);
    expect(res.body.breachType).toBe('INVALID_SIGNATURE');
    expect(res.body.failedRowId).toBe(42);
    expect(res.body.message).toContain('SUSPENDED_AUDIT');
  });
});

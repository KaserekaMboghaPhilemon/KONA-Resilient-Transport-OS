import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  EnterpriseContractService,
  InMemoryEnterpriseContractStore,
} from '../../services/EnterpriseContractService';
import { createAccountsRouter } from '../accounts';

jest.mock('../../database/knex', () => ({ knex: {} }));

const NOW = new Date('2026-12-02T10:00:00.000Z');
const ADMIN_ID = '123e4567-e89b-42d3-a456-426614174000';
const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174001';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174002';
const GUEST_ID = '123e4567-e89b-42d3-a456-426614174003';
const ORDER_ID = '123e4567-e89b-42d3-a456-426614174004';

function createRouteApp(enterpriseService: EnterpriseContractService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    const identities = {
      'Bearer admin': { userId: ADMIN_ID, role: 'admin' },
      'Bearer operator': { userId: ADMIN_ID, role: 'operator' },
      'Bearer client': { userId: CLIENT_ID, role: 'client' },
      'Bearer driver': { userId: DRIVER_ID, role: 'driver' },
      'Bearer guest': { userId: GUEST_ID, role: 'guest' },
    } as const;
    const identity = authorization ? identities[authorization as keyof typeof identities] : null;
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
  app.use(
    '/api/v1/accounts',
    createAccountsRouter({ enterpriseService }),
  );
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('enterprise organization contract routes', () => {
  it('creates organizations, members, contracts, and single-display worker tokens', async () => {
    const enterpriseService = new EnterpriseContractService({
      store: new InMemoryEnterpriseContractStore(),
      clock: () => NOW,
    });
    const app = createRouteApp(enterpriseService);

    const organizationResponse = await request(app)
      .post('/api/v1/accounts/organizations')
      .set('Authorization', 'Bearer admin')
      .send({
        name: 'Regional Aid Fleet',
        org_type: 'ngo_cbo',
        contact_phone_e164: '+254700000001',
      });
    expect(organizationResponse.status).toBe(201);
    expect(organizationResponse.body.organization).toMatchObject({
      name: 'Regional Aid Fleet',
      default_currency_code: 'KES',
    });
    const orgId = organizationResponse.body.organization.org_id as string;

    const memberResponse = await request(app)
      .post(`/api/v1/accounts/organizations/${orgId}/members`)
      .set('Authorization', 'Bearer operator')
      .send({
        subject_id: CLIENT_ID,
        subject_role: 'client',
        org_role: 'org_worker',
        worker_badge_code: 'NPO-008',
      });
    expect(memberResponse.status).toBe(201);
    const membershipId = memberResponse.body.member.membership_id as string;

    const contractResponse = await request(app)
      .post(`/api/v1/accounts/organizations/${orgId}/contracts`)
      .set('Authorization', 'Bearer admin')
      .send({
        contract_code: 'AID-2026-001',
        allowance_unit: 'mileage_meters',
        total_quota: 5,
        allowed_vehicle_tiers: ['boda', 'car'],
        max_per_trip_quota: 4,
        starts_at: new Date(NOW.getTime() - 60_000).toISOString(),
        expires_at: new Date(NOW.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      });
    expect(contractResponse.status).toBe(201);
    const contractId = contractResponse.body.contract.contract_id as string;

    const tokenResponse = await request(app)
      .post(`/api/v1/accounts/organizations/${orgId}/tokens`)
      .set('Authorization', 'Bearer admin')
      .send({
        contract_id: contractId,
        assigned_membership_id: membershipId,
        allocated_quota: 5,
        allowed_vehicle_tiers: ['boda'],
        expires_at: new Date(NOW.getTime() + 12 * 60 * 60 * 1000).toISOString(),
      });
    expect(tokenResponse.status).toBe(201);
    expect(tokenResponse.body.access_token).toMatch(/^kona_/);
    expect(tokenResponse.body.token_record).not.toHaveProperty('token_hash');
    expect(tokenResponse.body.token_record).not.toHaveProperty('access_token');

    const deniedGuestAdminAction = await request(app)
      .post('/api/v1/accounts/organizations')
      .set('Authorization', 'Bearer guest')
      .send({
        name: 'Not allowed',
        org_type: 'enterprise',
        contact_phone_e164: '+254700000001',
      });
    expect(deniedGuestAdminAction.status).toBe(403);
  });

  it('allows guest booking with an organization token and enforces reserve/settle idempotency', async () => {
    const enterpriseService = new EnterpriseContractService({
      store: new InMemoryEnterpriseContractStore(),
      clock: () => NOW,
    });
    const app = createRouteApp(enterpriseService);
    const organization = await enterpriseService.createOrganization({
      name: 'KONA Travel Partner',
      org_type: 'fleet_partner',
      contact_phone_e164: '+254700000002',
    });
    const contract = await enterpriseService.createOrganizationContract({
      org_id: organization.org_id,
      contract_code: 'TRAVEL-2026',
      allowance_unit: 'trip_count',
      total_quota: 5,
      allowed_vehicle_tiers: ['boda', 'car'],
      max_per_trip_quota: 4,
      starts_at: new Date(NOW.getTime() - 60_000),
      expires_at: new Date(NOW.getTime() + 24 * 60 * 60 * 1000),
    });
    const issued = await enterpriseService.issueWorkerAccessToken({
      org_id: organization.org_id,
      contract_id: contract.contract_id,
      allocated_quota: 5,
      allowed_vehicle_tiers: ['boda'],
      expires_at: new Date(NOW.getTime() + 12 * 60 * 60 * 1000),
    });

    const blockedCar = await request(app)
      .post('/api/v1/accounts/organizations/tokens/reserve')
      .set('Authorization', 'Bearer guest')
      .set('Idempotency-Key', 'guest-car-redemption')
      .send({
        access_token: issued.access_token,
        order_id: ORDER_ID,
        requested_units: 1,
        vehicle_tier: 'car',
      });
    expect(blockedCar.status).toBe(403);

    const reservationBody = {
      access_token: issued.access_token,
      order_id: ORDER_ID,
      requested_units: 4,
      vehicle_tier: 'boda',
    };
    const reserved = await request(app)
      .post('/api/v1/accounts/organizations/tokens/reserve')
      .set('Authorization', 'Bearer guest')
      .set('Idempotency-Key', 'guest-reserve-001')
      .send(reservationBody);
    const replay = await request(app)
      .post('/api/v1/accounts/organizations/tokens/reserve')
      .set('Authorization', 'Bearer guest')
      .set('Idempotency-Key', 'guest-reserve-001')
      .send(reservationBody);
    const overdraw = await request(app)
      .post('/api/v1/accounts/organizations/tokens/reserve')
      .set('Authorization', 'Bearer client')
      .set('Idempotency-Key', 'guest-reserve-overdraw')
      .send({
        ...reservationBody,
        order_id: '123e4567-e89b-42d3-a456-426614174005',
        requested_units: 2,
      });

    expect(reserved.status).toBe(200);
    expect(reserved.body.redemption).toMatchObject({
      status: 'reserved',
      reserved_units: 4,
      order_id: ORDER_ID,
    });
    expect(replay.body.redemption).toEqual(reserved.body.redemption);
    expect(overdraw.status).toBe(409);
    expect(overdraw.body.code).toBe('ALLOWANCE_EXHAUSTED');

    const settled = await request(app)
      .post('/api/v1/accounts/organizations/tokens/settle')
      .set('Authorization', 'Bearer driver')
      .set('Idempotency-Key', 'guest-reserve-001')
      .send({ settled_units: 2 });
    const settlementReplay = await request(app)
      .post('/api/v1/accounts/organizations/tokens/settle')
      .set('Authorization', 'Bearer driver')
      .set('Idempotency-Key', 'guest-reserve-001')
      .send({ settled_units: 2 });

    expect(settled.status).toBe(200);
    expect(settled.body.redemption).toMatchObject({
      status: 'settled',
      reserved_units: 4,
      settled_units: 2,
    });
    expect(settlementReplay.body.redemption).toEqual(settled.body.redemption);
  });
});

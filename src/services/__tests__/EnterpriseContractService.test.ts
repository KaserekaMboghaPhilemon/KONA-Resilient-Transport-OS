import { createHash } from 'node:crypto';
import {
  EnterpriseContractService,
  InMemoryEnterpriseContractStore,
} from '../EnterpriseContractService';

jest.mock('../../database/knex', () => ({ knex: {} }));

const NOW = new Date('2026-12-02T10:00:00.000Z');
const ORDER_ID = '123e4567-e89b-42d3-a456-426614174000';

async function createFixture(options: {
  totalQuota?: number;
  allocatedQuota?: number | null;
  contractTiers?: ('boda' | 'tuk_tuk' | 'car')[];
  tokenTiers?: ('boda' | 'tuk_tuk' | 'car')[] | null;
  maxPerTripQuota?: number | null;
} = {}) {
  const store = new InMemoryEnterpriseContractStore();
  const service = new EnterpriseContractService({
    store,
    clock: () => NOW,
  });
  const organization = await service.createOrganization({
    name: 'KONA Community Transport',
    org_type: 'enterprise',
    contact_phone_e164: '+254700000001',
  });
  const member = await service.addOrganizationMember({
    org_id: organization.org_id,
    subject_id: '123e4567-e89b-42d3-a456-426614174001',
    subject_role: 'client',
    org_role: 'org_worker',
  });
  const contract = await service.createOrganizationContract({
    org_id: organization.org_id,
    contract_code: 'CONTRACT-TEST',
    allowance_unit: 'mileage_meters',
    total_quota: options.totalQuota ?? 5,
    allowed_vehicle_tiers: options.contractTiers ?? ['boda'],
    max_per_trip_quota: options.maxPerTripQuota ?? null,
    starts_at: new Date(NOW.getTime() - 60_000),
    expires_at: new Date(NOW.getTime() + 24 * 60 * 60 * 1000),
  });
  const accessTokenResult = await service.issueWorkerAccessToken({
    org_id: organization.org_id,
    contract_id: contract.contract_id,
    assigned_membership_id: member.membership_id,
    allocated_quota: options.allocatedQuota === undefined ? 5 : options.allocatedQuota,
    allowed_vehicle_tiers:
      options.tokenTiers === undefined ? null : options.tokenTiers,
    expires_at: new Date(NOW.getTime() + 12 * 60 * 60 * 1000),
  });
  return {
    store,
    service,
    organization,
    member,
    contract,
    accessToken: accessTokenResult.access_token,
    tokenRecord: accessTokenResult.token_record,
  };
}

describe('EnterpriseContractService', () => {
  it('issues a one-time raw worker token and persists only its SHA-256 hash', async () => {
    const store = new InMemoryEnterpriseContractStore();
    const service = new EnterpriseContractService({ store, clock: () => NOW });
    const org = await service.createOrganization({
      name: 'KONA Enterprise',
      org_type: 'enterprise',
      contact_phone_e164: '+254700000001',
    });
    const contract = await service.createOrganizationContract({
      org_id: org.org_id,
      contract_code: 'KONA-ONE-TIME',
      allowance_unit: 'trip_count',
      total_quota: 10,
      allowed_vehicle_tiers: ['boda', 'car'],
      starts_at: new Date(NOW.getTime() - 1_000),
      expires_at: new Date(NOW.getTime() + 60_000),
    });
    const storeIssue = jest.spyOn(store, 'issueWorkerAccessToken');

    const issued = await service.issueWorkerAccessToken({
      org_id: org.org_id,
      contract_id: contract.contract_id,
      expires_at: new Date(NOW.getTime() + 30_000),
    });

    expect(issued.access_token).toMatch(/^kona_[A-Za-z0-9_-]+$/);
    expect(issued.token_record).not.toHaveProperty('token_hash');
    expect(storeIssue.mock.calls[0][0].token_hash).toBe(
      createHash('sha256').update(issued.access_token, 'utf8').digest('hex'),
    );
    expect(storeIssue.mock.calls[0][0].token_prefix).toBe(
      issued.access_token.slice(0, 12),
    );
  });

  it('enforces contract motorcycle-only and token-level vehicle restrictions', async () => {
    const motorcycleOnly = await createFixture({
      contractTiers: ['boda'],
      tokenTiers: null,
    });
    await expect(
      motorcycleOnly.service.reserveContractAllowance({
        access_token: motorcycleOnly.accessToken,
        order_id: ORDER_ID,
        idempotency_key: 'vehicle-car-contract',
        requested_units: 1,
        vehicle_tier: 'car',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'VEHICLE_TIER_NOT_ALLOWED' });

    const tokenRestricted = await createFixture({
      contractTiers: ['boda', 'car'],
      tokenTiers: ['boda'],
    });
    await expect(
      tokenRestricted.service.reserveContractAllowance({
        access_token: tokenRestricted.accessToken,
        order_id: ORDER_ID,
        idempotency_key: 'vehicle-car-token',
        requested_units: 1,
        vehicle_tier: 'car',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'VEHICLE_TIER_NOT_ALLOWED' });
    await expect(
      tokenRestricted.service.reserveContractAllowance({
        access_token: tokenRestricted.accessToken,
        order_id: ORDER_ID,
        idempotency_key: 'vehicle-boda-token',
        requested_units: 1,
        vehicle_tier: 'boda',
      }),
    ).resolves.toMatchObject({ status: 'reserved', vehicle_tier: 'boda' });
  });

  it('prevents quota overdraw and idempotently settles and releases reservations', async () => {
    const { service, accessToken } = await createFixture({
      totalQuota: 5,
      allocatedQuota: 5,
      maxPerTripQuota: 4,
    });
    const first = await service.reserveContractAllowance({
      access_token: accessToken,
      order_id: ORDER_ID,
      idempotency_key: 'reserve-one',
      requested_units: 4,
      vehicle_tier: 'boda',
    });
    const replay = await service.reserveContractAllowance({
      access_token: accessToken,
      order_id: ORDER_ID,
      idempotency_key: 'reserve-one',
      requested_units: 4,
      vehicle_tier: 'boda',
    });

    expect(replay).toEqual(first);
    await expect(
      service.reserveContractAllowance({
        access_token: accessToken,
        order_id: '123e4567-e89b-42d3-a456-426614174002',
        idempotency_key: 'reserve-overdraw',
        requested_units: 2,
        vehicle_tier: 'boda',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'ALLOWANCE_EXHAUSTED' });

    const settled = await service.settleContractAllowance({
      idempotency_key: 'reserve-one',
      settled_units: 2,
    });
    const settlementReplay = await service.settleContractAllowance({
      idempotency_key: 'reserve-one',
      settled_units: 2,
    });
    expect(settled.status).toBe('settled');
    expect(settled.settled_units).toBe(2);
    expect(settlementReplay).toEqual(settled);
    await expect(
      service.settleContractAllowance({
        idempotency_key: 'reserve-one',
        settled_units: 1,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });

    const next = await service.reserveContractAllowance({
      access_token: accessToken,
      order_id: '123e4567-e89b-42d3-a456-426614174002',
      idempotency_key: 'reserve-after-settlement',
      requested_units: 3,
      vehicle_tier: 'boda',
    });
    expect(next.status).toBe('reserved');
    const released = await service.releaseContractAllowance({
      idempotency_key: 'reserve-after-settlement',
    });
    const releaseReplay = await service.releaseContractAllowance({
      idempotency_key: 'reserve-after-settlement',
    });
    expect(released.status).toBe('released');
    expect(releaseReplay).toEqual(released);

    await expect(
      service.reserveContractAllowance({
        access_token: accessToken,
        order_id: '123e4567-e89b-42d3-a456-426614174003',
        idempotency_key: 'reserve-after-release',
        requested_units: 3,
        vehicle_tier: 'boda',
      }),
    ).resolves.toMatchObject({ status: 'reserved' });
  });
});

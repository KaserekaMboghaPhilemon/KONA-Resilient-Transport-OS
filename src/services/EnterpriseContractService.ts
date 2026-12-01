import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireE164Phone,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';

export type OrganizationType = 'enterprise' | 'ngo_cbo' | 'fleet_partner' | 'government';
export type OrganizationSubjectRole = 'client' | 'driver' | 'admin' | 'operator';
export type OrganizationRole = 'org_admin' | 'org_dispatcher' | 'org_worker';
export type OrganizationMemberStatus = 'active' | 'suspended';
export type ContractAllowanceUnit = 'mileage_meters' | 'trip_count';
export type OrganizationContractStatus =
  | 'draft'
  | 'active'
  | 'exhausted'
  | 'expired'
  | 'suspended';
export type EnterpriseVehicleTier = 'boda' | 'tuk_tuk' | 'car';
export type OrganizationRedemptionStatus = 'reserved' | 'settled' | 'released';

export interface Organization {
  org_id: string;
  name: string;
  org_type: OrganizationType;
  contact_phone_e164: string;
  contact_email: string | null;
  default_currency_code: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface OrganizationMember {
  membership_id: string;
  org_id: string;
  subject_id: string;
  subject_role: OrganizationSubjectRole;
  org_role: OrganizationRole;
  worker_badge_code: string | null;
  status: OrganizationMemberStatus;
  created_at: Date;
  updated_at: Date;
}

export interface OrganizationContract {
  contract_id: string;
  org_id: string;
  contract_code: string;
  allowance_unit: ContractAllowanceUnit;
  total_quota: number;
  reserved_quota: number;
  consumed_quota: number;
  allowed_vehicle_tiers: EnterpriseVehicleTier[];
  max_per_trip_quota: number | null;
  status: OrganizationContractStatus;
  starts_at: Date;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface OrganizationAccessToken {
  token_id: string;
  contract_id: string;
  org_id: string;
  assigned_membership_id: string | null;
  token_hash: string;
  token_prefix: string;
  allocated_quota: number | null;
  reserved_quota: number;
  consumed_quota: number;
  allowed_vehicle_tiers: EnterpriseVehicleTier[] | null;
  expires_at: Date;
  revoked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type PublicOrganizationAccessToken = Omit<OrganizationAccessToken, 'token_hash'>;

export interface OrganizationTokenRedemption {
  redemption_id: string;
  token_id: string;
  contract_id: string;
  order_id: string;
  idempotency_key: string;
  vehicle_tier: EnterpriseVehicleTier;
  reserved_units: number;
  settled_units: number | null;
  status: OrganizationRedemptionStatus;
  created_at: Date;
  updated_at: Date;
}

export interface CreateOrganizationInput {
  name: string;
  org_type: OrganizationType;
  contact_phone_e164: string;
  contact_email?: string | null;
  default_currency_code?: string;
}

export interface AddOrganizationMemberInput {
  org_id: string;
  subject_id: string;
  subject_role: OrganizationSubjectRole;
  org_role: OrganizationRole;
  worker_badge_code?: string | null;
  status?: OrganizationMemberStatus;
}

export interface CreateOrganizationContractInput {
  org_id: string;
  contract_code: string;
  allowance_unit: ContractAllowanceUnit;
  total_quota: number;
  allowed_vehicle_tiers: EnterpriseVehicleTier[];
  max_per_trip_quota?: number | null;
  status?: OrganizationContractStatus;
  starts_at: Date | string;
  expires_at: Date | string;
}

export interface IssueWorkerAccessTokenInput {
  org_id: string;
  contract_id: string;
  assigned_membership_id?: string | null;
  allocated_quota?: number | null;
  allowed_vehicle_tiers?: EnterpriseVehicleTier[] | null;
  expires_at: Date | string;
}

export interface ReserveContractAllowanceInput {
  access_token: string;
  order_id: string;
  idempotency_key: string;
  requested_units: number;
  vehicle_tier: EnterpriseVehicleTier;
}

export interface SettleContractAllowanceInput {
  idempotency_key: string;
  settled_units: number;
}

export interface ReleaseContractAllowanceInput {
  idempotency_key: string;
}

interface StoredReserveContractAllowanceInput
  extends Omit<ReserveContractAllowanceInput, 'access_token'> {
  token_hash: string;
}

export interface EnterpriseContractStore {
  createOrganization(organization: Organization): Promise<Organization>;
  addOrganizationMember(member: OrganizationMember): Promise<OrganizationMember>;
  createOrganizationContract(contract: OrganizationContract): Promise<OrganizationContract>;
  issueWorkerAccessToken(
    token: OrganizationAccessToken,
    now: Date,
  ): Promise<OrganizationAccessToken>;
  reserveContractAllowance(
    input: StoredReserveContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption>;
  settleContractAllowance(
    input: SettleContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption>;
  releaseContractAllowance(
    input: ReleaseContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption>;
}

export interface EnterpriseContractServiceOptions {
  store?: EnterpriseContractStore;
  clock?: () => Date;
}

const ORGANIZATION_TYPES = [
  'enterprise',
  'ngo_cbo',
  'fleet_partner',
  'government',
] as const;
const SUBJECT_ROLES = ['client', 'driver', 'admin', 'operator'] as const;
const ORGANIZATION_ROLES = ['org_admin', 'org_dispatcher', 'org_worker'] as const;
const MEMBER_STATUSES = ['active', 'suspended'] as const;
const ALLOWANCE_UNITS = ['mileage_meters', 'trip_count'] as const;
const CONTRACT_STATUSES = ['draft', 'active', 'exhausted', 'expired', 'suspended'] as const;
const VEHICLE_TIERS = ['boda', 'tuk_tuk', 'car'] as const;
const REDEMPTION_STATUSES = ['reserved', 'settled', 'released'] as const;

function validationError(
  status: number,
  code: string,
  message: string,
): HttpValidationError {
  return new HttpValidationError(status, code, message);
}

function requireQuota(value: unknown, field: string, allowZero = false): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    (allowZero ? value < 0 : value <= 0)
  ) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a ${allowZero ? 'non-negative' : 'positive'} safe integer.`,
      { field },
    );
  }
  return value;
}

function parseDate(value: Date | string, field: string): Date {
  const parsed = value instanceof Date ? new Date(value) : new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', `${field} must be a valid date.`, {
      field,
    });
  }
  return parsed;
}

function normalizeQuota(value: number | string | null): number | null {
  if (value === null) return null;
  const numeric = Number(value);
  if (!Number.isSafeInteger(numeric)) {
    throw new Error('Stored contract quota exceeds the supported safe integer range.');
  }
  return numeric;
}

function cloneDate(value: Date | string | null): Date | null {
  return value === null ? null : new Date(value);
}

function cloneOrganization(row: Organization): Organization {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneMember(row: OrganizationMember): OrganizationMember {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneContract(row: OrganizationContract): OrganizationContract {
  return {
    ...row,
    allowed_vehicle_tiers: [...row.allowed_vehicle_tiers],
    starts_at: new Date(row.starts_at),
    expires_at: new Date(row.expires_at),
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneAccessToken(row: OrganizationAccessToken): OrganizationAccessToken {
  return {
    ...row,
    allowed_vehicle_tiers: row.allowed_vehicle_tiers
      ? [...row.allowed_vehicle_tiers]
      : null,
    expires_at: new Date(row.expires_at),
    revoked_at: cloneDate(row.revoked_at),
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneRedemption(row: OrganizationTokenRedemption): OrganizationTokenRedemption {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function ensureOrgActive(org: Organization | null): asserts org is Organization {
  if (!org) {
    throw validationError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
  }
  if (!org.is_active) {
    throw validationError(409, 'ORGANIZATION_INACTIVE', 'Organization is inactive.');
  }
}

function ensureContractBookable(contract: OrganizationContract | null, now: Date): asserts contract is OrganizationContract {
  if (!contract) {
    throw validationError(404, 'CONTRACT_NOT_FOUND', 'Organization contract not found.');
  }
  if (
    contract.status !== 'active' ||
    now.getTime() < contract.starts_at.getTime() ||
    now.getTime() > contract.expires_at.getTime()
  ) {
    throw validationError(409, 'CONTRACT_NOT_ACTIVE', 'Organization contract is not active.');
  }
}

function ensureMembershipActive(member: OrganizationMember | null): asserts member is OrganizationMember {
  if (!member || member.status !== 'active') {
    throw validationError(403, 'MEMBERSHIP_INACTIVE', 'Assigned organization membership is not active.');
  }
}

function ensureTokenUsable(token: OrganizationAccessToken | null, now: Date): asserts token is OrganizationAccessToken {
  if (!token) {
    throw validationError(404, 'ACCESS_TOKEN_NOT_FOUND', 'Organization access token not found.');
  }
  if (token.revoked_at) {
    throw validationError(409, 'ACCESS_TOKEN_REVOKED', 'Organization access token has been revoked.');
  }
  if (token.expires_at.getTime() <= now.getTime()) {
    throw validationError(410, 'ACCESS_TOKEN_EXPIRED', 'Organization access token has expired.');
  }
}

function ensureVehicleAllowed(
  contract: OrganizationContract,
  token: OrganizationAccessToken,
  vehicleTier: EnterpriseVehicleTier,
): void {
  const allowed = token.allowed_vehicle_tiers ?? contract.allowed_vehicle_tiers;
  if (!allowed.includes(vehicleTier)) {
    throw validationError(
      403,
      'VEHICLE_TIER_NOT_ALLOWED',
      'Vehicle tier is not allowed by this contract access token.',
    );
  }
}

function ensureQuotaAvailable(
  contract: OrganizationContract,
  token: OrganizationAccessToken,
  units: number,
): void {
  if (
    contract.max_per_trip_quota !== null &&
    units > contract.max_per_trip_quota
  ) {
    throw validationError(409, 'TRIP_QUOTA_EXCEEDED', 'Requested units exceed the per-trip quota.');
  }
  const contractAvailable =
    contract.total_quota - contract.reserved_quota - contract.consumed_quota;
  const tokenAvailable =
    token.allocated_quota === null
      ? Number.POSITIVE_INFINITY
      : token.allocated_quota - token.reserved_quota - token.consumed_quota;
  if (units > contractAvailable || units > tokenAvailable) {
    throw validationError(409, 'ALLOWANCE_EXHAUSTED', 'Insufficient contract allowance remains.');
  }
}

function sameReservation(
  existing: OrganizationTokenRedemption,
  tokenId: string,
  input: StoredReserveContractAllowanceInput,
): boolean {
  return (
    existing.token_id === tokenId &&
    existing.order_id === input.order_id &&
    existing.vehicle_tier === input.vehicle_tier &&
    existing.reserved_units === input.requested_units
  );
}

function assertSameReservation(
  existing: OrganizationTokenRedemption,
  tokenId: string,
  input: StoredReserveContractAllowanceInput,
): void {
  if (!sameReservation(existing, tokenId, input)) {
    throw validationError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency key was already used for a different allowance reservation.',
    );
  }
}

function getPublicTokenRecord(
  token: OrganizationAccessToken,
): PublicOrganizationAccessToken {
  const { token_hash: _tokenHash, ...publicRecord } = token;
  return publicRecord;
}

export class InMemoryEnterpriseContractStore implements EnterpriseContractStore {
  private readonly organizations = new Map<string, Organization>();
  private readonly members = new Map<string, OrganizationMember>();
  private readonly contracts = new Map<string, OrganizationContract>();
  private readonly tokens = new Map<string, OrganizationAccessToken>();
  private readonly redemptions = new Map<string, OrganizationTokenRedemption>();
  private readonly redemptionKeys = new Map<string, string>();

  async createOrganization(organization: Organization): Promise<Organization> {
    this.organizations.set(organization.org_id, cloneOrganization(organization));
    return cloneOrganization(organization);
  }

  async addOrganizationMember(member: OrganizationMember): Promise<OrganizationMember> {
    if (!this.organizations.has(member.org_id)) {
      throw validationError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    const duplicate = [...this.members.values()].some(
      (row) =>
        row.org_id === member.org_id &&
        row.subject_id === member.subject_id &&
        row.subject_role === member.subject_role,
    );
    if (duplicate) {
      throw validationError(409, 'MEMBERSHIP_EXISTS', 'Organization membership already exists.');
    }
    this.members.set(member.membership_id, cloneMember(member));
    return cloneMember(member);
  }

  async createOrganizationContract(
    contract: OrganizationContract,
  ): Promise<OrganizationContract> {
    if (!this.organizations.has(contract.org_id)) {
      throw validationError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
    }
    if ([...this.contracts.values()].some((row) => row.contract_code === contract.contract_code)) {
      throw validationError(409, 'CONTRACT_CODE_EXISTS', 'Contract code already exists.');
    }
    this.contracts.set(contract.contract_id, cloneContract(contract));
    return cloneContract(contract);
  }

  async issueWorkerAccessToken(
    token: OrganizationAccessToken,
    now: Date,
  ): Promise<OrganizationAccessToken> {
    const contract = this.contracts.get(token.contract_id) ?? null;
    const org = this.organizations.get(token.org_id) ?? null;
    ensureOrgActive(org);
    ensureContractBookable(contract, now);
    if (contract.org_id !== token.org_id) {
      throw validationError(404, 'CONTRACT_NOT_FOUND', 'Organization contract not found.');
    }
    if (token.assigned_membership_id) {
      const member = this.members.get(token.assigned_membership_id) ?? null;
      ensureMembershipActive(member);
      if (member.org_id !== token.org_id) {
        throw validationError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
    }
    if (token.expires_at.getTime() > contract.expires_at.getTime()) {
      throw validationError(400, 'VALIDATION_ERROR', 'Token expiry cannot exceed contract expiry.');
    }
    if (
      token.allocated_quota !== null &&
      token.allocated_quota > contract.total_quota
    ) {
      throw validationError(400, 'VALIDATION_ERROR', 'Allocated token quota cannot exceed contract quota.');
    }
    this.tokens.set(token.token_id, cloneAccessToken(token));
    return cloneAccessToken(token);
  }

  async reserveContractAllowance(
    input: StoredReserveContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    const existingId = this.redemptionKeys.get(input.idempotency_key);
    if (existingId) {
      const existing = this.redemptions.get(existingId)!;
      const existingToken = this.tokens.get(existing.token_id);
      assertSameReservation(
        existing,
        existingToken?.token_hash === input.token_hash ? existing.token_id : '',
        input,
      );
      return cloneRedemption(existing);
    }

    const token = [...this.tokens.values()].find((row) => row.token_hash === input.token_hash) ?? null;
    ensureTokenUsable(token, now);
    const contract = this.contracts.get(token.contract_id) ?? null;
    ensureContractBookable(contract, now);
    const org = this.organizations.get(token.org_id) ?? null;
    ensureOrgActive(org);
    if (contract.org_id !== token.org_id) {
      throw validationError(404, 'CONTRACT_NOT_FOUND', 'Organization contract not found.');
    }
    if (token.assigned_membership_id) {
      const member = this.members.get(token.assigned_membership_id) ?? null;
      ensureMembershipActive(member);
      if (member.org_id !== token.org_id) {
        throw validationError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
    }
    ensureVehicleAllowed(contract, token, input.vehicle_tier);
    ensureQuotaAvailable(contract, token, input.requested_units);

    const redemption: OrganizationTokenRedemption = {
      redemption_id: randomUUID(),
      token_id: token.token_id,
      contract_id: contract.contract_id,
      order_id: input.order_id,
      idempotency_key: input.idempotency_key,
      vehicle_tier: input.vehicle_tier,
      reserved_units: input.requested_units,
      settled_units: null,
      status: 'reserved',
      created_at: new Date(now),
      updated_at: new Date(now),
    };
    contract.reserved_quota += input.requested_units;
    contract.updated_at = new Date(now);
    token.reserved_quota += input.requested_units;
    token.updated_at = new Date(now);
    this.contracts.set(contract.contract_id, contract);
    this.tokens.set(token.token_id, token);
    this.redemptions.set(redemption.redemption_id, redemption);
    this.redemptionKeys.set(redemption.idempotency_key, redemption.redemption_id);
    return cloneRedemption(redemption);
  }

  async settleContractAllowance(
    input: SettleContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    const redemption = this.getRedemption(input.idempotency_key);
    if (redemption.status === 'settled') {
      if (redemption.settled_units !== input.settled_units) {
        throw validationError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already settled with different units.');
      }
      return cloneRedemption(redemption);
    }
    if (redemption.status !== 'reserved') {
      throw validationError(409, 'REDEMPTION_ALREADY_RELEASED', 'Released allowance cannot be settled.');
    }
    if (input.settled_units > redemption.reserved_units) {
      throw validationError(409, 'SETTLEMENT_EXCEEDS_RESERVATION', 'Settled units exceed the reserved allowance.');
    }

    const contract = this.contracts.get(redemption.contract_id);
    const token = this.tokens.get(redemption.token_id);
    if (!contract || !token) {
      throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
    }
    contract.reserved_quota -= redemption.reserved_units;
    contract.consumed_quota += input.settled_units;
    if (contract.consumed_quota >= contract.total_quota) contract.status = 'exhausted';
    contract.updated_at = new Date(now);
    token.reserved_quota -= redemption.reserved_units;
    token.consumed_quota += input.settled_units;
    token.updated_at = new Date(now);
    redemption.settled_units = input.settled_units;
    redemption.status = 'settled';
    redemption.updated_at = new Date(now);
    return cloneRedemption(redemption);
  }

  async releaseContractAllowance(
    input: ReleaseContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    const redemption = this.getRedemption(input.idempotency_key);
    if (redemption.status === 'released') return cloneRedemption(redemption);
    if (redemption.status !== 'reserved') {
      throw validationError(409, 'REDEMPTION_ALREADY_SETTLED', 'Settled allowance cannot be released.');
    }
    const contract = this.contracts.get(redemption.contract_id);
    const token = this.tokens.get(redemption.token_id);
    if (!contract || !token) {
      throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
    }
    contract.reserved_quota -= redemption.reserved_units;
    contract.updated_at = new Date(now);
    token.reserved_quota -= redemption.reserved_units;
    token.updated_at = new Date(now);
    redemption.status = 'released';
    redemption.updated_at = new Date(now);
    return cloneRedemption(redemption);
  }

  private getRedemption(idempotencyKey: string): OrganizationTokenRedemption {
    const redemptionId = this.redemptionKeys.get(idempotencyKey);
    const redemption = redemptionId ? this.redemptions.get(redemptionId) : undefined;
    if (!redemption) {
      throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
    }
    return redemption;
  }
}

class KnexEnterpriseContractStore implements EnterpriseContractStore {
  constructor(private readonly db: Knex) {}

  async createOrganization(organization: Organization): Promise<Organization> {
    const [row] = await this.db('organizations')
      .insert(organization)
      .returning('*') as Organization[];
    return row;
  }

  async addOrganizationMember(member: OrganizationMember): Promise<OrganizationMember> {
    return this.db.transaction(async (trx) => {
      const org = await trx('organizations').where({ org_id: member.org_id }).first('org_id');
      if (!org) {
        throw validationError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
      }
      const [row] = await trx('organization_members')
        .insert(member)
        .onConflict(['org_id', 'subject_id', 'subject_role'])
        .ignore()
        .returning('*') as OrganizationMember[];
      if (!row) {
        throw validationError(409, 'MEMBERSHIP_EXISTS', 'Organization membership already exists.');
      }
      return row;
    });
  }

  async createOrganizationContract(
    contract: OrganizationContract,
  ): Promise<OrganizationContract> {
    return this.db.transaction(async (trx) => {
      const org = await trx('organizations').where({ org_id: contract.org_id }).first('org_id');
      if (!org) {
        throw validationError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
      }
      const [row] = await trx('organization_contracts')
        .insert(contract)
        .onConflict('contract_code')
        .ignore()
        .returning('*') as OrganizationContract[];
      if (!row) {
        throw validationError(409, 'CONTRACT_CODE_EXISTS', 'Contract code already exists.');
      }
      return mapContract(row);
    });
  }

  async issueWorkerAccessToken(
    token: OrganizationAccessToken,
    now: Date,
  ): Promise<OrganizationAccessToken> {
    return this.db.transaction(async (trx) => {
      const contract = await trx('organization_contracts')
        .where({ contract_id: token.contract_id, org_id: token.org_id })
        .forUpdate()
        .first<OrganizationContract>();
      const org = await trx('organizations')
        .where({ org_id: token.org_id })
        .forUpdate()
        .first<Organization>();
      ensureOrgActive(org ?? null);
      ensureContractBookable(contract ? mapContract(contract) : null, now);
      if (token.assigned_membership_id) {
        const member = await trx('organization_members')
          .where({ membership_id: token.assigned_membership_id, org_id: token.org_id })
          .forUpdate()
          .first<OrganizationMember>();
        ensureMembershipActive(member ?? null);
      }
      if (token.expires_at.getTime() > new Date(contract!.expires_at).getTime()) {
        throw validationError(400, 'VALIDATION_ERROR', 'Token expiry cannot exceed contract expiry.');
      }
      if (token.allocated_quota !== null && token.allocated_quota > Number(contract!.total_quota)) {
        throw validationError(400, 'VALIDATION_ERROR', 'Allocated token quota cannot exceed contract quota.');
      }
      const [row] = await trx('organization_access_tokens')
        .insert(token)
        .returning('*') as OrganizationAccessToken[];
      return mapAccessToken(row);
    });
  }

  async reserveContractAllowance(
    input: StoredReserveContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    return this.db.transaction(async (trx) => {
      const existing = await trx('organization_token_redemptions')
        .where({ idempotency_key: input.idempotency_key })
        .forUpdate()
        .first<OrganizationTokenRedemption>();
      if (existing) {
        const linkedToken = await trx('organization_access_tokens')
          .where({ token_id: existing.token_id })
          .first<{ token_hash: string }>('token_hash');
        assertSameReservation(
          mapRedemption(existing),
          linkedToken?.token_hash === input.token_hash ? existing.token_id : '',
          input,
        );
        return mapRedemption(existing);
      }

      const tokenLookup = await trx('organization_access_tokens')
        .where({ token_hash: input.token_hash })
        .first<OrganizationAccessToken>();
      if (!tokenLookup) ensureTokenUsable(null, now);
      const contractRow = await trx('organization_contracts')
        .where({
          contract_id: tokenLookup!.contract_id,
          org_id: tokenLookup!.org_id,
        })
        .forUpdate()
        .first<OrganizationContract>();
      const contract = contractRow ? mapContract(contractRow) : null;
      ensureContractBookable(contract, now);
      const tokenRow = await trx('organization_access_tokens')
        .where({ token_id: tokenLookup!.token_id, token_hash: input.token_hash })
        .forUpdate()
        .first<OrganizationAccessToken>();
      const token = tokenRow ? mapAccessToken(tokenRow) : null;
      ensureTokenUsable(token, now);
      const org = await trx('organizations')
        .where({ org_id: token.org_id })
        .forUpdate()
        .first<Organization>();
      ensureOrgActive(org ?? null);
      if (token.assigned_membership_id) {
        const member = await trx('organization_members')
          .where({ membership_id: token.assigned_membership_id, org_id: token.org_id })
          .forUpdate()
          .first<OrganizationMember>();
        ensureMembershipActive(member ?? null);
      }
      ensureVehicleAllowed(contract, token, input.vehicle_tier);
      ensureQuotaAvailable(contract, token, input.requested_units);

      const redemption: OrganizationTokenRedemption = {
        redemption_id: randomUUID(),
        token_id: token.token_id,
        contract_id: contract.contract_id,
        order_id: input.order_id,
        idempotency_key: input.idempotency_key,
        vehicle_tier: input.vehicle_tier,
        reserved_units: input.requested_units,
        settled_units: null,
        status: 'reserved',
        created_at: new Date(now),
        updated_at: new Date(now),
      };
      const [insertedRow] = await trx('organization_token_redemptions')
        .insert(redemption)
        .onConflict('idempotency_key')
        .ignore()
        .returning('*') as OrganizationTokenRedemption[];
      if (!insertedRow) {
        const raced = await trx('organization_token_redemptions')
          .where({ idempotency_key: input.idempotency_key })
          .first<OrganizationTokenRedemption>();
        if (!raced) {
          throw new Error('Idempotency conflict did not return the existing redemption.');
        }
        const linkedToken = await trx('organization_access_tokens')
          .where({ token_id: raced.token_id })
          .first<{ token_hash: string }>('token_hash');
        assertSameReservation(
          mapRedemption(raced),
          linkedToken?.token_hash === input.token_hash ? raced.token_id : '',
          input,
        );
        return mapRedemption(raced);
      }

      await trx('organization_contracts')
        .where({ contract_id: contract.contract_id })
        .update({
          reserved_quota: contract.reserved_quota + input.requested_units,
          updated_at: now,
        });
      await trx('organization_access_tokens')
        .where({ token_id: token.token_id })
        .update({
          reserved_quota: token.reserved_quota + input.requested_units,
          updated_at: now,
        });
      return mapRedemption(insertedRow);
    });
  }

  async settleContractAllowance(
    input: SettleContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    return this.db.transaction(async (trx) => {
      const redemptionRow = await trx('organization_token_redemptions')
        .where({ idempotency_key: input.idempotency_key })
        .forUpdate()
        .first<OrganizationTokenRedemption>();
      if (!redemptionRow) {
        throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
      }
      const redemption = mapRedemption(redemptionRow);
      if (redemption.status === 'settled') {
        if (redemption.settled_units !== input.settled_units) {
          throw validationError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency key was already settled with different units.');
        }
        return redemption;
      }
      if (redemption.status !== 'reserved') {
        throw validationError(409, 'REDEMPTION_ALREADY_RELEASED', 'Released allowance cannot be settled.');
      }
      if (input.settled_units > redemption.reserved_units) {
        throw validationError(409, 'SETTLEMENT_EXCEEDS_RESERVATION', 'Settled units exceed the reserved allowance.');
      }
      const contractRow = await trx('organization_contracts')
        .where({ contract_id: redemption.contract_id })
        .forUpdate()
        .first<OrganizationContract>();
      const tokenRow = await trx('organization_access_tokens')
        .where({ token_id: redemption.token_id })
        .forUpdate()
        .first<OrganizationAccessToken>();
      if (!contractRow || !tokenRow) {
        throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
      }
      const contract = mapContract(contractRow);
      const token = mapAccessToken(tokenRow);
      if (contract.reserved_quota < redemption.reserved_units || token.reserved_quota < redemption.reserved_units) {
        throw new Error('Allowance reservation counters are inconsistent.');
      }
      const nextConsumed = contract.consumed_quota + input.settled_units;
      await trx('organization_contracts')
        .where({ contract_id: contract.contract_id })
        .update({
          reserved_quota: contract.reserved_quota - redemption.reserved_units,
          consumed_quota: nextConsumed,
          ...(nextConsumed >= contract.total_quota ? { status: 'exhausted' } : {}),
          updated_at: now,
        });
      await trx('organization_access_tokens')
        .where({ token_id: token.token_id })
        .update({
          reserved_quota: token.reserved_quota - redemption.reserved_units,
          consumed_quota: token.consumed_quota + input.settled_units,
          updated_at: now,
        });
      const [updated] = await trx('organization_token_redemptions')
        .where({ redemption_id: redemption.redemption_id })
        .update({
          settled_units: input.settled_units,
          status: 'settled',
          updated_at: now,
        })
        .returning('*') as OrganizationTokenRedemption[];
      return mapRedemption(updated);
    });
  }

  async releaseContractAllowance(
    input: ReleaseContractAllowanceInput,
    now: Date,
  ): Promise<OrganizationTokenRedemption> {
    return this.db.transaction(async (trx) => {
      const redemptionRow = await trx('organization_token_redemptions')
        .where({ idempotency_key: input.idempotency_key })
        .forUpdate()
        .first<OrganizationTokenRedemption>();
      if (!redemptionRow) {
        throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
      }
      const redemption = mapRedemption(redemptionRow);
      if (redemption.status === 'released') return redemption;
      if (redemption.status !== 'reserved') {
        throw validationError(409, 'REDEMPTION_ALREADY_SETTLED', 'Settled allowance cannot be released.');
      }
      const contractRow = await trx('organization_contracts')
        .where({ contract_id: redemption.contract_id })
        .forUpdate()
        .first<OrganizationContract>();
      const tokenRow = await trx('organization_access_tokens')
        .where({ token_id: redemption.token_id })
        .forUpdate()
        .first<OrganizationAccessToken>();
      if (!contractRow || !tokenRow) {
        throw validationError(404, 'REDEMPTION_NOT_FOUND', 'Allowance redemption not found.');
      }
      const contract = mapContract(contractRow);
      const token = mapAccessToken(tokenRow);
      if (contract.reserved_quota < redemption.reserved_units || token.reserved_quota < redemption.reserved_units) {
        throw new Error('Allowance reservation counters are inconsistent.');
      }
      await trx('organization_contracts')
        .where({ contract_id: contract.contract_id })
        .update({
          reserved_quota: contract.reserved_quota - redemption.reserved_units,
          updated_at: now,
        });
      await trx('organization_access_tokens')
        .where({ token_id: token.token_id })
        .update({
          reserved_quota: token.reserved_quota - redemption.reserved_units,
          updated_at: now,
        });
      const [updated] = await trx('organization_token_redemptions')
        .where({ redemption_id: redemption.redemption_id })
        .update({ status: 'released', updated_at: now })
        .returning('*') as OrganizationTokenRedemption[];
      return mapRedemption(updated);
    });
  }
}

function mapContract(row: OrganizationContract): OrganizationContract {
  return {
    ...row,
    total_quota: normalizeQuota(row.total_quota)!,
    reserved_quota: normalizeQuota(row.reserved_quota)!,
    consumed_quota: normalizeQuota(row.consumed_quota)!,
    max_per_trip_quota: normalizeQuota(row.max_per_trip_quota),
    allowed_vehicle_tiers: Array.isArray(row.allowed_vehicle_tiers)
      ? row.allowed_vehicle_tiers
      : [],
    starts_at: new Date(row.starts_at),
    expires_at: new Date(row.expires_at),
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function mapAccessToken(row: OrganizationAccessToken): OrganizationAccessToken {
  return {
    ...row,
    allocated_quota: normalizeQuota(row.allocated_quota),
    reserved_quota: normalizeQuota(row.reserved_quota)!,
    consumed_quota: normalizeQuota(row.consumed_quota)!,
    allowed_vehicle_tiers: Array.isArray(row.allowed_vehicle_tiers)
      ? row.allowed_vehicle_tiers
      : null,
    expires_at: new Date(row.expires_at),
    revoked_at: cloneDate(row.revoked_at),
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function mapRedemption(row: OrganizationTokenRedemption): OrganizationTokenRedemption {
  return {
    ...row,
    reserved_units: normalizeQuota(row.reserved_units)!,
    settled_units: normalizeQuota(row.settled_units),
    status: requireEnum(row.status, 'status', REDEMPTION_STATUSES),
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

export class EnterpriseContractService {
  private readonly store: EnterpriseContractStore;
  private readonly clock: () => Date;

  constructor(options: EnterpriseContractServiceOptions = {}) {
    this.store = options.store ?? new KnexEnterpriseContractStore(knex);
    this.clock = options.clock ?? (() => new Date());
  }

  async createOrganization(input: CreateOrganizationInput): Promise<Organization> {
    const name = requireNonEmptyString(input?.name, 'name');
    const orgType = requireEnum(input.org_type, 'org_type', ORGANIZATION_TYPES);
    const phone = requireE164Phone(input.contact_phone_e164, 'contact_phone_e164');
    const email = input.contact_email == null
      ? null
      : requireNonEmptyString(input.contact_email, 'contact_email');
    const currency = input.default_currency_code === undefined
      ? 'KES'
      : requireNonEmptyString(input.default_currency_code, 'default_currency_code');
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'default_currency_code must be a three-letter uppercase currency code.',
        { field: 'default_currency_code' },
      );
    }
    const now = this.clock();
    return this.store.createOrganization({
      org_id: randomUUID(),
      name,
      org_type: orgType,
      contact_phone_e164: phone,
      contact_email: email,
      default_currency_code: currency,
      is_active: true,
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async addOrganizationMember(
    input: AddOrganizationMemberInput,
  ): Promise<OrganizationMember> {
    const now = this.clock();
    return this.store.addOrganizationMember({
      membership_id: randomUUID(),
      org_id: requireUuid(input?.org_id, 'org_id'),
      subject_id: requireUuid(input.subject_id, 'subject_id'),
      subject_role: requireEnum(input.subject_role, 'subject_role', SUBJECT_ROLES),
      org_role: requireEnum(input.org_role, 'org_role', ORGANIZATION_ROLES),
      worker_badge_code: input.worker_badge_code == null
        ? null
        : requireNonEmptyString(input.worker_badge_code, 'worker_badge_code'),
      status: input.status === undefined
        ? 'active'
        : requireEnum(input.status, 'status', MEMBER_STATUSES),
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async createOrganizationContract(
    input: CreateOrganizationContractInput,
  ): Promise<OrganizationContract> {
    const totalQuota = requireQuota(input?.total_quota, 'total_quota');
    const allowedVehicleTiers = this.requireVehicleTiers(
      input.allowed_vehicle_tiers,
      'allowed_vehicle_tiers',
    );
    const maxPerTripQuota = input.max_per_trip_quota == null
      ? null
      : requireQuota(input.max_per_trip_quota, 'max_per_trip_quota');
    if (maxPerTripQuota !== null && maxPerTripQuota > totalQuota) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'max_per_trip_quota cannot exceed total_quota.',
        { field: 'max_per_trip_quota' },
      );
    }
    const startsAt = parseDate(input.starts_at, 'starts_at');
    const expiresAt = parseDate(input.expires_at, 'expires_at');
    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'expires_at must be later than starts_at.',
        { field: 'expires_at' },
      );
    }
    const now = this.clock();
    return this.store.createOrganizationContract({
      contract_id: randomUUID(),
      org_id: requireUuid(input.org_id, 'org_id'),
      contract_code: requireNonEmptyString(input.contract_code, 'contract_code'),
      allowance_unit: requireEnum(input.allowance_unit, 'allowance_unit', ALLOWANCE_UNITS),
      total_quota: totalQuota,
      reserved_quota: 0,
      consumed_quota: 0,
      allowed_vehicle_tiers: allowedVehicleTiers,
      max_per_trip_quota: maxPerTripQuota,
      status: input.status === undefined
        ? 'active'
        : requireEnum(input.status, 'status', CONTRACT_STATUSES),
      starts_at: startsAt,
      expires_at: expiresAt,
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async issueWorkerAccessToken(
    input: IssueWorkerAccessTokenInput,
  ): Promise<{
    access_token: string;
    token_record: PublicOrganizationAccessToken;
  }> {
    const expiresAt = parseDate(input?.expires_at, 'expires_at');
    if (expiresAt.getTime() <= this.clock().getTime()) {
      throw new HttpValidationError(400, 'VALIDATION_ERROR', 'expires_at must be in the future.', {
        field: 'expires_at',
      });
    }
    const allowedVehicleTiers = input.allowed_vehicle_tiers == null
      ? null
      : this.requireVehicleTiers(input.allowed_vehicle_tiers, 'allowed_vehicle_tiers');
    const rawToken = `kona_${randomBytes(32).toString('base64url')}`;
    const now = this.clock();
    const token = await this.store.issueWorkerAccessToken(
      {
        token_id: randomUUID(),
        contract_id: requireUuid(input.contract_id, 'contract_id'),
        org_id: requireUuid(input.org_id, 'org_id'),
        assigned_membership_id: input.assigned_membership_id == null
          ? null
          : requireUuid(input.assigned_membership_id, 'assigned_membership_id'),
        token_hash: createHash('sha256').update(rawToken, 'utf8').digest('hex'),
        token_prefix: rawToken.slice(0, 12),
        allocated_quota: input.allocated_quota == null
          ? null
          : requireQuota(input.allocated_quota, 'allocated_quota'),
        reserved_quota: 0,
        consumed_quota: 0,
        allowed_vehicle_tiers: allowedVehicleTiers,
        expires_at: expiresAt,
        revoked_at: null,
        created_at: new Date(now),
        updated_at: new Date(now),
      },
      now,
    );
    return {
      access_token: rawToken,
      token_record: getPublicTokenRecord(token),
    };
  }

  async reserveContractAllowance(
    input: ReserveContractAllowanceInput,
  ): Promise<OrganizationTokenRedemption> {
    const accessToken = requireNonEmptyString(input?.access_token, 'access_token');
    const storedInput: StoredReserveContractAllowanceInput = {
      token_hash: createHash('sha256').update(accessToken, 'utf8').digest('hex'),
      order_id: requireUuid(input.order_id, 'order_id'),
      idempotency_key: requireNonEmptyString(input.idempotency_key, 'idempotency_key'),
      requested_units: requireQuota(input.requested_units, 'requested_units'),
      vehicle_tier: requireEnum(input.vehicle_tier, 'vehicle_tier', VEHICLE_TIERS),
    };
    return this.store.reserveContractAllowance(storedInput, this.clock());
  }

  async settleContractAllowance(
    input: SettleContractAllowanceInput,
  ): Promise<OrganizationTokenRedemption> {
    const settlement: SettleContractAllowanceInput = {
      idempotency_key: requireNonEmptyString(input?.idempotency_key, 'idempotency_key'),
      settled_units: requireQuota(input.settled_units, 'settled_units', true),
    };
    return this.store.settleContractAllowance(settlement, this.clock());
  }

  async releaseContractAllowance(
    input: ReleaseContractAllowanceInput,
  ): Promise<OrganizationTokenRedemption> {
    const release: ReleaseContractAllowanceInput = {
      idempotency_key: requireNonEmptyString(input?.idempotency_key, 'idempotency_key'),
    };
    return this.store.releaseContractAllowance(release, this.clock());
  }

  private requireVehicleTiers(
    value: unknown,
    field: string,
  ): EnterpriseVehicleTier[] {
    if (!Array.isArray(value) || value.length === 0) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        `${field} must be a non-empty array of vehicle tiers.`,
        { field },
      );
    }
    const tiers = value.map((tier) => requireEnum(tier, field, VEHICLE_TIERS));
    return [...new Set(tiers)];
  }
}

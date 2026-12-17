import { Router, type Request, type Response } from 'express';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireE164Phone,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  GuestProfileService,
  type AccountProfileRole,
} from '../services/GuestProfileService';
import {
  AuthSessionError,
  AuthSessionService,
} from '../services/AuthSessionService';
import {
  EnterpriseContractService,
  type EnterpriseVehicleTier,
} from '../services/EnterpriseContractService';

type AccountsService = Pick<
  GuestProfileService,
  | 'createGuestSession'
  | 'getGuestSession'
  | 'convertGuestToClient'
  | 'getAccountProfile'
  | 'upsertAccountProfile'
>;

export interface AccountsRouterOptions {
  service?: AccountsService;
  authSessionService?: Pick<
    AuthSessionService,
    'rotateRefreshToken' | 'revokeFamily'
  >;
  enterpriseService?: Pick<
    EnterpriseContractService,
    | 'createOrganization'
    | 'addOrganizationMember'
    | 'createOrganizationContract'
    | 'issueWorkerAccessToken'
    | 'reserveContractAllowance'
    | 'settleContractAllowance'
  >;
}

const PROFILE_ROLES = ['client', 'driver', 'admin', 'operator'] as const;
const PROFILE_VERIFICATION_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'suspended',
] as const;
const ORGANIZATION_TYPES = [
  'enterprise',
  'ngo_cbo',
  'fleet_partner',
  'government',
] as const;
const ORGANIZATION_SUBJECT_ROLES = ['client', 'driver', 'admin', 'operator'] as const;
const ORGANIZATION_ROLES = ['org_admin', 'org_dispatcher', 'org_worker'] as const;
const ORGANIZATION_MEMBER_STATUSES = ['active', 'suspended'] as const;
const CONTRACT_ALLOWANCE_UNITS = ['mileage_meters', 'trip_count'] as const;
const ORGANIZATION_CONTRACT_STATUSES = [
  'draft',
  'active',
  'exhausted',
  'expired',
  'suspended',
] as const;
const ENTERPRISE_VEHICLE_TIERS = ['boda', 'tuk_tuk', 'car'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requestBody(request: Request): Record<string, unknown> {
  if (!isRecord(request.body)) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      'A JSON request body is required.',
      { field: 'body' },
    );
  }
  return request.body;
}

function authenticatedIdentity(request: Request) {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return request.authIdentity;
}

function forbidden(response: Response): void {
  response.status(403).json({ status: 'error', message: 'Insufficient role.' });
}

function positiveInteger(value: unknown, field: string, allowZero = false): number {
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

function parseVehicleTiers(value: unknown, field: string): EnterpriseVehicleTier[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new HttpValidationError(
      400,
      'VALIDATION_ERROR',
      `${field} must be a non-empty array of vehicle tiers.`,
      { field },
    );
  }
  return [...new Set(
    value.map((tier) => requireEnum(tier, field, ENTERPRISE_VEHICLE_TIERS)),
  )];
}

function optionalDate(value: unknown, field: string): string {
  return requireNonEmptyString(value, field);
}

export function createAccountsRouter(
  options: AccountsRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new GuestProfileService();
  let authSessionService = options.authSessionService;
  const getAuthSessionService = () => {
    authSessionService ??= new AuthSessionService();
    return authSessionService;
  };
  const enterpriseService =
    options.enterpriseService ?? new EnterpriseContractService();

  router.post('/guest-sessions', async (request, response) => {
    const body = requestBody(request);
    const deviceId = requireNonEmptyString(body.device_id, 'device_id');
    const phone =
      body.phone_e164 === undefined || body.phone_e164 === null
        ? body.phone_e164
        : requireE164Phone(body.phone_e164, 'phone_e164');
    const preferredLocale =
      body.preferred_locale === undefined
        ? undefined
        : requireNonEmptyString(body.preferred_locale, 'preferred_locale');
    const result = await service.createGuestSession({
      device_id: deviceId,
      ...(phone !== undefined ? { phone_e164: phone } : {}),
      ...(preferredLocale !== undefined
        ? { preferred_locale: preferredLocale }
        : {}),
    });
    response.status(201).json({ status: 'ok', ...result });
  });

  router.post('/sessions/refresh', async (request, response) => {
    const body = request.body;
    if (
      !isRecord(body) ||
      typeof body.refresh_token !== 'string' ||
      body.refresh_token.trim().length === 0
    ) {
      response.status(422).json({
        error: 'validation_error',
        code: 'VALIDATION_ERROR',
        message: 'refresh_token must be a non-empty string.',
      });
      return;
    }

    try {
      const { session } = await getAuthSessionService().rotateRefreshToken(
        body.refresh_token.trim(),
      );
      response.status(200).json({
        access_token: session.accessToken,
        access_expires_at: new Date(session.accessExpiresAt).toISOString(),
        refresh_token: session.refreshToken,
        refresh_expires_at: new Date(session.refreshExpiresAt).toISOString(),
        session: session.identity,
      });
    } catch (error) {
      if (!(error instanceof AuthSessionError)) {
        throw error;
      }
      response.status(401).json({
        error: 'unauthorized',
        code: error.code,
        message: error.message,
      });
    }
  });

  router.post(
    '/sessions/logout',
    authorizeRole({
      allowedRoles: ['guest', 'client', 'driver', 'admin', 'operator'],
    }),
    async (request, response) => {
      const identity = authenticatedIdentity(request);
      await getAuthSessionService().revokeFamily(identity.familyId);
      response.status(200).json({ status: 'revoked' });
    },
  );

  router.get(
    '/guest-sessions/:guestSessionId',
    authorizeRole({ allowedRoles: ['guest', 'admin', 'operator'] }),
    async (request, response) => {
      const identity = authenticatedIdentity(request);
      const guestSessionId = requireUuid(request.params.guestSessionId, 'guestSessionId');
      if (identity.role === 'guest' && identity.userId !== guestSessionId) {
        forbidden(response);
        return;
      }
      const guestSession = await service.getGuestSession(guestSessionId);
      response.status(200).json({ status: 'ok', guest_session: guestSession });
    },
  );

  router.post(
    '/guest-sessions/:guestSessionId/convert',
    authorizeRole({ allowedRoles: ['client'] }),
    async (request, response) => {
      const identity = authenticatedIdentity(request);
      const guestSessionId = requireUuid(request.params.guestSessionId, 'guestSessionId');
      const body = requestBody(request);
      const clientId = requireUuid(body.client_id, 'client_id');
      if (clientId !== identity.userId) {
        forbidden(response);
        return;
      }
      const guestSession = await service.convertGuestToClient({
        guest_session_id: guestSessionId,
        client_id: clientId,
      });
      response.status(200).json({ status: 'ok', guest_session: guestSession });
    },
  );

  router.get(
    '/profiles/me',
    authorizeRole({ allowedRoles: PROFILE_ROLES }),
    async (request, response) => {
      const identity = authenticatedIdentity(request);
      const subjectRole = requireEnum(identity.role, 'subject_role', PROFILE_ROLES);
      const profile =
        (await service.getAccountProfile(identity.userId, subjectRole)) ??
        (await service.upsertAccountProfile({
          subject_id: identity.userId,
          subject_role: subjectRole,
        }));
      response.status(200).json({ status: 'ok', profile });
    },
  );

  router.put(
    '/profiles/me',
    authorizeRole({ allowedRoles: PROFILE_ROLES }),
    async (request, response) => {
      const identity = authenticatedIdentity(request);
      const subjectRole = requireEnum(identity.role, 'subject_role', PROFILE_ROLES);
      const body = requestBody(request);
      const preferredLocale =
        body.preferred_locale === undefined
          ? undefined
          : requireNonEmptyString(body.preferred_locale, 'preferred_locale');
      let dialectTag: string | null | undefined;
      if (body.dialect_tag === null) {
        dialectTag = null;
      } else if (body.dialect_tag !== undefined) {
        dialectTag = requireNonEmptyString(body.dialect_tag, 'dialect_tag');
      }
      const verificationStatus =
        body.verification_status === undefined
          ? undefined
          : requireEnum(
              body.verification_status,
              'verification_status',
              PROFILE_VERIFICATION_STATUSES,
            );
      let metadataJson: Record<string, unknown> | undefined;
      if (body.metadata_json !== undefined) {
        if (!isRecord(body.metadata_json)) {
          throw new HttpValidationError(
            400,
            'VALIDATION_ERROR',
            'metadata_json must be an object.',
            { field: 'metadata_json' },
          );
        }
        metadataJson = body.metadata_json;
      }
      const profile = await service.upsertAccountProfile({
        subject_id: identity.userId,
        subject_role: subjectRole,
        ...(preferredLocale !== undefined
          ? { preferred_locale: preferredLocale }
          : {}),
        ...(dialectTag !== undefined ? { dialect_tag: dialectTag } : {}),
        ...(verificationStatus !== undefined
          ? { verification_status: verificationStatus }
          : {}),
        ...(metadataJson !== undefined ? { metadata_json: metadataJson } : {}),
      });
      response.status(200).json({ status: 'ok', profile });
    },
  );

  router.post(
    '/organizations',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const organization = await enterpriseService.createOrganization({
        name: requireNonEmptyString(body.name, 'name'),
        org_type: requireEnum(body.org_type, 'org_type', ORGANIZATION_TYPES),
        contact_phone_e164: requireE164Phone(
          body.contact_phone_e164,
          'contact_phone_e164',
        ),
        ...(body.contact_email === undefined || body.contact_email === null
          ? { contact_email: body.contact_email }
          : { contact_email: requireNonEmptyString(body.contact_email, 'contact_email') }),
        ...(body.default_currency_code === undefined
          ? {}
          : {
              default_currency_code: requireNonEmptyString(
                body.default_currency_code,
                'default_currency_code',
              ),
            }),
      });
      response.status(201).json({ status: 'ok', organization });
    },
  );

  router.post(
    '/organizations/:orgId/contracts',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const contract = await enterpriseService.createOrganizationContract({
        org_id: requireUuid(request.params.orgId, 'orgId'),
        contract_code: requireNonEmptyString(body.contract_code, 'contract_code'),
        allowance_unit: requireEnum(
          body.allowance_unit,
          'allowance_unit',
          CONTRACT_ALLOWANCE_UNITS,
        ),
        total_quota: positiveInteger(body.total_quota, 'total_quota'),
        allowed_vehicle_tiers: parseVehicleTiers(
          body.allowed_vehicle_tiers,
          'allowed_vehicle_tiers',
        ),
        ...(body.max_per_trip_quota === undefined || body.max_per_trip_quota === null
          ? { max_per_trip_quota: body.max_per_trip_quota }
          : {
              max_per_trip_quota: positiveInteger(
                body.max_per_trip_quota,
                'max_per_trip_quota',
              ),
            }),
        ...(body.status === undefined
          ? {}
          : { status: requireEnum(body.status, 'status', ORGANIZATION_CONTRACT_STATUSES) }),
        starts_at: optionalDate(body.starts_at, 'starts_at'),
        expires_at: optionalDate(body.expires_at, 'expires_at'),
      });
      response.status(201).json({ status: 'ok', contract });
    },
  );

  router.post(
    '/organizations/:orgId/members',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const member = await enterpriseService.addOrganizationMember({
        org_id: requireUuid(request.params.orgId, 'orgId'),
        subject_id: requireUuid(body.subject_id, 'subject_id'),
        subject_role: requireEnum(
          body.subject_role,
          'subject_role',
          ORGANIZATION_SUBJECT_ROLES,
        ),
        org_role: requireEnum(body.org_role, 'org_role', ORGANIZATION_ROLES),
        ...(body.worker_badge_code === undefined || body.worker_badge_code === null
          ? { worker_badge_code: body.worker_badge_code }
          : {
              worker_badge_code: requireNonEmptyString(
                body.worker_badge_code,
                'worker_badge_code',
              ),
            }),
        ...(body.status === undefined
          ? {}
          : { status: requireEnum(body.status, 'status', ORGANIZATION_MEMBER_STATUSES) }),
      });
      response.status(201).json({ status: 'ok', member });
    },
  );

  router.post(
    '/organizations/:orgId/tokens',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const result = await enterpriseService.issueWorkerAccessToken({
        org_id: requireUuid(request.params.orgId, 'orgId'),
        contract_id: requireUuid(body.contract_id, 'contract_id'),
        ...(body.assigned_membership_id === undefined ||
        body.assigned_membership_id === null
          ? { assigned_membership_id: body.assigned_membership_id }
          : {
              assigned_membership_id: requireUuid(
                body.assigned_membership_id,
                'assigned_membership_id',
              ),
            }),
        ...(body.allocated_quota === undefined || body.allocated_quota === null
          ? { allocated_quota: body.allocated_quota }
          : {
              allocated_quota: positiveInteger(body.allocated_quota, 'allocated_quota'),
            }),
        ...(body.allowed_vehicle_tiers === undefined ||
        body.allowed_vehicle_tiers === null
          ? { allowed_vehicle_tiers: body.allowed_vehicle_tiers }
          : {
              allowed_vehicle_tiers: parseVehicleTiers(
                body.allowed_vehicle_tiers,
                'allowed_vehicle_tiers',
              ),
            }),
        expires_at: optionalDate(body.expires_at, 'expires_at'),
      });
      response.status(201).json({ status: 'ok', ...result });
    },
  );

  router.post(
    '/organizations/tokens/reserve',
    authorizeRole({ allowedRoles: ['client', 'guest'] }),
    async (request, response) => {
      const body = requestBody(request);
      const idempotencyKey = requireNonEmptyString(
        request.header('Idempotency-Key'),
        'Idempotency-Key',
      );
      const redemption = await enterpriseService.reserveContractAllowance({
        access_token: requireNonEmptyString(body.access_token, 'access_token'),
        order_id: requireUuid(body.order_id, 'order_id'),
        idempotency_key: idempotencyKey,
        requested_units: positiveInteger(body.requested_units, 'requested_units'),
        vehicle_tier: requireEnum(
          body.vehicle_tier,
          'vehicle_tier',
          ENTERPRISE_VEHICLE_TIERS,
        ),
      });
      response.status(200).json({ status: 'ok', redemption });
    },
  );

  router.post(
    '/organizations/tokens/settle',
    authorizeRole({ allowedRoles: ['driver', 'admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const idempotencyKey = requireNonEmptyString(
        request.header('Idempotency-Key'),
        'Idempotency-Key',
      );
      const redemption = await enterpriseService.settleContractAllowance({
        idempotency_key: idempotencyKey,
        settled_units: positiveInteger(body.settled_units, 'settled_units', true),
      });
      response.status(200).json({ status: 'ok', redemption });
    },
  );

  return router;
}

const accountsRouter = createAccountsRouter();

export default accountsRouter;

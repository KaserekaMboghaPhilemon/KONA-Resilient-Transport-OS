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
}

const PROFILE_ROLES = ['client', 'driver', 'admin', 'operator'] as const;
const PROFILE_VERIFICATION_STATUSES = [
  'unverified',
  'pending',
  'verified',
  'suspended',
] as const;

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

export function createAccountsRouter(
  options: AccountsRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new GuestProfileService();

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

  return router;
}

const accountsRouter = createAccountsRouter();

export default accountsRouter;

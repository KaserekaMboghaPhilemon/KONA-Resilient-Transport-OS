import { Router, type Request } from 'express';
import { authorizeRole, type KonaRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  HelplineComplaintService,
  type ComplaintCategory,
  type ComplaintSeverity,
  type ComplaintStatus,
  type HelplineRole,
  type HelplineUrgency,
} from '../services/HelplineComplaintService';

const ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;
const AGAINST_ROLES = ['client', 'driver', 'organization', 'platform'] as const;
const CATEGORIES = [
  'safety',
  'fare_dispute',
  'misconduct',
  'vehicle_condition',
  'accessibility',
  'contract_dispute',
  'other',
] as const;
const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
const URGENCIES = ['standard', 'urgent', 'sos'] as const;
const COMPLAINT_STATUSES = [
  'submitted',
  'under_review',
  'escalated',
  'resolved',
  'dismissed',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requestBody(request: Request): Record<string, unknown> {
  if (!isRecord(request.body)) {
    throw new HttpValidationError(400, 'VALIDATION_ERROR', 'A JSON request body is required.', {
      field: 'body',
    });
  }
  return request.body;
}

function identity(request: Request): { id: string; role: KonaRole } {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return {
    id: requireUuid(request.authIdentity.userId, 'userId'),
    role: requireEnum(
      request.authIdentity.role,
      'role',
      ['client', 'driver', 'guest', 'admin', 'operator'] as const,
    ),
  };
}

export interface HelplineRouterOptions {
  service?: Pick<
    HelplineComplaintService,
    | 'listHelplineChannels'
    | 'initiateHelplineSession'
    | 'submitComplaint'
    | 'getComplaint'
    | 'updateComplaintStatus'
  >;
}

export function createHelplineRouter(
  options: HelplineRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new HelplineComplaintService();

  router.get(
    '/channels',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const regionCode =
        request.query.region_code === undefined
          ? undefined
          : requireNonEmptyString(request.query.region_code, 'region_code');
      const locale =
        request.query.locale === undefined
          ? undefined
          : requireNonEmptyString(request.query.locale, 'locale');
      const channels = await service.listHelplineChannels({
        ...(regionCode !== undefined ? { region_code: regionCode } : {}),
        ...(locale !== undefined ? { locale } : {}),
      });
      response.status(200).json({ status: 'ok', channels });
    },
  );

  router.post(
    '/sessions',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const actor = identity(request);
      const session = await service.initiateHelplineSession({
        caller_id: actor.id,
        caller_role: actor.role as HelplineRole,
        ...(body.helpline_id === undefined || body.helpline_id === null
          ? {}
          : { helpline_id: requireUuid(body.helpline_id, 'helpline_id') }),
        ...(body.order_id === undefined || body.order_id === null
          ? {}
          : { order_id: requireUuid(body.order_id, 'order_id') }),
        ...(body.locale === undefined
          ? {}
          : { locale: requireNonEmptyString(body.locale, 'locale') }),
        ...(body.urgency === undefined
          ? {}
          : { urgency: requireEnum(body.urgency, 'urgency', URGENCIES) as HelplineUrgency }),
      });
      response.status(201).json({ status: 'ok', session });
    },
  );

  router.post(
    '/complaints',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const actor = identity(request);
      let evidenceRefs: unknown[] | undefined;
      if (body.evidence_refs !== undefined) {
        if (!Array.isArray(body.evidence_refs)) {
          throw new HttpValidationError(
            400,
            'VALIDATION_ERROR',
            'evidence_refs must be an array.',
            { field: 'evidence_refs' },
          );
        }
        evidenceRefs = body.evidence_refs;
      }
      const complaint = await service.submitComplaint({
        complainant_id: actor.id,
        complainant_role: actor.role as HelplineRole,
        ...(body.against_id === undefined || body.against_id === null
          ? {}
          : { against_id: requireUuid(body.against_id, 'against_id') }),
        ...(body.against_role === undefined || body.against_role === null
          ? {}
          : { against_role: requireEnum(body.against_role, 'against_role', AGAINST_ROLES) }),
        ...(body.order_id === undefined || body.order_id === null
          ? {}
          : { order_id: requireUuid(body.order_id, 'order_id') }),
        category: requireEnum(body.category, 'category', CATEGORIES) as ComplaintCategory,
        ...(body.severity === undefined
          ? {}
          : { severity: requireEnum(body.severity, 'severity', SEVERITIES) as ComplaintSeverity }),
        description: requireNonEmptyString(body.description, 'description'),
        ...(body.source_locale === undefined
          ? {}
          : { source_locale: requireNonEmptyString(body.source_locale, 'source_locale') }),
        ...(evidenceRefs !== undefined ? { evidence_refs: evidenceRefs } : {}),
      });
      response.status(201).json({ status: 'ok', complaint });
    },
  );

  router.get(
    '/complaints/:complaintId',
    authorizeRole({ allowedRoles: ROLES }),
    async (request, response) => {
      const actor = identity(request);
      const complaint = await service.getComplaint(
        requireUuid(request.params.complaintId, 'complaintId'),
        actor.id,
        actor.role as HelplineRole,
      );
      response.status(200).json({ status: 'ok', complaint });
    },
  );

  router.patch(
    '/complaints/:complaintId/status',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const actor = identity(request);
      const body = requestBody(request);
      const complaint = await service.updateComplaintStatus({
        complaint_id: requireUuid(request.params.complaintId, 'complaintId'),
        to_status: requireEnum(body.to_status, 'to_status', COMPLAINT_STATUSES) as ComplaintStatus,
        ...(body.resolution_note === undefined || body.resolution_note === null
          ? {}
          : { resolution_note: requireNonEmptyString(body.resolution_note, 'resolution_note') }),
        actor_id: actor.id,
        actor_role: actor.role as HelplineRole,
      });
      response.status(200).json({ status: 'ok', complaint });
    },
  );

  return router;
}

const helplineRouter = createHelplineRouter();
export default helplineRouter;

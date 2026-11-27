import { Router, type Request, type RequestHandler, type Response } from 'express';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  GrowthSupportError,
  GrowthSupportService,
  type GrowthActor,
  type PublicTrustSummary,
  type ReferralAttribution,
  type ReferralCode,
  type ReferralCodePreview,
  type ReferralReward,
  type SupportActorRole,
  type SupportTicketView,
  type TripReview,
} from '../services/GrowthSupportService';

type JsonRecord = Record<string, unknown>;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isSupportRole(value: string): value is SupportActorRole {
  return value === 'client' || value === 'driver' || value === 'admin' || value === 'operator';
}

type RouteService = Pick<
  GrowthSupportService,
  | 'createReferralCode'
  | 'lookupReferralCode'
  | 'attributeReferral'
  | 'qualifyReferralReward'
  | 'createSupportTicket'
  | 'transitionSupportTicket'
  | 'getSupportTicket'
  | 'submitTripReview'
  | 'getTrustSummary'
>;

export interface GrowthSupportRouterOptions {
  service?: RouteService;
}

class GrowthRouteAuthError extends Error {}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidInput(message: string): never {
  throw new GrowthSupportError(message, 'INVALID_INPUT');
}

function actorFromRequest(request: Request): { id: string; role: SupportActorRole } {
  const identity = request.authIdentity;
  if (
    !identity ||
    !isSupportRole(identity.role) ||
    !UUID_PATTERN.test(identity.userId)
  ) {
    throw new GrowthRouteAuthError('Authentication required.');
  }
  return { id: identity.userId, role: identity.role };
}

function participantActorFromRequest(request: Request): GrowthActor {
  const actor = actorFromRequest(request);
  if (actor.role !== 'client' && actor.role !== 'driver') {
    throw new GrowthSupportError('A client or driver account is required.', 'NOT_AUTHORIZED');
  }
  return { id: actor.id, role: actor.role };
}

function requireRecordBody(request: Request): JsonRecord {
  if (!isRecord(request.body)) return invalidInput('A JSON request body is required.');
  return request.body;
}

function requiredString(record: JsonRecord, field: string): string {
  const value = record[field];
  if (typeof value !== 'string' || value.trim().length === 0) {
    return invalidInput(`${field} must be a non-empty string.`);
  }
  return value;
}

function optionalString(
  record: JsonRecord,
  field: string,
): string | null | undefined {
  const value = record[field];
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') return invalidInput(`${field} must be a string.`);
  return value;
}

function parseUuid(value: unknown, name: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    return invalidInput(`${name} must be a UUID.`);
  }
  return value;
}

function parsePathString(value: string | string[], name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    return invalidInput(`${name} is invalid.`);
  }
  return value;
}

function idempotencyKey(request: Request, body: JsonRecord): string {
  const header = request.header('Idempotency-Key');
  const bodyKey = body.idempotency_key;
  if (bodyKey !== undefined && typeof bodyKey !== 'string') {
    return invalidInput('idempotency_key must be a string.');
  }
  if (header && typeof bodyKey === 'string' && header !== bodyKey) {
    return invalidInput('Idempotency-Key header and body key must match.');
  }
  const key = header ?? (typeof bodyKey === 'string' ? bodyKey : '');
  if (!key.trim()) return invalidInput('An idempotency key is required.');
  return key;
}

function serializeReferralCode(code: ReferralCode): JsonRecord {
  return {
    referral_code_id: code.referralCodeId,
    code: code.code,
    owner_id: code.owner.id,
    owner_role: code.owner.role,
    currency_code: code.currencyCode,
    reward_amount_minor: code.rewardAmountMinor,
    max_uses: code.maxUses,
    uses_count: code.usesCount,
    is_active: code.isActive,
    expires_at: code.expiresAt,
    created_at: code.createdAt,
    replayed: code.replayed,
  };
}

function serializeReferralPreview(preview: ReferralCodePreview): JsonRecord {
  return {
    code: preview.code,
    currency_code: preview.currencyCode,
    reward_amount_minor: preview.rewardAmountMinor,
    available_uses: preview.availableUses,
    expires_at: preview.expiresAt,
  };
}

function serializeAttribution(attribution: ReferralAttribution): JsonRecord {
  return {
    attribution_id: attribution.attributionId,
    referral_code_id: attribution.referralCodeId,
    referrer_id: attribution.referrer.id,
    referrer_role: attribution.referrer.role,
    referred_id: attribution.referred.id,
    referred_role: attribution.referred.role,
    currency_code: attribution.currencyCode,
    reward_amount_minor: attribution.rewardAmountMinor,
    status: attribution.status,
    qualifying_order_id: attribution.qualifyingOrderId,
    attributed_at: attribution.attributedAt,
    qualified_at: attribution.qualifiedAt,
    replayed: attribution.replayed,
  };
}

function serializeReward(reward: ReferralReward): JsonRecord {
  return {
    reward_id: reward.rewardId,
    attribution_id: reward.attributionId,
    rewardee_id: reward.rewardee.id,
    rewardee_role: reward.rewardee.role,
    currency_code: reward.currencyCode,
    amount_minor: reward.amountMinor,
    ledger_transaction_id: reward.ledgerTransactionId,
    status: reward.status,
    created_at: reward.createdAt,
    posted_at: reward.postedAt,
    replayed: reward.replayed,
  };
}

function serializeTicket(view: SupportTicketView): JsonRecord {
  const ticket = view.ticket;
  return {
    ticket_id: ticket.ticketId,
    submitter_id: ticket.submitter.id,
    submitter_role: ticket.submitter.role,
    order_id: ticket.orderId,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    channel: ticket.channel,
    subject: ticket.subject,
    description: ticket.description,
    assigned_to_id: ticket.assignedToId,
    assigned_to_role: ticket.assignedToRole,
    created_at: ticket.createdAt,
    updated_at: ticket.updatedAt,
    resolved_at: ticket.resolvedAt,
    closed_at: ticket.closedAt,
    compact_summary: view.lowBandwidthSummary,
    replayed: view.replayed,
    events: view.events.map((event) => ({
      event_id: event.eventId,
      actor_id: event.actor.id,
      actor_role: event.actor.role,
      from_status: event.fromStatus,
      to_status: event.toStatus,
      comment: event.comment,
      channel: event.channel,
      created_at: event.createdAt,
    })),
  };
}

function serializeReview(review: TripReview): JsonRecord {
  return {
    review_id: review.reviewId,
    order_id: review.orderId,
    reviewer_id: review.reviewer.id,
    reviewer_role: review.reviewer.role,
    reviewee_id: review.reviewee.id,
    reviewee_role: review.reviewee.role,
    rating: review.rating,
    review_text: review.reviewText,
    public_consent: review.publicConsent,
    created_at: review.createdAt,
    replayed: review.replayed,
  };
}

function serializeTrustSummary(summary: PublicTrustSummary | null): JsonRecord | null {
  if (!summary) return null;
  return {
    subject_id: summary.subject.id,
    subject_role: summary.subject.role,
    rating_count: summary.ratingCount,
    average_rating: summary.averageRating,
  };
}

function sendRouteError(response: Response, error: unknown): void {
  if (error instanceof GrowthRouteAuthError) {
    response.status(401).json({ status: 'error', message: error.message });
    return;
  }
  if (error instanceof GrowthSupportError) {
    const status =
      error.code === 'INVALID_INPUT'
        ? 400
        : error.code === 'NOT_AUTHORIZED' || error.code === 'NOT_PARTICIPANT'
          ? 403
          : error.code === 'NOT_FOUND'
            ? 404
            : error.code === 'NOT_QUALIFIED'
              ? 422
              : 409;
    response.status(status).json({ status: 'error', message: error.message });
    return;
  }
  console.error('[growthSupport] Request failed:', error);
  response.status(500).json({
    status: 'error',
    message: 'Growth and support request is temporarily unavailable.',
  });
}

function endpoint(
  handler: (request: Request, response: Response) => Promise<void>,
): RequestHandler {
  return (request, response) => {
    void handler(request, response).catch((error: unknown) => sendRouteError(response, error));
  };
}

function parseSupportChannel(value: unknown): 'app' | 'sms' | 'ussd' {
  if (value === 'app' || value === 'sms' || value === 'ussd') return value;
  return invalidInput('channel must be app, sms, or ussd.');
}

function parseSupportCategory(value: string):
  | 'trip'
  | 'payment'
  | 'safety'
  | 'pickup'
  | 'driver'
  | 'app'
  | 'dispute'
  | 'other' {
  switch (value) {
    case 'trip':
    case 'payment':
    case 'safety':
    case 'pickup':
    case 'driver':
    case 'app':
    case 'dispute':
    case 'other':
      return value;
    default:
      return invalidInput('Support category is invalid.');
  }
}

function parseSupportPriority(value: string): 'low' | 'normal' | 'high' | 'urgent' {
  switch (value) {
    case 'low':
    case 'normal':
    case 'high':
    case 'urgent':
      return value;
    default:
      return invalidInput('Support priority is invalid.');
  }
}

function parseSupportStatus(
  value: string,
): 'open' | 'triaged' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed' {
  switch (value) {
    case 'open':
    case 'triaged':
    case 'in_progress':
    case 'waiting_customer':
    case 'resolved':
    case 'closed':
      return value;
    default:
      return invalidInput('Support status is invalid.');
  }
}

export function createGrowthSupportRouter(
  options: GrowthSupportRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new GrowthSupportService();

  router.use(
    authorizeRole({ allowedRoles: ['client', 'driver', 'admin', 'operator'] }),
  );

  router.post(
    '/referrals/codes',
    endpoint(async (request, response) => {
      const owner = participantActorFromRequest(request);
      const body = requireRecordBody(request);
      const maxUses = body.max_uses;
      if (maxUses !== undefined && maxUses !== null && typeof maxUses !== 'number') {
        return invalidInput('max_uses must be a positive integer or null.');
      }
      const parsedMaxUses =
        typeof maxUses === 'number' || maxUses === null ? maxUses : undefined;
      const expiresAt = optionalString(body, 'expires_at');
      const code = await service.createReferralCode({
        owner,
        currency_code: requiredString(body, 'currency_code'),
        reward_amount_minor:
          typeof body.reward_amount_minor === 'number' ||
          typeof body.reward_amount_minor === 'string'
            ? body.reward_amount_minor
            : invalidInput('reward_amount_minor must be a number or string.'),
        max_uses: parsedMaxUses,
        expires_at: expiresAt,
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(201).json({ status: 'ok', referral_code: serializeReferralCode(code) });
    }),
  );

  router.get(
    '/referrals/codes/:code',
    endpoint(async (request, response) => {
      actorFromRequest(request);
      const preview = await service.lookupReferralCode(
        parsePathString(request.params.code, 'code'),
      );
      if (!preview) {
        response.status(404).json({ status: 'error', message: 'Referral code not found.' });
        return;
      }
      response.status(200).json({ status: 'ok', referral_code: serializeReferralPreview(preview) });
    }),
  );

  router.post(
    '/referrals/attributions',
    endpoint(async (request, response) => {
      const referred = participantActorFromRequest(request);
      const body = requireRecordBody(request);
      const attribution = await service.attributeReferral({
        code: requiredString(body, 'code'),
        referred,
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(201).json({ status: 'ok', attribution: serializeAttribution(attribution) });
    }),
  );

  router.post(
    '/referrals/rewards/qualify',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    endpoint(async (request, response) => {
      actorFromRequest(request);
      const body = requireRecordBody(request);
      const reward = await service.qualifyReferralReward({
        attribution_id: parseUuid(body.attribution_id, 'attribution_id'),
        qualifying_order_id: parseUuid(body.qualifying_order_id, 'qualifying_order_id'),
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(200).json({ status: 'ok', reward: serializeReward(reward) });
    }),
  );

  router.post(
    '/support/tickets',
    endpoint(async (request, response) => {
      const submitter = participantActorFromRequest(request);
      const body = requireRecordBody(request);
      const orderId =
        body.order_id === undefined || body.order_id === null
          ? null
          : parseUuid(body.order_id, 'order_id');
      const ticket = await service.createSupportTicket({
        submitter,
        order_id: orderId,
        category: parseSupportCategory(requiredString(body, 'category')),
        priority:
          body.priority === undefined
            ? undefined
            : parseSupportPriority(requiredString(body, 'priority')),
        channel:
          body.channel === undefined ? undefined : parseSupportChannel(body.channel),
        subject: requiredString(body, 'subject'),
        description: requiredString(body, 'description'),
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(201).json({ status: 'ok', ticket: serializeTicket(ticket) });
    }),
  );

  router.get(
    '/support/tickets/:ticketId',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const ticket = await service.getSupportTicket(
        parseUuid(request.params.ticketId, 'ticketId'),
        actor,
      );
      if (!ticket) {
        response.status(404).json({ status: 'error', message: 'Support ticket not found.' });
        return;
      }
      response.status(200).json({ status: 'ok', ticket: serializeTicket(ticket) });
    }),
  );

  router.patch(
    '/support/tickets/:ticketId/status',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const body = requireRecordBody(request);
      const updated = await service.transitionSupportTicket({
        ticket_id: parseUuid(request.params.ticketId, 'ticketId'),
        actor,
        to_status: parseSupportStatus(requiredString(body, 'to_status')),
        comment: optionalString(body, 'comment'),
        channel:
          body.channel === undefined ? undefined : parseSupportChannel(body.channel),
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(200).json({ status: 'ok', ticket: serializeTicket(updated) });
    }),
  );

  router.post(
    '/reviews',
    endpoint(async (request, response) => {
      const reviewer = participantActorFromRequest(request);
      const body = requireRecordBody(request);
      const publicConsent = body.public_consent;
      if (
        publicConsent !== undefined &&
        typeof publicConsent !== 'boolean'
      ) {
        return invalidInput('public_consent must be a boolean.');
      }
      const rating =
        typeof body.rating === 'number'
          ? body.rating
          : invalidInput('rating must be an integer from 1 to 5.');
      const review = await service.submitTripReview({
        order_id: parseUuid(body.order_id, 'order_id'),
        reviewer,
        rating,
        review_text: optionalString(body, 'review_text'),
        public_consent: publicConsent,
        idempotency_key: idempotencyKey(request, body),
      });
      response.status(201).json({ status: 'ok', review: serializeReview(review) });
    }),
  );

  router.get(
    '/trust/:role/:subjectId',
    endpoint(async (request, response) => {
      actorFromRequest(request);
      const roleValue = parsePathString(request.params.role, 'role');
      if (roleValue !== 'client' && roleValue !== 'driver') {
        return invalidInput('role must be client or driver.');
      }
      const role: GrowthActor['role'] = roleValue;
      const subject = { id: parseUuid(request.params.subjectId, 'subjectId'), role };
      const summary = await service.getTrustSummary(subject);
      response.status(200).json({
        status: 'ok',
        trust_summary: serializeTrustSummary(summary),
        minimum_sample_size: 5,
      });
    }),
  );

  return router;
}

const growthSupportRouter = createGrowthSupportRouter();
export default growthSupportRouter;

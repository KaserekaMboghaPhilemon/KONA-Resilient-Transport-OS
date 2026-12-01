import { Router, type Request } from 'express';
import { authorizeRole, type KonaRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  CommunityEngagementService,
  type CommunityActorRole,
  type CommunitySubscriberRole,
} from '../services/CommunityEngagementService';

const SUBSCRIBER_ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;
const ACTOR_ROLES = ['client', 'driver', 'admin', 'operator'] as const;
const TOPICS = [
  'service_alerts',
  'corridor_updates',
  'safety_bulletins',
  'product_updates',
  'promotions',
] as const;
const CHANNELS = ['in_app', 'sms', 'ussd', 'email'] as const;
const FOLLOW_TARGET_TYPES = ['driver', 'organization', 'corridor'] as const;
const COMMENT_TARGET_TYPES = [
  'corridor',
  'announcement',
  'driver_profile',
  'trip_post',
] as const;
const COMMENT_STATUSES = ['published', 'flagged', 'hidden'] as const;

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

function identityRole(request: Request): KonaRole {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return requireEnum(
    request.authIdentity.role,
    'role',
    ['client', 'driver', 'guest', 'admin', 'operator'] as const,
  );
}

function identityId(request: Request): string {
  if (!request.authIdentity) {
    throw new HttpValidationError(401, 'AUTHENTICATION_REQUIRED', 'Authentication required.');
  }
  return requireUuid(request.authIdentity.userId, 'userId');
}

export interface CommunityRouterOptions {
  service?: Pick<
    CommunityEngagementService,
    | 'upsertSubscription'
    | 'unsubscribe'
    | 'followTarget'
    | 'unfollowTarget'
    | 'listComments'
    | 'createComment'
    | 'moderateComment'
  >;
}

export function createCommunityRouter(
  options: CommunityRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new CommunityEngagementService();

  router.post(
    '/subscriptions',
    authorizeRole({ allowedRoles: SUBSCRIBER_ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const subscriberRole = requireEnum(
        identityRole(request),
        'subscriber_role',
        SUBSCRIBER_ROLES,
      ) as CommunitySubscriberRole;
      const destination =
        body.destination === undefined || body.destination === null
          ? body.destination
          : requireNonEmptyString(body.destination, 'destination');
      const locale =
        body.locale === undefined
          ? undefined
          : requireNonEmptyString(body.locale, 'locale');
      const subscription = await service.upsertSubscription({
        subscriber_id: identityId(request),
        subscriber_role: subscriberRole,
        topic: requireEnum(body.topic, 'topic', TOPICS),
        channel: requireEnum(body.channel, 'channel', CHANNELS),
        ...(destination !== undefined ? { destination } : {}),
        ...(locale !== undefined ? { locale } : {}),
      });
      response.status(200).json({ status: 'ok', subscription });
    },
  );

  router.delete(
    '/subscriptions/:subscriptionId',
    authorizeRole({ allowedRoles: SUBSCRIBER_ROLES }),
    async (request, response) => {
      const subscription = await service.unsubscribe({
        subscription_id: requireUuid(request.params.subscriptionId, 'subscriptionId'),
        subscriber_id: identityId(request),
        subscriber_role: requireEnum(
          identityRole(request),
          'subscriber_role',
          SUBSCRIBER_ROLES,
        ) as CommunitySubscriberRole,
      });
      response.status(200).json({ status: 'ok', subscription });
    },
  );

  router.post(
    '/follows',
    authorizeRole({ allowedRoles: ACTOR_ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const follow = await service.followTarget({
        follower_id: identityId(request),
        follower_role: requireEnum(
          identityRole(request),
          'follower_role',
          ACTOR_ROLES,
        ) as CommunityActorRole,
        target_id: requireUuid(body.target_id, 'target_id'),
        target_type: requireEnum(body.target_type, 'target_type', FOLLOW_TARGET_TYPES),
      });
      response.status(200).json({ status: 'ok', follow });
    },
  );

  router.delete(
    '/follows',
    authorizeRole({ allowedRoles: ACTOR_ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const follow = await service.unfollowTarget({
        follower_id: identityId(request),
        follower_role: requireEnum(
          identityRole(request),
          'follower_role',
          ACTOR_ROLES,
        ) as CommunityActorRole,
        target_id: requireUuid(body.target_id, 'target_id'),
        target_type: requireEnum(body.target_type, 'target_type', FOLLOW_TARGET_TYPES),
      });
      response.status(200).json({ status: 'ok', follow });
    },
  );

  router.get(
    '/comments',
    authorizeRole({ allowedRoles: SUBSCRIBER_ROLES }),
    async (request, response) => {
      const targetType = requireEnum(
        request.query.target_type,
        'target_type',
        COMMENT_TARGET_TYPES,
      );
      const targetId = requireNonEmptyString(request.query.target_id, 'target_id');
      const parentCommentId =
        request.query.parent_comment_id === undefined
          ? undefined
          : requireUuid(request.query.parent_comment_id, 'parent_comment_id');
      const comments = await service.listComments({
        target_type: targetType,
        target_id: targetId,
        ...(parentCommentId !== undefined ? { parent_comment_id: parentCommentId } : {}),
      });
      response.status(200).json({ status: 'ok', comments });
    },
  );

  router.post(
    '/comments',
    authorizeRole({ allowedRoles: ACTOR_ROLES }),
    async (request, response) => {
      const body = requestBody(request);
      const comment = await service.createComment({
        target_type: requireEnum(body.target_type, 'target_type', COMMENT_TARGET_TYPES),
        target_id: requireNonEmptyString(body.target_id, 'target_id'),
        ...(body.parent_comment_id === undefined || body.parent_comment_id === null
          ? {}
          : { parent_comment_id: requireUuid(body.parent_comment_id, 'parent_comment_id') }),
        author_id: identityId(request),
        author_role: requireEnum(
          identityRole(request),
          'author_role',
          ACTOR_ROLES,
        ) as CommunityActorRole,
        body: requireNonEmptyString(body.body, 'body'),
        ...(body.source_locale === undefined
          ? {}
          : { source_locale: requireNonEmptyString(body.source_locale, 'source_locale') }),
      });
      response.status(201).json({ status: 'ok', comment });
    },
  );

  router.patch(
    '/comments/:commentId/moderate',
    authorizeRole({ allowedRoles: ['admin', 'operator'] }),
    async (request, response) => {
      const body = requestBody(request);
      const comment = await service.moderateComment({
        comment_id: requireUuid(request.params.commentId, 'commentId'),
        moderator_role: requireEnum(
          identityRole(request),
          'moderator_role',
          ACTOR_ROLES,
        ) as CommunityActorRole,
        status: requireEnum(body.status, 'status', COMMENT_STATUSES),
      });
      response.status(200).json({ status: 'ok', comment });
    },
  );

  return router;
}

const communityRouter = createCommunityRouter();

export default communityRouter;

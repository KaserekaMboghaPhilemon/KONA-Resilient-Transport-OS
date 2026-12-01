import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';

export type CommunitySubscriberRole =
  | 'client'
  | 'driver'
  | 'guest'
  | 'admin'
  | 'operator';
export type CommunityActorRole = 'client' | 'driver' | 'admin' | 'operator';
export type SubscriptionTopic =
  | 'service_alerts'
  | 'corridor_updates'
  | 'safety_bulletins'
  | 'product_updates'
  | 'promotions';
export type SubscriptionChannel = 'in_app' | 'sms' | 'ussd' | 'email';
export type SubscriptionStatus = 'active' | 'unsubscribed';
export type FollowTargetType = 'driver' | 'organization' | 'corridor';
export type FollowStatus = 'active' | 'unfollowed';
export type CommentTargetType =
  | 'corridor'
  | 'announcement'
  | 'driver_profile'
  | 'trip_post';
export type CommentStatus = 'published' | 'flagged' | 'hidden';

export interface PlatformSubscription {
  subscription_id: string;
  subscriber_id: string;
  subscriber_role: CommunitySubscriberRole;
  topic: SubscriptionTopic;
  channel: SubscriptionChannel;
  destination: string | null;
  locale: string;
  status: SubscriptionStatus;
  created_at: Date;
  updated_at: Date;
}

export interface SocialFollow {
  follow_id: string;
  follower_id: string;
  follower_role: CommunityActorRole;
  target_id: string;
  target_type: FollowTargetType;
  status: FollowStatus;
  created_at: Date;
  updated_at: Date;
}

export interface CommunityComment {
  comment_id: string;
  target_type: CommentTargetType;
  target_id: string;
  parent_comment_id: string | null;
  author_id: string;
  author_role: CommunityActorRole;
  body: string;
  source_locale: string;
  status: CommentStatus;
  created_at: Date;
  updated_at: Date;
}

export interface UpsertSubscriptionInput {
  subscriber_id: string;
  subscriber_role: CommunitySubscriberRole;
  topic: SubscriptionTopic;
  channel: SubscriptionChannel;
  destination?: string | null;
  locale?: string;
}

export interface UnsubscribeInput {
  subscription_id: string;
  subscriber_id: string;
  subscriber_role: CommunitySubscriberRole;
}

export interface FollowTargetInput {
  follower_id: string;
  follower_role: CommunitySubscriberRole;
  target_id: string;
  target_type: FollowTargetType;
}

export type UnfollowTargetInput = FollowTargetInput;

export interface FollowerSummary {
  target_id: string;
  target_type: FollowTargetType;
  follower_count: number;
}

export interface CreateCommentInput {
  target_type: CommentTargetType;
  target_id: string;
  parent_comment_id?: string | null;
  author_id: string;
  author_role: CommunitySubscriberRole;
  body: string;
  source_locale?: string;
}

export interface ListCommentsInput {
  target_type: CommentTargetType;
  target_id: string;
  parent_comment_id?: string;
}

export interface ModerateCommentInput {
  comment_id: string;
  moderator_role: CommunityActorRole;
  status: CommentStatus;
}

export interface CommunityEngagementStore {
  upsertSubscription(
    subscription: PlatformSubscription,
    now: Date,
  ): Promise<PlatformSubscription>;
  unsubscribe(
    input: UnsubscribeInput,
    now: Date,
  ): Promise<PlatformSubscription>;
  followTarget(follow: SocialFollow, now: Date): Promise<SocialFollow>;
  unfollowTarget(input: UnfollowTargetInput, now: Date): Promise<SocialFollow>;
  getFollowerSummary(
    targetType: FollowTargetType,
    targetId: string,
  ): Promise<FollowerSummary>;
  createComment(comment: CommunityComment): Promise<CommunityComment>;
  listComments(input: ListCommentsInput): Promise<CommunityComment[]>;
  moderateComment(
    commentId: string,
    status: CommentStatus,
    now: Date,
  ): Promise<CommunityComment>;
}

export interface CommunityEngagementServiceOptions {
  store?: CommunityEngagementStore;
  clock?: () => Date;
}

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

function validationError(status: number, code: string, message: string): HttpValidationError {
  return new HttpValidationError(status, code, message);
}

function subscriptionKey(input: UpsertSubscriptionInput): string {
  return [
    input.subscriber_id,
    input.subscriber_role,
    input.topic,
    input.channel,
  ].join(':');
}

function followKey(input: FollowTargetInput): string {
  return [
    input.follower_id,
    input.follower_role,
    input.target_id,
    input.target_type,
  ].join(':');
}

function cloneSubscription(row: PlatformSubscription): PlatformSubscription {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneFollow(row: SocialFollow): SocialFollow {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneComment(row: CommunityComment): CommunityComment {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function mapSubscription(row: PlatformSubscription): PlatformSubscription {
  return cloneSubscription(row);
}

function mapFollow(row: SocialFollow): SocialFollow {
  return cloneFollow(row);
}

function mapComment(row: CommunityComment): CommunityComment {
  return cloneComment(row);
}

function assertCommentParentMatches(
  parent: CommunityComment | null,
  child: Pick<CommunityComment, 'target_type' | 'target_id'>,
): asserts parent is CommunityComment {
  if (!parent || parent.status !== 'published') {
    throw validationError(404, 'PARENT_COMMENT_NOT_FOUND', 'Published parent comment not found.');
  }
  if (parent.target_type !== child.target_type || parent.target_id !== child.target_id) {
    throw validationError(
      400,
      'INVALID_PARENT_COMMENT',
      'Parent comment must belong to the same target.',
    );
  }
}

export class InMemoryCommunityEngagementStore implements CommunityEngagementStore {
  private readonly subscriptions = new Map<string, PlatformSubscription>();
  private readonly subscriptionIds = new Map<string, string>();
  private readonly follows = new Map<string, SocialFollow>();
  private readonly followIds = new Map<string, string>();
  private readonly comments = new Map<string, CommunityComment>();

  async upsertSubscription(
    subscription: PlatformSubscription,
    now: Date,
  ): Promise<PlatformSubscription> {
    const key = subscriptionKey(subscription);
    const existingId = this.subscriptionIds.get(key);
    const existing = existingId ? this.subscriptions.get(existingId) : undefined;
    const saved = existing
      ? existing.status === 'active' &&
        existing.destination === subscription.destination &&
        existing.locale === subscription.locale
        ? existing
        : {
          ...existing,
          destination: subscription.destination,
          locale: subscription.locale,
          status: 'active' as const,
          updated_at: new Date(now),
        }
      : cloneSubscription(subscription);
    this.subscriptions.set(saved.subscription_id, saved);
    this.subscriptionIds.set(key, saved.subscription_id);
    return cloneSubscription(saved);
  }

  async unsubscribe(input: UnsubscribeInput, now: Date): Promise<PlatformSubscription> {
    const subscription = this.subscriptions.get(input.subscription_id);
    if (
      !subscription ||
      subscription.subscriber_id !== input.subscriber_id ||
      subscription.subscriber_role !== input.subscriber_role
    ) {
      throw validationError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');
    }
    if (subscription.status !== 'unsubscribed') {
      subscription.status = 'unsubscribed';
      subscription.updated_at = new Date(now);
    }
    return cloneSubscription(subscription);
  }

  async followTarget(follow: SocialFollow, now: Date): Promise<SocialFollow> {
    const key = followKey(follow);
    const existingId = this.followIds.get(key);
    const existing = existingId ? this.follows.get(existingId) : undefined;
    const saved = existing
      ? existing.status === 'active'
        ? existing
        : { ...existing, status: 'active' as const, updated_at: new Date(now) }
      : cloneFollow(follow);
    this.follows.set(saved.follow_id, saved);
    this.followIds.set(key, saved.follow_id);
    return cloneFollow(saved);
  }

  async unfollowTarget(input: UnfollowTargetInput, now: Date): Promise<SocialFollow> {
    const followId = this.followIds.get(followKey(input));
    const follow = followId ? this.follows.get(followId) : undefined;
    if (!follow) {
      throw validationError(404, 'FOLLOW_NOT_FOUND', 'Follow not found.');
    }
    if (follow.status !== 'unfollowed') {
      follow.status = 'unfollowed';
      follow.updated_at = new Date(now);
    }
    return cloneFollow(follow);
  }

  async getFollowerSummary(
    targetType: FollowTargetType,
    targetId: string,
  ): Promise<FollowerSummary> {
    const followerCount = [...this.follows.values()].filter(
      (follow) =>
        follow.target_type === targetType &&
        follow.target_id === targetId &&
        follow.status === 'active',
    ).length;
    return {
      target_id: targetId,
      target_type: targetType,
      follower_count: followerCount,
    };
  }

  async createComment(comment: CommunityComment): Promise<CommunityComment> {
    if (comment.parent_comment_id) {
      const parent = this.comments.get(comment.parent_comment_id) ?? null;
      assertCommentParentMatches(parent, comment);
    }
    this.comments.set(comment.comment_id, cloneComment(comment));
    return cloneComment(comment);
  }

  async listComments(input: ListCommentsInput): Promise<CommunityComment[]> {
    return [...this.comments.values()]
      .filter(
        (comment) =>
          comment.target_type === input.target_type &&
          comment.target_id === input.target_id &&
          comment.status === 'published' &&
          (input.parent_comment_id === undefined ||
            comment.parent_comment_id === input.parent_comment_id),
      )
      .sort((left, right) => left.created_at.getTime() - right.created_at.getTime())
      .map(cloneComment);
  }

  async moderateComment(
    commentId: string,
    status: CommentStatus,
    now: Date,
  ): Promise<CommunityComment> {
    const comment = this.comments.get(commentId);
    if (!comment) {
      throw validationError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
    }
    comment.status = status;
    comment.updated_at = new Date(now);
    return cloneComment(comment);
  }
}

class KnexCommunityEngagementStore implements CommunityEngagementStore {
  constructor(private readonly db: Knex) {}

  async upsertSubscription(
    subscription: PlatformSubscription,
    now: Date,
  ): Promise<PlatformSubscription> {
    const [row] = await this.db('platform_subscriptions')
      .insert(subscription)
      .onConflict(['subscriber_id', 'subscriber_role', 'topic', 'channel'])
      .merge({
        destination: subscription.destination,
        locale: subscription.locale,
        status: 'active',
        updated_at: now,
      })
      .returning('*') as PlatformSubscription[];
    return mapSubscription(row);
  }

  async unsubscribe(input: UnsubscribeInput, now: Date): Promise<PlatformSubscription> {
    const [row] = await this.db('platform_subscriptions')
      .where({
        subscription_id: input.subscription_id,
        subscriber_id: input.subscriber_id,
        subscriber_role: input.subscriber_role,
        status: 'active',
      })
      .update({ status: 'unsubscribed', updated_at: now })
      .returning('*') as PlatformSubscription[];
    if (!row) {
      const existing = await this.db('platform_subscriptions')
        .where({
          subscription_id: input.subscription_id,
          subscriber_id: input.subscriber_id,
          subscriber_role: input.subscriber_role,
          status: 'unsubscribed',
        })
        .first<PlatformSubscription>();
      if (!existing) {
        throw validationError(404, 'SUBSCRIPTION_NOT_FOUND', 'Subscription not found.');
      }
      return mapSubscription(existing);
    }
    return mapSubscription(row);
  }

  async followTarget(follow: SocialFollow, now: Date): Promise<SocialFollow> {
    const [row] = await this.db('social_follows')
      .insert(follow)
      .onConflict(['follower_id', 'follower_role', 'target_id', 'target_type'])
      .merge({ status: 'active', updated_at: now })
      .returning('*') as SocialFollow[];
    return mapFollow(row);
  }

  async unfollowTarget(input: UnfollowTargetInput, now: Date): Promise<SocialFollow> {
    const [row] = await this.db('social_follows')
      .where({
        follower_id: input.follower_id,
        follower_role: input.follower_role,
        target_id: input.target_id,
        target_type: input.target_type,
        status: 'active',
      })
      .update({ status: 'unfollowed', updated_at: now })
      .returning('*') as SocialFollow[];
    if (!row) {
      const existing = await this.db('social_follows')
        .where({
          follower_id: input.follower_id,
          follower_role: input.follower_role,
          target_id: input.target_id,
          target_type: input.target_type,
          status: 'unfollowed',
        })
        .first<SocialFollow>();
      if (!existing) {
        throw validationError(404, 'FOLLOW_NOT_FOUND', 'Follow not found.');
      }
      return mapFollow(existing);
    }
    return mapFollow(row);
  }

  async getFollowerSummary(
    targetType: FollowTargetType,
    targetId: string,
  ): Promise<FollowerSummary> {
    const row = await this.db('social_follows')
      .where({ target_type: targetType, target_id: targetId, status: 'active' })
      .count<{ count: string | number }>({ count: '*' })
      .first();
    return {
      target_id: targetId,
      target_type: targetType,
      follower_count: Number(row?.count ?? 0),
    };
  }

  async createComment(comment: CommunityComment): Promise<CommunityComment> {
    return this.db.transaction(async (trx) => {
      if (comment.parent_comment_id) {
        const parent = await trx('community_comments')
          .where({ comment_id: comment.parent_comment_id })
          .first<CommunityComment>();
        assertCommentParentMatches(parent ? mapComment(parent) : null, comment);
      }
      const [row] = await trx('community_comments')
        .insert(comment)
        .returning('*') as CommunityComment[];
      return mapComment(row);
    });
  }

  async listComments(input: ListCommentsInput): Promise<CommunityComment[]> {
    const query = this.db('community_comments')
      .where({
        target_type: input.target_type,
        target_id: input.target_id,
        status: 'published',
      })
      .orderBy('created_at', 'asc');
    if (input.parent_comment_id !== undefined) {
      query.where({ parent_comment_id: input.parent_comment_id });
    }
    const rows = await query.select('*') as CommunityComment[];
    return rows.map(mapComment);
  }

  async moderateComment(
    commentId: string,
    status: CommentStatus,
    now: Date,
  ): Promise<CommunityComment> {
    const [row] = await this.db('community_comments')
      .where({ comment_id: commentId })
      .update({ status, updated_at: now })
      .returning('*') as CommunityComment[];
    if (!row) {
      throw validationError(404, 'COMMENT_NOT_FOUND', 'Comment not found.');
    }
    return mapComment(row);
  }
}

export class CommunityEngagementService {
  private readonly store: CommunityEngagementStore;
  private readonly clock: () => Date;

  constructor(options: CommunityEngagementServiceOptions = {}) {
    this.store = options.store ?? new KnexCommunityEngagementStore(knex);
    this.clock = options.clock ?? (() => new Date());
  }

  async upsertSubscription(input: UpsertSubscriptionInput): Promise<PlatformSubscription> {
    const subscriberId = requireUuid(input?.subscriber_id, 'subscriber_id');
    const subscriberRole = requireEnum(input?.subscriber_role, 'subscriber_role', SUBSCRIBER_ROLES);
    const topic = requireEnum(input?.topic, 'topic', TOPICS);
    const channel = requireEnum(input?.channel, 'channel', CHANNELS);
    const destination =
      input.destination === undefined || input.destination === null
        ? null
        : requireNonEmptyString(input.destination, 'destination');
    const locale =
      input.locale === undefined ? 'en' : requireNonEmptyString(input.locale, 'locale');
    const now = this.clock();
    return this.store.upsertSubscription(
      {
        subscription_id: randomUUID(),
        subscriber_id: subscriberId,
        subscriber_role: subscriberRole,
        topic,
        channel,
        destination,
        locale,
        status: 'active',
        created_at: new Date(now),
        updated_at: new Date(now),
      },
      now,
    );
  }

  async unsubscribe(input: UnsubscribeInput): Promise<PlatformSubscription> {
    return this.store.unsubscribe(
      {
        subscription_id: requireUuid(input?.subscription_id, 'subscription_id'),
        subscriber_id: requireUuid(input?.subscriber_id, 'subscriber_id'),
        subscriber_role: requireEnum(
          input?.subscriber_role,
          'subscriber_role',
          SUBSCRIBER_ROLES,
        ),
      },
      this.clock(),
    );
  }

  async followTarget(input: FollowTargetInput): Promise<SocialFollow> {
    const followerId = requireUuid(input?.follower_id, 'follower_id');
    if (input?.follower_role === 'guest') {
      throw validationError(403, 'GUEST_FOLLOW_FORBIDDEN', 'Guest users cannot follow targets.');
    }
    const followerRole = requireEnum(input?.follower_role, 'follower_role', ACTOR_ROLES);
    const targetId = requireUuid(input?.target_id, 'target_id');
    const targetType = requireEnum(input?.target_type, 'target_type', FOLLOW_TARGET_TYPES);
    if (targetType === 'driver' && targetId === followerId) {
      throw validationError(409, 'SELF_FOLLOW_NOT_ALLOWED', 'A driver cannot follow their own profile.');
    }
    const now = this.clock();
    return this.store.followTarget(
      {
        follow_id: randomUUID(),
        follower_id: followerId,
        follower_role: followerRole,
        target_id: targetId,
        target_type: targetType,
        status: 'active',
        created_at: new Date(now),
        updated_at: new Date(now),
      },
      now,
    );
  }

  async unfollowTarget(input: UnfollowTargetInput): Promise<SocialFollow> {
    const followerId = requireUuid(input?.follower_id, 'follower_id');
    if (input?.follower_role === 'guest') {
      throw validationError(403, 'GUEST_FOLLOW_FORBIDDEN', 'Guest users cannot follow targets.');
    }
    const followerRole = requireEnum(input?.follower_role, 'follower_role', ACTOR_ROLES);
    const targetId = requireUuid(input?.target_id, 'target_id');
    const targetType = requireEnum(input?.target_type, 'target_type', FOLLOW_TARGET_TYPES);
    return this.store.unfollowTarget(
      {
        follower_id: followerId,
        follower_role: followerRole,
        target_id: targetId,
        target_type: targetType,
      },
      this.clock(),
    );
  }

  async getFollowerSummary(
    targetType: FollowTargetType,
    targetId: string,
  ): Promise<FollowerSummary> {
    return this.store.getFollowerSummary(
      requireEnum(targetType, 'target_type', FOLLOW_TARGET_TYPES),
      requireUuid(targetId, 'target_id'),
    );
  }

  async createComment(input: CreateCommentInput): Promise<CommunityComment> {
    if (input?.author_role === 'guest') {
      throw validationError(403, 'GUEST_COMMENT_FORBIDDEN', 'Guest users cannot post comments.');
    }
    const authorRole = requireEnum(input?.author_role, 'author_role', ACTOR_ROLES);
    const targetType = requireEnum(input?.target_type, 'target_type', COMMENT_TARGET_TYPES);
    const targetId = requireNonEmptyString(input?.target_id, 'target_id');
    const parentCommentId =
      input.parent_comment_id === undefined || input.parent_comment_id === null
        ? null
        : requireUuid(input.parent_comment_id, 'parent_comment_id');
    const authorId = requireUuid(input?.author_id, 'author_id');
    const body = requireNonEmptyString(input?.body, 'body');
    const sourceLocale =
      input.source_locale === undefined
        ? 'en'
        : requireNonEmptyString(input.source_locale, 'source_locale');
    const now = this.clock();
    return this.store.createComment({
      comment_id: randomUUID(),
      target_type: targetType,
      target_id: targetId,
      parent_comment_id: parentCommentId,
      author_id: authorId,
      author_role: authorRole,
      body,
      source_locale: sourceLocale,
      status: 'published',
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async listComments(input: ListCommentsInput): Promise<CommunityComment[]> {
    return this.store.listComments({
      target_type: requireEnum(input?.target_type, 'target_type', COMMENT_TARGET_TYPES),
      target_id: requireNonEmptyString(input?.target_id, 'target_id'),
      ...(input.parent_comment_id === undefined
        ? {}
        : { parent_comment_id: requireUuid(input.parent_comment_id, 'parent_comment_id') }),
    });
  }

  async moderateComment(input: ModerateCommentInput): Promise<CommunityComment> {
    const moderatorRole = requireEnum(input?.moderator_role, 'moderator_role', ACTOR_ROLES);
    if (moderatorRole !== 'admin' && moderatorRole !== 'operator') {
      throw validationError(403, 'MODERATION_FORBIDDEN', 'Only admin or operator can moderate comments.');
    }
    return this.store.moderateComment(
      requireUuid(input?.comment_id, 'comment_id'),
      requireEnum(input?.status, 'status', COMMENT_STATUSES),
      this.clock(),
    );
  }
}

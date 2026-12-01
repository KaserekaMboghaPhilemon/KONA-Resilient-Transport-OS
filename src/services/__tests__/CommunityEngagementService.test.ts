import {
  CommunityEngagementService,
  InMemoryCommunityEngagementStore,
} from '../CommunityEngagementService';

jest.mock('../../database/knex', () => ({ knex: {} }));

const NOW = new Date('2026-12-03T10:00:00.000Z');
const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const OTHER_DRIVER_ID = '123e4567-e89b-42d3-a456-426614174002';

function createService() {
  return new CommunityEngagementService({
    store: new InMemoryCommunityEngagementStore(),
    clock: () => NOW,
  });
}

describe('CommunityEngagementService', () => {
  it('upserts subscriptions and idempotently unsubscribes for their owner', async () => {
    const service = createService();
    const input = {
      subscriber_id: CLIENT_ID,
      subscriber_role: 'client' as const,
      topic: 'corridor_updates' as const,
      channel: 'sms' as const,
      destination: '+254700000001',
      locale: 'sw-KE',
    };

    const first = await service.upsertSubscription(input);
    const updated = await service.upsertSubscription({ ...input, locale: 'fr-CD' });
    expect(updated.subscription_id).toBe(first.subscription_id);
    expect(updated).toMatchObject({ status: 'active', locale: 'fr-CD' });

    const unsubscribed = await service.unsubscribe({
      subscription_id: first.subscription_id,
      subscriber_id: CLIENT_ID,
      subscriber_role: 'client',
    });
    const replay = await service.unsubscribe({
      subscription_id: first.subscription_id,
      subscriber_id: CLIENT_ID,
      subscriber_role: 'client',
    });
    expect(unsubscribed.status).toBe('unsubscribed');
    expect(replay).toEqual(unsubscribed);
    await expect(
      service.unsubscribe({
        subscription_id: first.subscription_id,
        subscriber_id: DRIVER_ID,
        subscriber_role: 'driver',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'SUBSCRIPTION_NOT_FOUND' });
  });

  it('prevents guest and self-follows and tracks active follower counts', async () => {
    const service = createService();
    await expect(
      service.followTarget({
        follower_id: CLIENT_ID,
        follower_role: 'guest',
        target_id: DRIVER_ID,
        target_type: 'driver',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'GUEST_FOLLOW_FORBIDDEN' });
    await expect(
      service.followTarget({
        follower_id: DRIVER_ID,
        follower_role: 'driver',
        target_id: DRIVER_ID,
        target_type: 'driver',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SELF_FOLLOW_NOT_ALLOWED' });

    const followInput = {
      follower_id: CLIENT_ID,
      follower_role: 'client' as const,
      target_id: OTHER_DRIVER_ID,
      target_type: 'driver' as const,
    };
    const first = await service.followTarget(followInput);
    const replay = await service.followTarget(followInput);
    expect(replay.follow_id).toBe(first.follow_id);
    expect(await service.getFollowerSummary('driver', OTHER_DRIVER_ID)).toMatchObject({
      follower_count: 1,
    });

    const unfollowed = await service.unfollowTarget(followInput);
    const repeatedUnfollow = await service.unfollowTarget(followInput);
    expect(unfollowed.status).toBe('unfollowed');
    expect(repeatedUnfollow).toEqual(unfollowed);
    expect(await service.getFollowerSummary('driver', OTHER_DRIVER_ID)).toMatchObject({
      follower_count: 0,
    });
    expect((await service.followTarget(followInput)).status).toBe('active');
  });

  it('threads published comments and restricts posting and moderation roles', async () => {
    const service = createService();
    const parent = await service.createComment({
      target_type: 'corridor',
      target_id: 'corridor-17',
      author_id: CLIENT_ID,
      author_role: 'client',
      body: 'Roadworks reported near the bridge.',
      source_locale: 'en',
    });
    const reply = await service.createComment({
      target_type: 'corridor',
      target_id: 'corridor-17',
      parent_comment_id: parent.comment_id,
      author_id: DRIVER_ID,
      author_role: 'driver',
      body: 'Use the eastern detour.',
    });

    expect(
      await service.listComments({
        target_type: 'corridor',
        target_id: 'corridor-17',
        parent_comment_id: parent.comment_id,
      }),
    ).toEqual([reply]);
    expect(
      await service.listComments({ target_type: 'corridor', target_id: 'corridor-17' }),
    ).toHaveLength(2);
    await expect(
      service.createComment({
        target_type: 'corridor',
        target_id: 'corridor-17',
        author_id: CLIENT_ID,
        author_role: 'guest',
        body: 'A guest cannot post.',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'GUEST_COMMENT_FORBIDDEN' });
    await expect(
      service.moderateComment({
        comment_id: parent.comment_id,
        moderator_role: 'driver',
        status: 'hidden',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'MODERATION_FORBIDDEN' });

    await service.moderateComment({
      comment_id: parent.comment_id,
      moderator_role: 'admin',
      status: 'hidden',
    });
    expect(
      await service.listComments({ target_type: 'corridor', target_id: 'corridor-17' }),
    ).toEqual([reply]);
  });
});

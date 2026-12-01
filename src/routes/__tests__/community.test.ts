import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  CommunityEngagementService,
  InMemoryCommunityEngagementStore,
} from '../../services/CommunityEngagementService';
import { createCommunityRouter } from '../community';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const GUEST_ID = '123e4567-e89b-42d3-a456-426614174002';
const ADMIN_ID = '123e4567-e89b-42d3-a456-426614174003';

function createApp(service: CommunityEngagementService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    const identities = {
      'Bearer client': { userId: CLIENT_ID, role: 'client' },
      'Bearer driver': { userId: DRIVER_ID, role: 'driver' },
      'Bearer guest': { userId: GUEST_ID, role: 'guest' },
      'Bearer admin': { userId: ADMIN_ID, role: 'admin' },
      'Bearer operator': { userId: ADMIN_ID, role: 'operator' },
    } as const;
    const identity = authorization
      ? identities[authorization as keyof typeof identities]
      : undefined;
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
  app.use('/api/v1/community', createCommunityRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('community routes', () => {
  it('allows guest subscriptions and owner-only idempotent unsubscribe', async () => {
    const service = new CommunityEngagementService({
      store: new InMemoryCommunityEngagementStore(),
    });
    const app = createApp(service);
    const created = await request(app)
      .post('/api/v1/community/subscriptions')
      .set('Authorization', 'Bearer guest')
      .send({ topic: 'safety_bulletins', channel: 'in_app', locale: 'sw-KE' });

    expect(created.status).toBe(200);
    expect(created.body.subscription).toMatchObject({
      subscriber_id: GUEST_ID,
      subscriber_role: 'guest',
      topic: 'safety_bulletins',
      status: 'active',
    });
    const subscriptionId = created.body.subscription.subscription_id as string;
    const firstDelete = await request(app)
      .delete(`/api/v1/community/subscriptions/${subscriptionId}`)
      .set('Authorization', 'Bearer guest');
    const repeatedDelete = await request(app)
      .delete(`/api/v1/community/subscriptions/${subscriptionId}`)
      .set('Authorization', 'Bearer guest');
    expect(firstDelete.status).toBe(200);
    expect(firstDelete.body.subscription.status).toBe('unsubscribed');
    expect(repeatedDelete.body.subscription).toEqual(firstDelete.body.subscription);
    const wrongOwner = await request(app)
      .delete(`/api/v1/community/subscriptions/${subscriptionId}`)
      .set('Authorization', 'Bearer client');
    expect(wrongOwner.status).toBe(404);
  });

  it('rejects guest follows and self-follows while allowing follow and unfollow', async () => {
    const service = new CommunityEngagementService({
      store: new InMemoryCommunityEngagementStore(),
    });
    const app = createApp(service);
    const followBody = { target_type: 'driver', target_id: DRIVER_ID };

    const guestFollow = await request(app)
      .post('/api/v1/community/follows')
      .set('Authorization', 'Bearer guest')
      .send(followBody);
    const selfFollow = await request(app)
      .post('/api/v1/community/follows')
      .set('Authorization', 'Bearer driver')
      .send(followBody);
    const followed = await request(app)
      .post('/api/v1/community/follows')
      .set('Authorization', 'Bearer client')
      .send(followBody);
    const unfollowed = await request(app)
      .delete('/api/v1/community/follows')
      .set('Authorization', 'Bearer client')
      .send(followBody);

    expect(guestFollow.status).toBe(403);
    expect(selfFollow.status).toBe(409);
    expect(followed.status).toBe(200);
    expect(followed.body.follow.status).toBe('active');
    expect(unfollowed.status).toBe(200);
    expect(unfollowed.body.follow.status).toBe('unfollowed');
  });

  it('lets guests read comments, blocks guest posting, and restricts moderation', async () => {
    const service = new CommunityEngagementService({
      store: new InMemoryCommunityEngagementStore(),
    });
    const app = createApp(service);
    const commentBody = {
      target_type: 'corridor',
      target_id: 'corridor-17',
      body: 'Bridge repairs begin tomorrow.',
      source_locale: 'en',
    };
    const created = await request(app)
      .post('/api/v1/community/comments')
      .set('Authorization', 'Bearer client')
      .send(commentBody);
    const guestPost = await request(app)
      .post('/api/v1/community/comments')
      .set('Authorization', 'Bearer guest')
      .send(commentBody);
    const guestRead = await request(app)
      .get('/api/v1/community/comments')
      .query({ target_type: 'corridor', target_id: 'corridor-17' })
      .set('Authorization', 'Bearer guest');

    expect(created.status).toBe(201);
    expect(created.body.comment).toMatchObject({
      author_id: CLIENT_ID,
      author_role: 'client',
      status: 'published',
    });
    expect(guestPost.status).toBe(403);
    expect(guestRead.status).toBe(200);
    expect(guestRead.body.comments).toHaveLength(1);

    const commentId = created.body.comment.comment_id as string;
    const forbiddenModeration = await request(app)
      .patch(`/api/v1/community/comments/${commentId}/moderate`)
      .set('Authorization', 'Bearer driver')
      .send({ status: 'hidden' });
    const moderation = await request(app)
      .patch(`/api/v1/community/comments/${commentId}/moderate`)
      .set('Authorization', 'Bearer operator')
      .send({ status: 'hidden' });
    const afterModeration = await request(app)
      .get('/api/v1/community/comments')
      .query({ target_type: 'corridor', target_id: 'corridor-17' })
      .set('Authorization', 'Bearer guest');

    expect(forbiddenModeration.status).toBe(403);
    expect(moderation.status).toBe(200);
    expect(moderation.body.comment.status).toBe('hidden');
    expect(afterModeration.body.comments).toEqual([]);
  });
});

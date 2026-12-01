import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  GuestProfileService,
  InMemoryGuestProfileStore,
} from '../../services/GuestProfileService';
import { createAccountsRouter } from '../accounts';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const OTHER_GUEST_ID = '123e4567-e89b-42d3-a456-426614174002';

function makeService() {
  const store = new InMemoryGuestProfileStore();
  const service = new GuestProfileService({
    store,
    authSessionService: {
      issueSession: jest.fn().mockResolvedValue({ accessToken: 'guest-access-token' }),
    },
  });
  return service;
}

function makeApp(service: GuestProfileService) {
  let guestSessionId = '';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    if (authorization === 'Bearer guest') {
      req.authIdentity = {
        userId: guestSessionId,
        role: 'guest',
        deviceId: 'guest-device',
        familyId: 'guest-family',
        jti: 'guest-jti',
      };
    } else if (authorization === 'Bearer other-guest') {
      req.authIdentity = {
        userId: OTHER_GUEST_ID,
        role: 'guest',
        deviceId: 'other-device',
        familyId: 'other-family',
        jti: 'other-jti',
      };
    } else if (authorization === 'Bearer client') {
      req.authIdentity = {
        userId: CLIENT_ID,
        role: 'client',
        deviceId: 'client-device',
        familyId: 'client-family',
        jti: 'client-jti',
      };
    } else if (authorization === 'Bearer driver') {
      req.authIdentity = {
        userId: DRIVER_ID,
        role: 'driver',
        deviceId: 'driver-device',
        familyId: 'driver-family',
        jti: 'driver-jti',
      };
    }
    next();
  });
  app.use('/api/v1/accounts', createAccountsRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return {
    app,
    setGuestSessionId(id: string) {
      guestSessionId = id;
    },
  };
}

describe('accounts routes', () => {
  it('creates public guest sessions and limits session reads to owner or admin roles', async () => {
    const service = makeService();
    const { app, setGuestSessionId } = makeApp(service);
    const created = await request(app)
      .post('/api/v1/accounts/guest-sessions')
      .send({
        device_id: 'guest-device-1',
        phone_e164: '+254700000001',
        preferred_locale: 'sw-KE',
      });

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: 'ok',
      access_token: 'guest-access-token',
      guest_session: {
        device_id: 'guest-device-1',
        phone_e164: '+254700000001',
        preferred_locale: 'sw-KE',
      },
    });
    const guestSessionId = created.body.guest_session.guest_session_id as string;
    setGuestSessionId(guestSessionId);

    const ownerRead = await request(app)
      .get(`/api/v1/accounts/guest-sessions/${guestSessionId}`)
      .set('Authorization', 'Bearer guest');
    const otherOwnerRead = await request(app)
      .get(`/api/v1/accounts/guest-sessions/${guestSessionId}`)
      .set('Authorization', 'Bearer other-guest');

    expect(ownerRead.status).toBe(200);
    expect(ownerRead.body.guest_session.guest_session_id).toBe(guestSessionId);
    expect(otherOwnerRead.status).toBe(403);
  });

  it('converts a guest session idempotently for the authenticated client only', async () => {
    const service = makeService();
    const { app } = makeApp(service);
    const created = await request(app)
      .post('/api/v1/accounts/guest-sessions')
      .send({ device_id: 'guest-device-1' });
    const guestSessionId = created.body.guest_session.guest_session_id as string;

    const firstConversion = await request(app)
      .post(`/api/v1/accounts/guest-sessions/${guestSessionId}/convert`)
      .set('Authorization', 'Bearer client')
      .send({ client_id: CLIENT_ID });
    const repeatedConversion = await request(app)
      .post(`/api/v1/accounts/guest-sessions/${guestSessionId}/convert`)
      .set('Authorization', 'Bearer client')
      .send({ client_id: CLIENT_ID });
    const mismatchedClient = await request(app)
      .post(`/api/v1/accounts/guest-sessions/${guestSessionId}/convert`)
      .set('Authorization', 'Bearer client')
      .send({ client_id: DRIVER_ID });

    expect(firstConversion.status).toBe(200);
    expect(repeatedConversion.status).toBe(200);
    expect(firstConversion.body.guest_session.converted_client_id).toBe(CLIENT_ID);
    expect(mismatchedClient.status).toBe(403);
  });

  it('creates and updates client and driver profiles while rejecting guests', async () => {
    const service = makeService();
    const { app } = makeApp(service);

    const clientGet = await request(app)
      .get('/api/v1/accounts/profiles/me')
      .set('Authorization', 'Bearer client');
    const clientUpdate = await request(app)
      .put('/api/v1/accounts/profiles/me')
      .set('Authorization', 'Bearer client')
      .send({ preferred_locale: 'sw-KE', metadata_json: { source: 'app' } });
    const driverUpdate = await request(app)
      .put('/api/v1/accounts/profiles/me')
      .set('Authorization', 'Bearer driver')
      .send({ dialect_tag: 'sw-CD', verification_status: 'pending' });
    const guestGet = await request(app)
      .get('/api/v1/accounts/profiles/me')
      .set('Authorization', 'Bearer other-guest');
    const guestUpdate = await request(app)
      .put('/api/v1/accounts/profiles/me')
      .set('Authorization', 'Bearer other-guest')
      .send({ preferred_locale: 'fr-CD' });

    expect(clientGet.status).toBe(200);
    expect(clientGet.body.profile).toMatchObject({
      subject_id: CLIENT_ID,
      subject_role: 'client',
    });
    expect(clientUpdate.body.profile).toMatchObject({
      preferred_locale: 'sw-KE',
      metadata_json: { source: 'app' },
    });
    expect(driverUpdate.status).toBe(200);
    expect(driverUpdate.body.profile).toMatchObject({
      subject_id: DRIVER_ID,
      subject_role: 'driver',
      dialect_tag: 'sw-CD',
      verification_status: 'pending',
    });
    expect(guestGet.status).toBe(403);
    expect(guestUpdate.status).toBe(403);
  });

  it('validates public guest session fields and reports expired sessions', async () => {
    let currentTime = new Date('2026-12-01T09:00:00.000Z');
    const service = new GuestProfileService({
      store: new InMemoryGuestProfileStore(),
      authSessionService: {
        issueSession: jest.fn().mockResolvedValue({ accessToken: 'guest-access-token' }),
      },
      clock: () => currentTime,
    });
    const { app, setGuestSessionId } = makeApp(service);
    const invalid = await request(app)
      .post('/api/v1/accounts/guest-sessions')
      .send({ device_id: 'guest-device', phone_e164: 'not-e164' });
    const created = await request(app)
      .post('/api/v1/accounts/guest-sessions')
      .send({ device_id: 'guest-device' });
    const guestSessionId = created.body.guest_session.guest_session_id as string;
    setGuestSessionId(guestSessionId);
    currentTime = new Date(
      new Date(created.body.guest_session.expires_at).getTime() + 1,
    );
    const expired = await request(app)
      .get(`/api/v1/accounts/guest-sessions/${guestSessionId}`)
      .set('Authorization', 'Bearer guest');

    expect(invalid.status).toBe(400);
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('GUEST_SESSION_EXPIRED');
  });
});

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
import {
  AuthSessionError,
  type AuthSessionService,
} from '../../services/AuthSessionService';
import { corsMiddleware } from '../../middleware/cors';
import { createAccountsRouter } from '../accounts';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const OTHER_GUEST_ID = '123e4567-e89b-42d3-a456-426614174002';

function makeService(authSessionService?: {
  issueSession: jest.Mock;
}) {
  const store = new InMemoryGuestProfileStore();
  const service = new GuestProfileService({
    store,
    authSessionService: authSessionService ?? {
      issueSession: jest.fn().mockResolvedValue({
        accessToken: 'guest-access-token',
        refreshToken: 'guest-refresh-token',
        accessExpiresAt: Date.parse('2026-12-01T10:00:00.000Z'),
        refreshExpiresAt: Date.parse('2026-12-02T09:00:00.000Z'),
        identity: {
          userId: '123e4567-e89b-42d3-a456-426614174002',
          role: 'guest',
          deviceId: 'guest-device-1',
          familyId: 'guest-family',
          jti: 'guest-jti',
        },
      }),
    },
  });
  return service;
}

function makeApp(
  service: GuestProfileService,
  authSessionService?: Pick<
    AuthSessionService,
    'rotateRefreshToken' | 'revokeFamily'
  >,
) {
  let guestSessionId = '';
  const app = express();
  app.use(corsMiddleware());
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method === 'OPTIONS') {
      _res.status(401).end();
      return;
    }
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
  app.use(
    '/api/v1/accounts',
    createAccountsRouter({ service, authSessionService }),
  );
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
  it('handles Expo Web CORS preflight and guest-session requests', async () => {
    const previousAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS;
    delete process.env.CORS_ALLOWED_ORIGINS;

    try {
      const { app } = makeApp(makeService());
      const origin = 'http://localhost:8081';
      const expectCorsHeaders = (
        response: request.Response,
      ): void => {
        expect(response.headers['access-control-allow-origin']).toBe(origin);
        expect(response.headers['access-control-allow-methods']).toBe(
          'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        );
        expect(response.headers['access-control-allow-headers']).toBe(
          'Content-Type,Authorization,Idempotency-Key,X-Requested-With',
        );
      };

      const preflight = await request(app)
        .options('/api/v1/accounts/guest-sessions')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set(
          'Access-Control-Request-Headers',
          'content-type,authorization,idempotency-key',
        );
      expect(preflight.status).toBe(204);
      expectCorsHeaders(preflight);

      const created = await request(app)
        .post('/api/v1/accounts/guest-sessions')
        .set('Origin', origin)
        .send({ device_id: 'expo-web-device' });
      expect(created.status).toBe(201);
      expectCorsHeaders(created);
    } finally {
      if (previousAllowedOrigins === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = previousAllowedOrigins;
      }
    }
  });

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
      refresh_token: 'guest-refresh-token',
      refresh_expires_at: '2026-12-02T09:00:00.000Z',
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
        issueSession: jest.fn().mockResolvedValue({
          accessToken: 'guest-access-token',
          refreshToken: 'guest-refresh-token',
          accessExpiresAt: Date.parse('2026-12-01T10:00:00.000Z'),
          refreshExpiresAt: Date.parse('2026-12-02T09:00:00.000Z'),
          identity: {
            userId: '123e4567-e89b-42d3-a456-426614174002',
            role: 'guest',
            deviceId: 'guest-device',
            familyId: 'guest-family',
            jti: 'guest-jti',
          },
        }),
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

  it('rotates refresh tokens and returns a structured 401 for invalid, expired, or reused tokens', async () => {
    const rotatedSession = {
      accessToken: 'rotated-access-token',
      accessExpiresAt: Date.parse('2026-12-01T10:00:00.000Z'),
      refreshToken: 'rotated-refresh-token',
      refreshExpiresAt: Date.parse('2026-12-02T09:00:00.000Z'),
      identity: {
        userId: '123e4567-e89b-42d3-a456-426614174002',
        role: 'guest',
        deviceId: 'guest-device',
        familyId: 'guest-family',
        jti: 'rotated-jti',
      },
    };
    const authSessionService = {
      rotateRefreshToken: jest.fn(async (token: string) => {
        if (token === 'refresh-valid') return { session: rotatedSession };
        const code =
          token === 'refresh-expired'
            ? 'EXPIRED_TOKEN'
            : token === 'refresh-reused'
              ? 'REFRESH_REUSE'
              : 'INVALID_TOKEN';
        throw new AuthSessionError('Refresh token is not valid.', code);
      }),
      revokeFamily: jest.fn(async () => undefined),
    };
    const { app } = makeApp(makeService(), authSessionService);

    const rotated = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: 'refresh-valid' });
    const invalid = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: 'unknown' });
    const expired = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: 'refresh-expired' });
    const reused = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: 'refresh-reused' });

    expect(rotated.status).toBe(200);
    expect(rotated.body).toEqual({
      access_token: 'rotated-access-token',
      access_expires_at: '2026-12-01T10:00:00.000Z',
      refresh_token: 'rotated-refresh-token',
      refresh_expires_at: '2026-12-02T09:00:00.000Z',
      session: rotatedSession.identity,
    });
    expect(invalid.status).toBe(401);
    expect(invalid.body).toMatchObject({
      error: 'unauthorized',
      code: 'INVALID_TOKEN',
    });
    expect(expired.status).toBe(401);
    expect(expired.body).toMatchObject({
      error: 'unauthorized',
      code: 'EXPIRED_TOKEN',
    });
    expect(reused.status).toBe(401);
    expect(reused.body).toMatchObject({
      error: 'unauthorized',
      code: 'REFRESH_REUSE',
    });
  });

  it('rejects missing or empty refresh tokens with 422', async () => {
    const authSessionService = {
      rotateRefreshToken: jest.fn(),
      revokeFamily: jest.fn(),
    };
    const { app } = makeApp(makeService(), authSessionService);

    const missing = await request(app).post('/api/v1/accounts/sessions/refresh');
    const empty = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: '   ' });

    expect(missing.status).toBe(422);
    expect(missing.body).toMatchObject({
      error: 'validation_error',
      code: 'VALIDATION_ERROR',
    });
    expect(empty.status).toBe(422);
    expect(authSessionService.rotateRefreshToken).not.toHaveBeenCalled();
  });

  it('revokes the authenticated family on logout and rejects its subsequent refresh', async () => {
    let familyRevoked = false;
    const authSessionService = {
      rotateRefreshToken: jest.fn(async () => {
        if (familyRevoked) {
          throw new AuthSessionError(
            'Refresh-token family has been revoked.',
            'REFRESH_REUSE',
          );
        }
        return {
          session: {
            accessToken: 'rotated-access-token',
            accessExpiresAt: Date.parse('2026-12-01T10:00:00.000Z'),
            refreshToken: 'rotated-refresh-token',
            refreshExpiresAt: Date.parse('2026-12-02T09:00:00.000Z'),
            identity: {
              userId: '123e4567-e89b-42d3-a456-426614174002',
              role: 'guest',
              deviceId: 'guest-device',
              familyId: 'guest-family',
              jti: 'rotated-jti',
            },
          },
        };
      }),
      revokeFamily: jest.fn(async () => {
        familyRevoked = true;
      }),
    };
    const { app } = makeApp(makeService(), authSessionService);

    const logout = await request(app)
      .post('/api/v1/accounts/sessions/logout')
      .set('Authorization', 'Bearer guest');
    const refresh = await request(app)
      .post('/api/v1/accounts/sessions/refresh')
      .send({ refresh_token: 'refresh-valid' });
    const unauthenticatedLogout = await request(app)
      .post('/api/v1/accounts/sessions/logout');

    expect(logout.status).toBe(200);
    expect(logout.body).toEqual({ status: 'revoked' });
    expect(authSessionService.revokeFamily).toHaveBeenCalledWith('guest-family');
    expect(refresh.status).toBe(401);
    expect(refresh.body).toMatchObject({
      error: 'unauthorized',
      code: 'REFRESH_REUSE',
    });
    expect(unauthenticatedLogout.status).toBe(401);
  });
});

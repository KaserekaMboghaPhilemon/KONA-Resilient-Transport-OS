import jwt from 'jsonwebtoken';
import { authenticateBearer } from '../authenticateBearer';
import {
  AuthSessionError,
  type AuthIdentity,
  type AuthSessionService,
} from '../../services/AuthSessionService';

const identity: AuthIdentity = {
  userId: 'user-1',
  role: 'driver',
  deviceId: 'device-1',
  familyId: 'family-1',
  jti: 'jti-1',
};

async function invokeMiddleware(
  service: AuthSessionService,
  authorization?: string,
): Promise<{ status: number; body: unknown; identity?: AuthIdentity; nextCalled: boolean }> {
  const request = {
    header: (name: string) =>
      name.toLowerCase() === 'authorization' ? authorization : undefined,
  };
  const response = {
    locals: {} as Record<string, unknown>,
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  let nextCalled = false;

  const middleware = authenticateBearer({ authSessionService: service }) as unknown as (
    req: unknown,
    res: unknown,
    next: () => void,
  ) => Promise<void> | void;
  await middleware(
    request,
    response,
    () => {
      nextCalled = true;
    },
  );
  return {
    status: response.statusCode,
    body: response.body,
    identity: (request as { authIdentity?: AuthIdentity }).authIdentity,
    nextCalled,
  };
}

describe('authenticateBearer', () => {
  it('allows anonymous and existing health routes when Bearer is absent', async () => {
    const verifyAccessToken = jest.fn();
    const service = {
      verifyAccessToken,
    } as unknown as AuthSessionService;
    const result = await invokeMiddleware(service);

    expect(result.nextCalled).toBe(true);
    expect(result.status).toBe(200);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('attaches verified identity for a valid Bearer token', async () => {
    const verifyAccessToken = jest.fn().mockResolvedValue(identity);
    const service = {
      verifyAccessToken,
    } as unknown as AuthSessionService;

    const result = await invokeMiddleware(service, 'Bearer valid-token');

    expect(result.nextCalled).toBe(true);
    expect(result.identity).toEqual(identity);
    expect(verifyAccessToken).toHaveBeenCalledWith('valid-token');
  });

  it('accepts guest bearer identities while rejecting unknown roles', async () => {
    const guestIdentity = { ...identity, role: 'guest' };
    const guestResult = await invokeMiddleware(
      {
        verifyAccessToken: jest.fn().mockResolvedValue(guestIdentity),
      } as unknown as AuthSessionService,
      'Bearer guest-token',
    );
    const unknownRoleResult = await invokeMiddleware(
      {
        verifyAccessToken: jest
          .fn()
          .mockResolvedValue({ ...identity, role: 'unknown' }),
      } as unknown as AuthSessionService,
      'Bearer unknown-role-token',
    );

    expect(guestResult.nextCalled).toBe(true);
    expect(guestResult.identity?.role).toBe('guest');
    expect(unknownRoleResult.status).toBe(401);
    expect(unknownRoleResult.nextCalled).toBe(false);
  });

  it('fails closed on malformed Authorization headers', async () => {
    const service = {
      verifyAccessToken: jest.fn(),
    } as unknown as AuthSessionService;

    const result = await invokeMiddleware(service, 'Basic abc');

    expect(result.status).toBe(401);
    expect(result.body).toEqual({
      status: 'error',
      message: 'Invalid Authorization header.',
    });
    expect(result.nextCalled).toBe(false);
  });

  it('returns 401 for invalid, expired, and revoked tokens', async () => {
    for (const code of ['INVALID_TOKEN', 'EXPIRED_TOKEN', 'REVOKED_TOKEN'] as const) {
      const service = {
        verifyAccessToken: jest.fn().mockRejectedValue(
          new AuthSessionError('Credential failed.', code),
        ),
      } as unknown as AuthSessionService;

      const result = await invokeMiddleware(service, 'Bearer invalid-token');

      expect(result.status).toBe(401);
      expect(result.body).toMatchObject({ status: 'error' });
      expect(JSON.stringify(result.body)).not.toContain('invalid-token');
      expect(result.nextCalled).toBe(false);
    }
  });

  it('verifies a real JWT through AuthSessionService before attaching identity', async () => {
    const service = {
      verifyAccessToken: jest.fn().mockImplementation(async (token: string) => {
        const decoded = jwt.verify(token, 'middleware-test-secret', {
          algorithms: ['HS256'],
        }) as jwt.JwtPayload;
        return {
          userId: decoded.sub,
          role: decoded.role,
          deviceId: decoded.deviceId,
          familyId: decoded.familyId,
          jti: decoded.jti,
        };
      }),
    } as unknown as AuthSessionService;
    const token = jwt.sign(
      { role: 'admin', deviceId: 'device-1', familyId: 'family-1' },
      'middleware-test-secret',
      { subject: 'user-1', jwtid: 'jti-1', expiresIn: 60, algorithm: 'HS256' },
    );

    const result = await invokeMiddleware(service, `Bearer ${token}`);

    expect(result.nextCalled).toBe(true);
    expect(result.identity?.userId).toBe('user-1');
  });
});

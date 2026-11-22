import { authorizeRole } from '../authorizeRole';

function invoke(
  middleware: ReturnType<typeof authorizeRole>,
  authorization: string | undefined,
  authIdentity?: { userId: string; role: string; deviceId: string; familyId: string; jti: string },
) {
  const request = {
    header: (name: string) =>
      name.toLowerCase() === 'authorization' ? authorization : undefined,
    authIdentity,
  };
  const response = {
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
  middleware(request as never, response as never, () => {
    nextCalled = true;
  });
  return { response, nextCalled };
}

describe('authorizeRole', () => {
  const adminIdentity = {
    userId: 'admin-1',
    role: 'admin',
    deviceId: 'device-1',
    familyId: 'family-1',
    jti: 'jti-1',
  };

  it('allows an authenticated role in the permitted set', () => {
    const result = invoke(
      authorizeRole({ allowedRoles: ['admin'], allowLegacyWithoutBearer: true }),
      'Bearer token',
      adminIdentity,
    );
    expect(result.nextCalled).toBe(true);
  });

  it('returns 403 for an authenticated role outside the permitted set', () => {
    const result = invoke(
      authorizeRole({ allowedRoles: ['admin'] }),
      'Bearer token',
      { ...adminIdentity, role: 'driver' },
    );
    expect(result.response.statusCode).toBe(403);
    expect(result.response.body).toEqual({
      status: 'error',
      message: 'Insufficient role.',
    });
  });

  it('returns 401 for a missing identity', () => {
    const result = invoke(
      authorizeRole({ allowedRoles: ['admin'] }),
      'Bearer token',
    );
    expect(result.response.statusCode).toBe(401);
  });

  it('preserves explicit legacy secret compatibility without a Bearer header', () => {
    const result = invoke(
      authorizeRole({ allowedRoles: ['admin'], allowLegacyWithoutBearer: true }),
      undefined,
    );
    expect(result.nextCalled).toBe(true);
  });
});

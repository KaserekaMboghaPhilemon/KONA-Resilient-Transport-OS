import jwt from 'jsonwebtoken';
import {
  AuthSessionError,
  AuthSessionService,
  hashRefreshToken,
  type AuthSessionStore,
  type RevocationCache,
  type RotateResult,
} from '../AuthSessionService';

class MemoryAuthStore implements AuthSessionStore {
  private families = new Map<string, { revokedAt: Date | null }>();
  private tokens = new Map<string, {
    familyId: string;
    generation: number;
    userId: string;
    role: string;
    deviceId: string;
    consumedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  }>();
  private revokedAccessTokens = new Set<string>();

  async createSession(input: {
    familyId: string;
    userId: string;
    role: string;
    deviceId: string;
    tokenHash: string;
    familyExpiresAt: Date;
    tokenExpiresAt: Date;
  }): Promise<void> {
    this.families.set(input.familyId, { revokedAt: null });
    this.tokens.set(input.tokenHash, {
      familyId: input.familyId,
      generation: 1,
      userId: input.userId,
      role: input.role,
      deviceId: input.deviceId,
      consumedAt: null,
      revokedAt: null,
      expiresAt: input.tokenExpiresAt,
    });
  }

  async rotateRefreshToken(
    tokenHash: string,
    now: Date,
    nextTokenHash: string,
    nextExpiresAt: Date,
  ): Promise<RotateResult> {
    const token = this.tokens.get(tokenHash);
    if (!token) return { status: 'missing' };
    const family = this.families.get(token.familyId);
    if (
      family?.revokedAt ||
      token.consumedAt ||
      token.revokedAt
    ) {
      await this.revokeFamily(token.familyId, now);
      return { status: 'reused', familyId: token.familyId };
    }
    if (token.expiresAt.getTime() <= now.getTime()) {
      await this.revokeFamily(token.familyId, now);
      return { status: 'expired' };
    }

    token.consumedAt = now;
    this.tokens.set(tokenHash, token);
    this.tokens.set(nextTokenHash, {
      familyId: token.familyId,
      generation: token.generation + 1,
      userId: token.userId,
      role: token.role,
      deviceId: token.deviceId,
      consumedAt: null,
      revokedAt: null,
      expiresAt: nextExpiresAt,
    });
    return {
      status: 'active',
      row: {
        tokenHash,
        familyId: token.familyId,
        generation: token.generation,
        userId: token.userId,
        role: token.role,
        deviceId: token.deviceId,
        consumedAt: now,
        revokedAt: null,
        expiresAt: token.expiresAt,
        familyRevokedAt: null,
      },
    };
  }

  async isFamilyRevoked(familyId: string): Promise<boolean> {
    return Boolean(this.families.get(familyId)?.revokedAt);
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    this.families.set(familyId, { revokedAt: now });
    for (const token of this.tokens.values()) {
      if (token.familyId === familyId) token.revokedAt = now;
    }
  }

  async revokeAccessToken(jti: string, _familyId: string, _expiresAt: Date): Promise<void> {
    this.revokedAccessTokens.add(jti);
  }

  async isAccessTokenRevoked(jti: string): Promise<boolean> {
    return this.revokedAccessTokens.has(jti);
  }
}

class MemoryRevocationCache implements RevocationCache {
  private values = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async set(key: string, value: string, _ttlSeconds: number): Promise<void> {
    this.values.set(key, value);
  }
  async del(key: string): Promise<void> {
    this.values.delete(key);
  }
}

describe('AuthSessionService', () => {
  const secret = 'test-access-secret-that-is-long-enough';
  const fixedNow = new Date('2026-11-22T00:00:00.000Z');

  function createService() {
    return new AuthSessionService({
      accessSecret: secret,
      accessIssuer: 'kona-test',
      accessAudience: 'kona-api',
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 2592000,
      store: new MemoryAuthStore(),
      revocationCache: new MemoryRevocationCache(),
      clock: () => fixedNow,
    });
  }

  it('issues a signed access token and opaque refresh token', async () => {
    const service = createService();
    const issued = await service.issueSession({
      userId: 'user-1',
      role: 'driver',
      deviceId: 'device-1',
    });

    expect(issued.accessToken).toBeTruthy();
    expect(issued.refreshToken).toBeTruthy();
    expect(issued.refreshToken).not.toContain(issued.identity.familyId);
    expect(issued.identity).toMatchObject({
      userId: 'user-1',
      role: 'driver',
      deviceId: 'device-1',
    });
    expect(hashRefreshToken(issued.refreshToken)).toHaveLength(64);

    await expect(service.verifyAccessToken(issued.accessToken)).resolves.toMatchObject({
      userId: 'user-1',
      role: 'driver',
      deviceId: 'device-1',
      familyId: issued.identity.familyId,
    });
  });

  it('rotates refresh tokens once and issues a new generation', async () => {
    const service = createService();
    const first = await service.issueSession({
      userId: 'user-1',
      role: 'client',
      deviceId: 'device-1',
    });

    const rotated = await service.rotateRefreshToken(first.refreshToken);

    expect(rotated.session.refreshToken).not.toBe(first.refreshToken);
    expect(rotated.session.identity.familyId).toBe(first.identity.familyId);
    await expect(service.verifyAccessToken(rotated.session.accessToken)).resolves.toMatchObject({
      userId: 'user-1',
      role: 'client',
      deviceId: 'device-1',
    });
  });

  it('revokes the refresh family when a consumed token is reused', async () => {
    const service = createService();
    const first = await service.issueSession({
      userId: 'user-1',
      role: 'driver',
      deviceId: 'device-1',
    });
    await service.rotateRefreshToken(first.refreshToken);

    await expect(service.rotateRefreshToken(first.refreshToken)).rejects.toMatchObject({
      name: 'AuthSessionError',
      code: 'REFRESH_REUSE',
    });
  });

  it('rejects unknown refresh tokens', async () => {
    const service = createService();
    await expect(service.rotateRefreshToken('unknown-refresh-token')).rejects.toMatchObject({
      name: 'AuthSessionError',
      code: 'INVALID_TOKEN',
    });
  });

  it('rejects expired access tokens and malformed bearer JWTs', async () => {
    const service = createService();
    const expiredToken = jwt.sign(
      {
        role: 'driver',
        deviceId: 'device-1',
        familyId: '00000000-0000-4000-8000-000000000001',
      },
      secret,
      {
        subject: 'user-1',
        jwtid: 'expired-jti',
        issuer: 'kona-test',
        audience: 'kona-api',
        expiresIn: -1,
        algorithm: 'HS256',
      },
    );

    await expect(service.verifyAccessToken(expiredToken)).rejects.toMatchObject({
      code: 'EXPIRED_TOKEN',
    });
    await expect(service.verifyAccessToken('not-a-jwt')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('rejects revoked refresh families and access JTIs', async () => {
    const store = new MemoryAuthStore();
    const cache = new MemoryRevocationCache();
    const service = new AuthSessionService({
      accessSecret: secret,
      accessIssuer: 'kona-test',
      accessAudience: 'kona-api',
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 2592000,
      store,
      revocationCache: cache,
      clock: () => fixedNow,
    });
    const issued = await service.issueSession({
      userId: 'user-1',
      role: 'driver',
      deviceId: 'device-1',
    });

    await service.revokeAccessToken(issued.identity, new Date(fixedNow.getTime() + 900_000));
    await expect(service.verifyAccessToken(issued.accessToken)).rejects.toMatchObject({
      code: 'REVOKED_TOKEN',
    });

    await service.revokeFamily(issued.identity.familyId);
    await expect(service.verifyAccessToken(issued.accessToken)).rejects.toMatchObject({
      code: 'REVOKED_TOKEN',
    });
  });

  it('does not expose raw refresh tokens or secrets in errors', async () => {
    const service = createService();
    await expect(service.rotateRefreshToken('raw-secret-refresh-token')).rejects.toBeInstanceOf(
      AuthSessionError,
    );
    await expect(service.rotateRefreshToken('raw-secret-refresh-token')).rejects.not.toThrow(
      'raw-secret-refresh-token',
    );
  });
});

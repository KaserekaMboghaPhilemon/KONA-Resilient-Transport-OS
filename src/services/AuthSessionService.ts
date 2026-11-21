import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { Knex } from 'knex';
import Redis from 'ioredis';
import { knex } from '../database/knex';

export interface AuthIdentity {
  userId: string;
  role: string;
  deviceId: string;
  familyId: string;
  jti: string;
}

export interface IssueSessionInput {
  userId: string;
  role: string;
  deviceId: string;
  refreshTokenTtlSeconds?: number;
  accessTokenTtlSeconds?: number;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
  identity: AuthIdentity;
}

export interface RefreshSessionResult {
  session: IssuedSession;
}

export interface RefreshTokenRow {
  tokenHash: string;
  familyId: string;
  generation: number;
  userId: string;
  role: string;
  deviceId: string;
  consumedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
  familyRevokedAt: Date | null;
}

export type RotateResult =
  | { status: 'active'; row: RefreshTokenRow }
  | { status: 'missing' }
  | { status: 'expired' }
  | { status: 'reused'; familyId: string };

export interface AuthSessionStore {
  createSession(input: {
    familyId: string;
    userId: string;
    role: string;
    deviceId: string;
    tokenHash: string;
    familyExpiresAt: Date;
    tokenExpiresAt: Date;
  }): Promise<void>;
  rotateRefreshToken(
    tokenHash: string,
    now: Date,
    nextTokenHash: string,
    nextExpiresAt: Date,
  ): Promise<RotateResult>;
  isFamilyRevoked(familyId: string): Promise<boolean>;
  revokeFamily(familyId: string, now: Date): Promise<void>;
  revokeAccessToken(jti: string, familyId: string, expiresAt: Date): Promise<void>;
  isAccessTokenRevoked(jti: string): Promise<boolean>;
}

export interface RevocationCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export interface AuthSessionServiceOptions {
  accessSecret?: string;
  accessIssuer?: string;
  accessAudience?: string;
  accessTokenTtlSeconds?: number;
  refreshTokenTtlSeconds?: number;
  store?: AuthSessionStore;
  revocationCache?: RevocationCache | null;
  clock?: () => Date;
}

export class AuthSessionError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_TOKEN'
      | 'EXPIRED_TOKEN'
      | 'REVOKED_TOKEN'
      | 'REFRESH_REUSE'
      | 'NOT_CONFIGURED'
      | 'INVALID_INPUT',
  ) {
    super(message);
    this.name = 'AuthSessionError';
  }
}

export function hashRefreshToken(token: string): string {
  if (!token || typeof token !== 'string') {
    throw new AuthSessionError('A refresh token is required.', 'INVALID_INPUT');
  }
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function generateRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

class RedisRevocationCache implements RevocationCache {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      connectTimeout: 1_000,
      commandTimeout: 1_000,
      maxRetriesPerRequest: 1,
      retryStrategy: () => null,
    });
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.redis.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.set(key, value, 'EX', Math.max(1, ttlSeconds));
    } catch {
      // PostgreSQL remains the revocation authority.
    }
  }

  async del(_key: string): Promise<void> {
    // Deliberately unused: revocation entries are append-only until expiry.
  }
}

class KnexAuthSessionStore implements AuthSessionStore {
  constructor(private readonly db: Knex) {}

  async createSession(input: {
    familyId: string;
    userId: string;
    role: string;
    deviceId: string;
    tokenHash: string;
    familyExpiresAt: Date;
    tokenExpiresAt: Date;
  }): Promise<void> {
    await this.db.transaction(async (trx) => {
      await trx('auth_refresh_families').insert({
        family_id: input.familyId,
        user_id: input.userId,
        role: input.role,
        device_id: input.deviceId,
        revoked_at: null,
        created_at: trx.fn.now(),
        expires_at: input.familyExpiresAt,
      });
      await trx('auth_refresh_tokens').insert({
        token_hash: input.tokenHash,
        family_id: input.familyId,
        generation: 1,
        consumed_at: null,
        revoked_at: null,
        created_at: trx.fn.now(),
        expires_at: input.tokenExpiresAt,
      });
    });
  }

  async rotateRefreshToken(
    tokenHash: string,
    now: Date,
    nextTokenHash: string,
    nextExpiresAt: Date,
  ): Promise<RotateResult> {
    return this.db.transaction(async (trx) => {
      const row = await trx('auth_refresh_tokens')
        .join(
          'auth_refresh_families',
          'auth_refresh_families.family_id',
          'auth_refresh_tokens.family_id',
        )
        .where({ 'auth_refresh_tokens.token_hash': tokenHash })
        .select([
          'auth_refresh_tokens.token_hash',
          'auth_refresh_tokens.family_id',
          'auth_refresh_tokens.generation',
          'auth_refresh_tokens.consumed_at',
          'auth_refresh_tokens.revoked_at',
          'auth_refresh_tokens.expires_at',
          'auth_refresh_families.user_id',
          'auth_refresh_families.role',
          'auth_refresh_families.device_id',
          'auth_refresh_families.revoked_at as family_revoked_at',
        ])
        .forUpdate()
        .first<{
          token_hash: string;
          family_id: string;
          generation: number;
          consumed_at: Date | null;
          revoked_at: Date | null;
          expires_at: Date;
          user_id: string;
          role: string;
          device_id: string | null;
          family_revoked_at: Date | null;
        }>();

      if (!row) {
        return { status: 'missing' } as RotateResult;
      }

      if (row.family_revoked_at || row.consumed_at || row.revoked_at) {
        await this.revokeFamilyWithTransaction(trx, row.family_id, now);
        return { status: 'reused', familyId: row.family_id } as RotateResult;
      }

      const expiresAt = new Date(row.expires_at);
      if (expiresAt.getTime() <= now.getTime()) {
        await this.revokeFamilyWithTransaction(trx, row.family_id, now);
        return { status: 'expired' } as RotateResult;
      }

      await trx('auth_refresh_tokens')
        .where({ token_hash: tokenHash })
        .update({ consumed_at: now });

      await trx('auth_refresh_tokens').insert({
        token_hash: nextTokenHash,
        family_id: row.family_id,
        generation: Number(row.generation) + 1,
        consumed_at: null,
        revoked_at: null,
        created_at: now,
        expires_at: nextExpiresAt,
      });

      return {
        status: 'active',
        row: {
          tokenHash: row.token_hash,
          familyId: row.family_id,
          generation: Number(row.generation),
          userId: row.user_id,
          role: row.role,
          deviceId: row.device_id ?? '',
          consumedAt: row.consumed_at,
          revokedAt: row.revoked_at,
          expiresAt,
          familyRevokedAt: row.family_revoked_at,
        },
      } as RotateResult;
    });
  }

  async isFamilyRevoked(familyId: string): Promise<boolean> {
    const row = await this.db('auth_refresh_families')
      .where({ family_id: familyId })
      .first<{ revoked_at: Date | null }>('revoked_at');
    return Boolean(row?.revoked_at);
  }

  async revokeFamily(familyId: string, now: Date): Promise<void> {
    await this.db.transaction(async (trx) => {
      await this.revokeFamilyWithTransaction(trx, familyId, now);
    });
  }

  async revokeAccessToken(jti: string, familyId: string, expiresAt: Date): Promise<void> {
    await this.db('auth_revoked_access_tokens')
      .insert({ jti, family_id: familyId, revoked_at: this.db.fn.now(), expires_at: expiresAt })
      .onConflict('jti')
      .ignore();
  }

  async isAccessTokenRevoked(jti: string): Promise<boolean> {
    const row = await this.db('auth_revoked_access_tokens')
      .where({ jti })
      .andWhere('expires_at', '>', this.db.fn.now())
      .first('jti');
    return Boolean(row);
  }

  private async revokeFamilyWithTransaction(
    trx: Knex.Transaction,
    familyId: string,
    now: Date,
  ): Promise<void> {
    await trx('auth_refresh_families')
      .where({ family_id: familyId })
      .update({ revoked_at: now });
    await trx('auth_refresh_tokens')
      .where({ family_id: familyId })
      .update({ revoked_at: now });
  }
}

export class AuthSessionService {
  private readonly accessSecret: string;
  private readonly accessIssuer?: string;
  private readonly accessAudience?: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;
  private readonly store: AuthSessionStore;
  private readonly revocationCache: RevocationCache | null;
  private readonly clock: () => Date;

  constructor(options: AuthSessionServiceOptions = {}) {
    this.accessSecret =
      options.accessSecret?.trim() || process.env.KONA_JWT_ACCESS_SECRET?.trim() || '';
    if (!this.accessSecret) {
      throw new AuthSessionError(
        'JWT access secret is not configured.',
        'NOT_CONFIGURED',
      );
    }
    this.accessIssuer = options.accessIssuer?.trim() || process.env.KONA_JWT_ISSUER?.trim() || undefined;
    this.accessAudience =
      options.accessAudience?.trim() || process.env.KONA_JWT_AUDIENCE?.trim() || undefined;
    this.accessTtlSeconds =
      options.accessTokenTtlSeconds ?? Number(process.env.KONA_JWT_ACCESS_TTL_SECONDS ?? 900);
    this.refreshTtlSeconds =
      options.refreshTokenTtlSeconds ?? Number(process.env.KONA_REFRESH_TTL_SECONDS ?? 2592000);
    if (
      !Number.isInteger(this.accessTtlSeconds) ||
      this.accessTtlSeconds < 60 ||
      !Number.isInteger(this.refreshTtlSeconds) ||
      this.refreshTtlSeconds < 300
    ) {
      throw new AuthSessionError(
        'Configured JWT or refresh TTL is invalid.',
        'INVALID_INPUT',
      );
    }
    this.store = options.store ?? new KnexAuthSessionStore(knex);
    this.revocationCache = options.revocationCache === undefined
      ? this.createDefaultRevocationCache()
      : options.revocationCache;
    this.clock = options.clock ?? (() => new Date());
  }

  async issueSession(input: IssueSessionInput): Promise<IssuedSession> {
    const userId = input.userId?.trim();
    const role = input.role?.trim();
    const deviceId = input.deviceId?.trim();
    if (!userId || !role || !deviceId) {
      throw new AuthSessionError(
        'User, role, and device identity are required.',
        'INVALID_INPUT',
      );
    }

    const now = this.clock();
    const familyId = randomUUID();
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const refreshTtl = input.refreshTokenTtlSeconds ?? this.refreshTtlSeconds;
    const accessTtl = input.accessTokenTtlSeconds ?? this.accessTtlSeconds;
    if (
      !Number.isInteger(refreshTtl) ||
      refreshTtl < 300 ||
      !Number.isInteger(accessTtl) ||
      accessTtl < 60
    ) {
      throw new AuthSessionError('Session TTL is invalid.', 'INVALID_INPUT');
    }
    const refreshExpiresAt = new Date(now.getTime() + refreshTtl * 1000);

    await this.store.createSession({
      familyId,
      userId,
      role,
      deviceId,
      tokenHash: refreshTokenHash,
      familyExpiresAt: refreshExpiresAt,
      tokenExpiresAt: refreshExpiresAt,
    });

    return this.createIssuedSession(
      { userId, role, deviceId, familyId, jti: randomUUID() },
      refreshToken,
      refreshExpiresAt,
      accessTtl,
    );
  }

  async rotateRefreshToken(refreshToken: string): Promise<RefreshSessionResult> {
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const now = this.clock();
    const nextRefreshToken = generateRefreshToken();
    const nextRefreshTokenHash = hashRefreshToken(nextRefreshToken);
    const nextRefreshExpiresAt = new Date(now.getTime() + this.refreshTtlSeconds * 1000);
    const result = await this.store.rotateRefreshToken(
      refreshTokenHash,
      now,
      nextRefreshTokenHash,
      nextRefreshExpiresAt,
    );

    if (result.status === 'reused') {
      await this.revokeFamilyCache(result.familyId);
      throw new AuthSessionError(
        'Refresh-token reuse detected; the session family is revoked.',
        'REFRESH_REUSE',
      );
    }
    if (result.status === 'expired') {
      throw new AuthSessionError('Refresh token has expired.', 'EXPIRED_TOKEN');
    }
    if (result.status === 'missing') {
      throw new AuthSessionError('Refresh token is invalid or unknown.', 'INVALID_TOKEN');
    }

    const session = await this.createIssuedSession(
      {
        userId: result.row.userId,
        role: result.row.role,
        deviceId: result.row.deviceId,
        familyId: result.row.familyId,
        jti: randomUUID(),
      },
      nextRefreshToken,
      nextRefreshExpiresAt,
      this.accessTtlSeconds,
    );
    return { session };
  }

  async verifyAccessToken(token: string): Promise<AuthIdentity> {
    if (!token?.trim()) {
      throw new AuthSessionError('Access token is required.', 'INVALID_TOKEN');
    }

    let decoded: string | JwtPayload;
    try {
      decoded = jwt.verify(token, this.accessSecret, {
        ...(this.accessIssuer ? { issuer: this.accessIssuer } : {}),
        ...(this.accessAudience ? { audience: this.accessAudience } : {}),
        algorithms: ['HS256'],
      });
    } catch (error) {
      if (error instanceof jwt.TokenExpiredError) {
        throw new AuthSessionError('Access token has expired.', 'EXPIRED_TOKEN');
      }
      throw new AuthSessionError('Access token is invalid.', 'INVALID_TOKEN');
    }
    if (typeof decoded === 'string') {
      throw new AuthSessionError('Access token payload is invalid.', 'INVALID_TOKEN');
    }

    const payload = decoded as JwtPayload & {
      sub?: unknown;
      role?: unknown;
      deviceId?: unknown;
      familyId?: unknown;
      jti?: unknown;
    };
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.role !== 'string' ||
      typeof payload.deviceId !== 'string' ||
      typeof payload.familyId !== 'string' ||
      typeof payload.jti !== 'string'
    ) {
      throw new AuthSessionError('Access token identity is invalid.', 'INVALID_TOKEN');
    }

    const identity: AuthIdentity = {
      userId: payload.sub,
      role: payload.role,
      deviceId: payload.deviceId,
      familyId: payload.familyId,
      jti: payload.jti,
    };
    if (
      await this.isRevocationCached(`kona:auth:jti:${identity.jti}:revoked`) ||
      await this.isRevocationCached(`kona:auth:family:${identity.familyId}:revoked`)
    ) {
      throw new AuthSessionError('Access token is revoked.', 'REVOKED_TOKEN');
    }
    if (
      await this.store.isAccessTokenRevoked(identity.jti) ||
      await this.store.isFamilyRevoked(identity.familyId)
    ) {
      await this.revokeFamilyCache(identity.familyId);
      throw new AuthSessionError('Access token is revoked.', 'REVOKED_TOKEN');
    }

    return identity;
  }

  async revokeFamily(familyId: string): Promise<void> {
    const family = familyId?.trim();
    if (!family) {
      throw new AuthSessionError('A refresh family is required.', 'INVALID_INPUT');
    }
    await this.store.revokeFamily(family, this.clock());
    await this.revokeFamilyCache(family);
  }

  async revokeAccessToken(identity: AuthIdentity, expiresAt: Date): Promise<void> {
    await this.store.revokeAccessToken(identity.jti, identity.familyId, expiresAt);
    await this.revocationCache?.set(
      `kona:auth:jti:${identity.jti}:revoked`,
      '1',
      Math.max(1, Math.ceil((expiresAt.getTime() - this.clock().getTime()) / 1000)),
    );
  }

  private async createIssuedSession(
    identity: AuthIdentity,
    refreshToken: string,
    refreshExpiresAt: Date,
    accessTtlSeconds: number,
  ): Promise<IssuedSession> {
    const accessExpiresAt = new Date(this.clock().getTime() + accessTtlSeconds * 1000);
    const accessToken = jwt.sign(
      {
        role: identity.role,
        deviceId: identity.deviceId,
        familyId: identity.familyId,
      },
      this.accessSecret,
      {
        algorithm: 'HS256',
        subject: identity.userId,
        jwtid: identity.jti,
        expiresIn: accessTtlSeconds,
        ...(this.accessIssuer ? { issuer: this.accessIssuer } : {}),
        ...(this.accessAudience ? { audience: this.accessAudience } : {}),
      },
    );

    return {
      accessToken,
      refreshToken,
      accessExpiresAt: accessExpiresAt.getTime(),
      refreshExpiresAt: refreshExpiresAt.getTime(),
      identity,
    };
  }

  private createDefaultRevocationCache(): RevocationCache | null {
    const redisUrl = process.env.REDIS_URL?.trim();
    return redisUrl ? new RedisRevocationCache(redisUrl) : null;
  }

  private async isRevocationCached(key: string): Promise<boolean> {
    return Boolean(await this.revocationCache?.get(key));
  }

  private async revokeFamilyCache(familyId: string): Promise<void> {
    await this.revocationCache?.set(
      `kona:auth:family:${familyId}:revoked`,
      '1',
      Math.max(300, this.refreshTtlSeconds),
    );
  }
}

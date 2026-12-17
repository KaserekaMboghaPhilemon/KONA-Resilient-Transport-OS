import type { GuestSession, IssuedSession, KonaRole } from './types';
import { generateIdempotencyKey } from './idempotency';

export interface SecureStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class MemorySecureStorageAdapter implements SecureStorageAdapter {
  private readonly values = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async deleteItem(key: string): Promise<void> {
    this.values.delete(key);
  }
}

export class ExpoSecureStoreAdapter implements SecureStorageAdapter {
  async getItem(key: string): Promise<string | null> {
    const SecureStore = await import('expo-secure-store');
    return SecureStore.getItemAsync(key);
  }

  async setItem(key: string, value: string): Promise<void> {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.setItemAsync(key, value);
  }

  async deleteItem(key: string): Promise<void> {
    const SecureStore = await import('expo-secure-store');
    await SecureStore.deleteItemAsync(key);
  }
}

export interface SessionStoreRecord {
  accessToken: string;
  refreshToken?: string;
  accessExpiresAt: number;
  refreshExpiresAt?: number;
  identity: IssuedSession['identity'];
}

export interface SessionRenewalResult {
  accessToken: string;
  accessExpiresAt: number;
  refreshToken: string;
  refreshExpiresAt: number;
  identity: IssuedSession['identity'];
}

export type RefreshExecutor = (
  refreshToken: string,
) => Promise<SessionRenewalResult>;

export type LogoutExecutor = () => Promise<void>;

export class SessionManager {
  private static readonly SESSION_KEY = 'kona.session.v1';
  private static readonly DEVICE_KEY = 'kona.device.v1';
  private session: SessionStoreRecord | null = null;
  private onUnauthorized?: () => void | Promise<void>;
  private refreshExecutor?: RefreshExecutor;
  private logoutExecutor?: LogoutExecutor;
  private renewalPromise?: Promise<SessionStoreRecord>;

  constructor(
    private readonly secureStorage: SecureStorageAdapter =
      new MemorySecureStorageAdapter(),
  ) {}

  setUnauthorizedHandler(handler: () => void | Promise<void>): void {
    this.onUnauthorized = handler;
  }

  setRefreshExecutor(executor: RefreshExecutor): void {
    this.refreshExecutor = executor;
  }

  setLogoutExecutor(executor: LogoutExecutor): void {
    this.logoutExecutor = executor;
  }

  async restore(): Promise<SessionStoreRecord | null> {
    if (this.session) return this.session;
    const value = await this.secureStorage.getItem(
      SessionManager.SESSION_KEY,
    );
    if (!value) return null;
    const parsed = JSON.parse(value) as SessionStoreRecord;
    this.session = parsed;
    return parsed;
  }

  async persist(session: SessionStoreRecord): Promise<void> {
    assertSessionRole(session.identity.role);
    await this.secureStorage.setItem(
      SessionManager.SESSION_KEY,
      JSON.stringify(session),
    );
    this.session = session;
  }

  async getOrCreateDeviceId(): Promise<string> {
    const storedDeviceId = await this.secureStorage.getItem(
      SessionManager.DEVICE_KEY,
    );
    if (storedDeviceId) return storedDeviceId;
    const deviceId = generateIdempotencyKey();
    await this.secureStorage.setItem(SessionManager.DEVICE_KEY, deviceId);
    return deviceId;
  }

  async persistGuestSession(
    accessToken: string,
    guestSession: GuestSession,
    refreshToken?: string,
    refreshExpiresAt?: number,
  ): Promise<void> {
    const identity = readGuestIdentity(accessToken);
    if (
      identity.identity.userId !== guestSession.guest_session_id ||
      identity.identity.deviceId !== guestSession.device_id
    ) {
      throw new TypeError('Guest session identity does not match its access token.');
    }
    await this.persist({
      accessToken,
      accessExpiresAt: identity.accessExpiresAt,
      ...(refreshToken ? { refreshToken } : {}),
      ...(refreshExpiresAt ? { refreshExpiresAt } : {}),
      identity: identity.identity,
    });
  }

  async renewSession(): Promise<SessionStoreRecord> {
    if (this.renewalPromise) return this.renewalPromise;
    this.renewalPromise = this.performRenewal();
    try {
      return await this.renewalPromise;
    } finally {
      this.renewalPromise = undefined;
    }
  }

  private async performRenewal(): Promise<SessionStoreRecord> {
    const session = await this.restore();
    if (
      !session?.refreshToken ||
      !session.refreshExpiresAt ||
      session.refreshExpiresAt <= Date.now()
    ) {
      await this.handle401();
      throw new TypeError('No valid refresh token is available.');
    }
    if (!this.refreshExecutor) {
      await this.handle401();
      throw new TypeError('Session refresh is not configured.');
    }

    try {
      const renewed = await this.refreshExecutor(session.refreshToken);
      const persisted: SessionStoreRecord = {
        accessToken: renewed.accessToken,
        accessExpiresAt: renewed.accessExpiresAt,
        refreshToken: renewed.refreshToken,
        refreshExpiresAt: renewed.refreshExpiresAt,
        identity: renewed.identity,
      };
      await this.persist(persisted);
      return persisted;
    } catch (error) {
      await this.handle401();
      throw error;
    }
  }

  async logout(): Promise<void> {
    const session = await this.restore();
    if (session?.accessToken) {
      try {
        await this.logoutExecutor?.();
      } finally {
        await this.clear();
      }
      return;
    }
    await this.clear();
  }

  async clear(): Promise<void> {
    await this.secureStorage.deleteItem(SessionManager.SESSION_KEY);
    this.session = null;
  }

  async getAccessToken(): Promise<string | null> {
    const session = await this.restore();
    if (!session) return null;
    if (session.accessExpiresAt <= Date.now()) {
      await this.handleExpiry();
      return null;
    }
    return session.accessToken;
  }

  async getSession(): Promise<SessionStoreRecord | null> {
    return this.restore();
  }

  async handle401(): Promise<void> {
    const session = await this.restore();
    if (!session) {
      await this.onUnauthorized?.();
      return;
    }
    if (session.accessToken === '' && session.accessExpiresAt === 0) {
      return;
    }
    await this.secureStorage.setItem(
      SessionManager.SESSION_KEY,
      JSON.stringify({
        ...session,
        accessToken: '',
        accessExpiresAt: 0,
      }),
    );
    this.session = { ...session, accessToken: '', accessExpiresAt: 0 };
    await this.onUnauthorized?.();
  }

  async handleExpiry(): Promise<void> {
    await this.handle401();
  }

  isGuestSession(session: SessionStoreRecord | null): boolean {
    return session?.identity.role === 'guest';
  }
}

function readGuestIdentity(accessToken: string): {
  accessExpiresAt: number;
  identity: IssuedSession['identity'];
} {
  const payloadSegment = accessToken.split('.')[1];
  if (!payloadSegment || typeof globalThis.atob !== 'function') {
    throw new TypeError('Guest access token is malformed or cannot be decoded.');
  }
  const normalizedSegment = payloadSegment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(payloadSegment.length / 4) * 4, '=');
  let payload: unknown;
  try {
    payload = JSON.parse(globalThis.atob(normalizedSegment));
  } catch (error) {
    throw new TypeError(
      `Guest access token payload is invalid: ${error instanceof Error ? error.message : 'decode failed'}`,
    );
  }
  if (typeof payload !== 'object' || payload === null) {
    throw new TypeError('Guest access token payload is invalid.');
  }
  const claims = payload as Record<string, unknown>;
  if (
    claims.role !== 'guest' ||
    typeof claims.sub !== 'string' ||
    typeof claims.deviceId !== 'string' ||
    typeof claims.familyId !== 'string' ||
    typeof claims.jti !== 'string' ||
    typeof claims.exp !== 'number' ||
    !Number.isFinite(claims.exp)
  ) {
    throw new TypeError('Guest access token is missing required identity claims.');
  }
  return {
    accessExpiresAt: claims.exp * 1000,
    identity: {
      userId: claims.sub,
      role: 'guest',
      deviceId: claims.deviceId,
      familyId: claims.familyId,
      jti: claims.jti,
    },
  };
}

export function assertSessionRole(role: KonaRole): void {
  if (role === 'passenger' as KonaRole) {
    throw new TypeError(
      'Passenger guest role must be normalized to guest before persistence.',
    );
  }
  if (!['guest', 'client', 'driver', 'admin', 'operator'].includes(role)) {
    throw new TypeError('Session role is invalid.');
  }
}

export function normalizePassengerGuestRole(role: string): 'guest' | null {
  if (role === 'passenger' || role === 'guest') return 'guest';
  return null;
}

export function assertNoGuestElevation(
  sessionRole: string,
  requestedRole: string,
): void {
  const normalizedSession =
    sessionRole === 'passenger' || sessionRole === 'guest'
      ? 'guest'
      : sessionRole;
  if (normalizedSession === 'guest' && requestedRole !== 'guest' && requestedRole !== 'passenger') {
    throw new TypeError(
      'A passenger guest session cannot be elevated to an operational role.',
    );
  }
}

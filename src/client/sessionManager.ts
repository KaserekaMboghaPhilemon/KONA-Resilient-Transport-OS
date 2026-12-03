import type { IssuedSession, KonaRole } from './types';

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

export class SessionManager {
  private static readonly SESSION_KEY = 'kona.session.v1';
  private session: SessionStoreRecord | null = null;
  private onUnauthorized?: () => void | Promise<void>;

  constructor(
    private readonly secureStorage: SecureStorageAdapter =
      new MemorySecureStorageAdapter(),
  ) {}

  setUnauthorizedHandler(handler: () => void | Promise<void>): void {
    this.onUnauthorized = handler;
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

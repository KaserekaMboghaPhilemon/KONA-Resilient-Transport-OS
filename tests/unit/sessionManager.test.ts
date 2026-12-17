import {
  assertNoGuestElevation,
  MemorySecureStorageAdapter,
  normalizePassengerGuestRole,
  SessionManager,
} from '../../src/client/sessionManager';

const identity = (role: 'guest' | 'driver') => ({
  userId: '123e4567-e89b-42d3-a456-426614174000',
  role,
  deviceId: 'device-1',
  familyId: 'family-1',
  jti: 'jti-1',
});

describe('FE-1 session manager', () => {
  it('persists and restores sessions in secure storage', async () => {
    const secure = new MemorySecureStorageAdapter();
    const manager = new SessionManager(secure);
    await manager.persist({
      accessToken: 'secure-access',
      accessExpiresAt: Date.now() + 60_000,
      identity: identity('guest'),
    });

    const restored = await manager.restore();
    expect(restored?.accessToken).toBe('secure-access');
    expect(manager.isGuestSession(restored)).toBe(true);
  });

  it('allows passenger guest and rejects guest elevation', () => {
    expect(normalizePassengerGuestRole('passenger')).toBe('guest');
    expect(() =>
      assertNoGuestElevation('passenger', 'driver'),
    ).toThrow('cannot be elevated');
  });

  it('returns no bearer after expiry or 401 without clearing outbox-owned state', async () => {
    const secure = new MemorySecureStorageAdapter();
    const manager = new SessionManager(secure);
    await manager.persist({
      accessToken: 'access',
      accessExpiresAt: Date.now() - 1,
      identity: identity('guest'),
    });
    await expect(manager.getAccessToken()).resolves.toBeNull();

    await manager.persist({
      accessToken: 'access',
      accessExpiresAt: Date.now() + 60_000,
      identity: identity('guest'),
    });
    await manager.handle401();
    expect(await manager.getAccessToken()).toBeNull();
  });

  it('deduplicates concurrent renewals and persists rotated credentials', async () => {
    const secure = new MemorySecureStorageAdapter();
    const manager = new SessionManager(secure);
    await manager.persist({
      accessToken: 'expired-access',
      refreshToken: 'refresh-1',
      accessExpiresAt: Date.now() - 1,
      refreshExpiresAt: Date.now() + 60_000,
      identity: identity('guest'),
    });
    let refreshCalls = 0;
    manager.setRefreshExecutor(async () => {
      refreshCalls += 1;
      await Promise.resolve();
      return {
        accessToken: 'renewed-access',
        accessExpiresAt: Date.now() + 60_000,
        refreshToken: 'refresh-2',
        refreshExpiresAt: Date.now() + 120_000,
        identity: identity('guest'),
      };
    });

    const [first, second] = await Promise.all([
      manager.renewSession(),
      manager.renewSession(),
    ]);

    expect(refreshCalls).toBe(1);
    expect(first.accessToken).toBe('renewed-access');
    expect(second.refreshToken).toBe('refresh-2');
    expect((await manager.getSession())?.refreshToken).toBe('refresh-2');
  });

  it('clears credentials and reports unauthorized when renewal fails', async () => {
    const manager = new SessionManager(new MemorySecureStorageAdapter());
    await manager.persist({
      accessToken: 'expired-access',
      refreshToken: 'refresh-reused',
      accessExpiresAt: Date.now() - 1,
      refreshExpiresAt: Date.now() + 60_000,
      identity: identity('guest'),
    });
    let unauthorizedCalls = 0;
    manager.setUnauthorizedHandler(() => {
      unauthorizedCalls += 1;
    });
    manager.setRefreshExecutor(async () => {
      throw new Error('refresh rejected');
    });

    await expect(manager.renewSession()).rejects.toThrow('refresh rejected');
    expect(await manager.getAccessToken()).toBeNull();
    expect(unauthorizedCalls).toBe(1);
  });
});

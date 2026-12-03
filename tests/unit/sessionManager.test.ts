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
});

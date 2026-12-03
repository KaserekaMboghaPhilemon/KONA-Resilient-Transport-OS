import {
  MemorySecureStorageAdapter,
  SessionManager,
} from '../../src/client/sessionManager';

describe('FE-1 session persistence integration', () => {
  it('preserves a passenger guest session across restore and 401 pause', async () => {
    const secure = new MemorySecureStorageAdapter();
    const manager = new SessionManager(secure);
    await manager.persist({
      accessToken: 'guest-access',
      refreshToken: 'guest-refresh',
      accessExpiresAt: Date.now() + 60_000,
      refreshExpiresAt: Date.now() + 120_000,
      identity: {
        userId: '123e4567-e89b-42d3-a456-426614174000',
        role: 'guest',
        deviceId: 'device-1',
        familyId: 'family-1',
        jti: 'jti-1',
      },
    });

    const restored = await new SessionManager(secure).restore();
    expect(restored?.identity.role).toBe('guest');
    expect(restored?.refreshToken).toBe('guest-refresh');

    await manager.handle401();
    expect(await manager.getAccessToken()).toBeNull();
    expect((await secure.getItem('kona.session.v1'))).toContain('guest');
  });
});

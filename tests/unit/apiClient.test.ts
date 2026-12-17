import { ApiClient, type HttpTransportResponse } from '../../src/client/apiClient';
import {
  badRequestResponse,
  okResponse,
  serverErrorResponse,
  unauthorizedResponse,
} from '../fixtures/apiResponses';
import { SessionManager, MemorySecureStorageAdapter } from '../../src/client/sessionManager';

describe('FE-1 API client', () => {
  it('handles 200, 400, 500, and network responses', async () => {
    let result: HttpTransportResponse = okResponse();
    const client = new ApiClient({
      baseUrl: 'https://api.test',
      transport: async () => result,
    });
    await expect(client.get('/api/v1/i18n/languages')).resolves.toEqual({
      status: 'ok',
    });

    result = badRequestResponse();
    await expect(client.get('/api/v1/i18n/languages')).rejects.toMatchObject({
      normalized: { error: { status: 400 }, retryable: false },
    });

    result = serverErrorResponse();
    await expect(client.get('/api/v1/i18n/languages')).rejects.toMatchObject({
      normalized: { retryable: true },
    });

    const networkClient = new ApiClient({
      baseUrl: 'https://api.test',
      transport: async () => {
        throw { name: 'NetworkError' };
      },
    });
    await expect(networkClient.get('/api/v1/i18n/languages')).rejects.toMatchObject({
      normalized: { retryable: true },
    });
  });

  it('attaches bearer and reused Idempotency-Key headers to mutations', async () => {
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'access-token',
      accessExpiresAt: Date.now() + 60_000,
      identity: {
        userId: '123e4567-e89b-42d3-a456-426614174000',
        role: 'guest',
        deviceId: 'device-1',
        familyId: 'family-1',
        jti: 'jti-1',
      },
    });
    const calls: RequestInit[] = [];
    const client = new ApiClient({
      baseUrl: 'https://api.test',
      sessionManager,
      transport: async (_url, init) => {
        calls.push(init);
        return okResponse();
      },
    });
    await client.post('/api/v1/accounts/organizations/tokens/reserve', {
      order_id: '123e4567-e89b-42d3-a456-426614174001',
    });
    await client.post('/api/v1/accounts/organizations/tokens/reserve', {
      order_id: '123e4567-e89b-42d3-a456-426614174001',
    });
    const firstHeaders = calls[0].headers as Record<string, string>;
    const secondHeaders = calls[1].headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBe('Bearer access-token');
    expect(firstHeaders['Idempotency-Key']).toBeTruthy();
    expect(firstHeaders['Idempotency-Key']).toBe(
      secondHeaders['Idempotency-Key'],
    );
  });

  it('handles 401 through session manager without throwing an exception-shaped success', async () => {
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'expired',
      accessExpiresAt: Date.now() + 60_000,
      identity: {
        userId: '123e4567-e89b-42d3-a456-426614174000',
        role: 'client',
        deviceId: 'device-1',
        familyId: 'family-1',
        jti: 'jti-1',
      },
    });
    let unauthorizedHandled = false;
    sessionManager.setUnauthorizedHandler(() => {
      unauthorizedHandled = true;
    });
    const client = new ApiClient({
      baseUrl: 'https://api.test',
      sessionManager,
      transport: async () => unauthorizedResponse(),
    });
    await expect(client.get('/api/v1/accounts/profiles/me')).rejects.toMatchObject({
      normalized: { error: { status: 401 } },
    });
    expect(unauthorizedHandled).toBe(true);
  });

  it('single-flights concurrent 401 renewals and retries once with preserved idempotency keys', async () => {
    const sessionManager = new SessionManager(new MemorySecureStorageAdapter());
    await sessionManager.persist({
      accessToken: 'expired-access',
      refreshToken: 'refresh-1',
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
    let refreshCalls = 0;
    sessionManager.setRefreshExecutor(async () => {
      refreshCalls += 1;
      await Promise.resolve();
      return {
        accessToken: 'renewed-access',
        accessExpiresAt: Date.now() + 60_000,
        refreshToken: 'refresh-2',
        refreshExpiresAt: Date.now() + 120_000,
        identity: {
          userId: '123e4567-e89b-42d3-a456-426614174000',
          role: 'guest',
          deviceId: 'device-1',
          familyId: 'family-1',
          jti: 'jti-2',
        },
      };
    });
    const calls: Array<{ url: string; headers: Record<string, string>; attempt: number }> = [];
    const attempts = new Map<string, number>();
    const client = new ApiClient({
      baseUrl: 'https://api.test',
      sessionManager,
      transport: async (url, init) => {
        const headers = init.headers as Record<string, string>;
        const key = headers['Idempotency-Key'] ?? url;
        const attempt = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, attempt);
        calls.push({ url, headers: { ...headers }, attempt });
        if (attempt === 1) return unauthorizedResponse();
        return okResponse();
      },
    });

    const firstKey = '123e4567-e89b-42d3-a456-426614174100';
    const secondKey = '123e4567-e89b-42d3-a456-426614174101';
    await Promise.all([
      client.post('/api/v1/passenger/orders', { name: 'first' }, { idempotencyKey: firstKey }),
      client.post('/api/v1/passenger/orders', { name: 'second' }, { idempotencyKey: secondKey }),
    ]);

    expect(refreshCalls).toBe(1);
    expect(calls).toHaveLength(4);
    for (const key of [firstKey, secondKey]) {
      const keyCalls = calls.filter((call) => call.headers['Idempotency-Key'] === key);
      expect(keyCalls).toHaveLength(2);
      expect(keyCalls[0].headers.Authorization).toBe('Bearer expired-access');
      expect(keyCalls[1].headers.Authorization).toBe('Bearer renewed-access');
    }
  });
});

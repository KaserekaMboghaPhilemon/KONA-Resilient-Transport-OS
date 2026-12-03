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
});

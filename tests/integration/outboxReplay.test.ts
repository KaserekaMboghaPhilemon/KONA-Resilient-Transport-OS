import { OfflineStore } from '../../src/client/offlineStore';
import { MemoryOfflineStorageAdapter } from '../../src/storage/memory/memoryAdapter';

describe('FE-1 outbox replay integration', () => {
  it('deduplicates queued mutations and reuses idempotency on retry', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    const store = new OfflineStore({
      storage,
      baseBackoffMs: 10,
      jitter: () => 1,
      apiClient: {
        post: async () => ({ status: 'ok' }),
        put: async () => ({ status: 'ok' }),
        patch: async () => ({ status: 'ok' }),
        delete: async () => ({ status: 'ok' }),
      },
    });
    const first = await store.enqueue({
      method: 'POST',
      url: '/api/v1/sync/action',
      body: { idempotency_key: 'stable-key', action_type: 'CREATE_TRIP' },
      idempotencyKey: 'stable-key-aaaaaaaaaaaaaaaaaaaaaaaa',
    });
    const replay = await store.enqueue({
      method: 'POST',
      url: '/api/v1/sync/action',
      body: { idempotency_key: 'stable-key', action_type: 'CREATE_TRIP' },
      idempotencyKey: 'stable-key-aaaaaaaaaaaaaaaaaaaaaaaa',
    });
    expect(replay.sequence).toBe(first.sequence);
    await store.process();
    expect((await storage.getOutbox(first.idempotency_key))?.state).toBe('synced');
  });

  it('retains replay position after 401 and then resumes after reauth', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    let authenticated = false;
    const store = new OfflineStore({
      storage,
      apiClient: {
        post: async () => {
          if (!authenticated) {
            throw {
              normalized: {
                error: { code: 'AUTHENTICATION_REQUIRED', message: '401', status: 401 },
                retryable: false,
                originalError: new Error('401'),
              },
            };
          }
          return { status: 'ok' };
        },
        put: async () => ({ status: 'ok' }),
        patch: async () => ({ status: 'ok' }),
        delete: async () => ({ status: 'ok' }),
      },
    });
    const queued = await store.enqueue({
      method: 'POST',
      url: '/api/v1/sync/action',
      body: { action_type: 'CREATE_TRIP' },
      idempotencyKey: 'reauth-key-bbbbbbbbbbbbbbbbbbbbbb',
    });
    await store.process();
    expect((await storage.getOutbox(queued.idempotency_key))?.state).toBe('retrying');

    authenticated = true;
    await store.process();
    expect((await storage.getOutbox(queued.idempotency_key))?.state).toBe('synced');
  });

  it('pauses on 401 and automatically resumes FIFO replay after renewal', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    let renewalCalls = 0;
    let authenticated = false;
    const store = new OfflineStore({
      storage,
      sessionManager: {
        renewSession: async () => {
          renewalCalls += 1;
          authenticated = true;
          return {
            accessToken: 'renewed',
            refreshToken: 'refresh-2',
            accessExpiresAt: Date.now() + 60_000,
            refreshExpiresAt: Date.now() + 120_000,
            identity: {
              userId: '123e4567-e89b-42d3-a456-426614174000',
              role: 'guest',
              deviceId: 'device-1',
              familyId: 'family-1',
              jti: 'jti-2',
            },
          };
        },
      },
      apiClient: {
        post: async () => {
          if (!authenticated) {
            throw {
              normalized: {
                error: { code: 'AUTHENTICATION_REQUIRED', message: '401', status: 401 },
                retryable: false,
                originalError: new Error('401'),
              },
            };
          }
          return { status: 'ok' };
        },
        put: async () => ({ status: 'ok' }),
        patch: async () => ({ status: 'ok' }),
        delete: async () => ({ status: 'ok' }),
      },
    });
    const queued = await store.enqueue({
      method: 'POST',
      url: '/api/v1/sync/action',
      body: { action_type: 'CREATE_TRIP' },
      idempotencyKey: 'renewal-key-cccccccccccccccccccccccc',
    });

    await store.process();

    expect(renewalCalls).toBe(1);
    expect((await storage.getOutbox(queued.idempotency_key))?.state).toBe('synced');
  });
});

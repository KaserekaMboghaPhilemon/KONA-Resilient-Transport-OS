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
});

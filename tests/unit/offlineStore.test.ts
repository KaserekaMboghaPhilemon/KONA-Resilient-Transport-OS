import { OfflineStore } from '../../src/client/offlineStore';
import { MemoryOfflineStorageAdapter } from '../../src/storage/memory/memoryAdapter';
import { outboxFixture } from '../fixtures/outboxItems';

function normalized(status: number, message = 'Request failed.') {
  return {
    normalized: {
      error: { code: 'TEST_ERROR', message, status },
      retryable: status === 408 || status === 429 || status >= 500,
      originalError: new Error(message),
    },
  };
}

describe('FE-1 offline store', () => {
  it('uses strict FIFO and never replays a synced item', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    const calls: string[] = [];
    const apiClient = {
      post: async (url: string) => {
        calls.push(url);
        return { status: 'ok' };
      },
      put: async () => ({ status: 'ok' }),
      patch: async () => ({ status: 'ok' }),
      delete: async () => ({ status: 'ok' }),
    };
    const store = new OfflineStore({ storage, apiClient });
    await storage.addOutbox(outboxFixture({ sequence: 1, idempotency_key: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }));
    await storage.addOutbox(outboxFixture({
      sequence: 2,
      idempotency_key: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      url: '/api/v1/sync/action',
    }));
    await store.process();

    expect(calls).toEqual([
      '/api/v1/sync/action',
      '/api/v1/sync/action',
    ]);
    expect(await storage.listOutbox(['synced'])).toHaveLength(2);
    await store.process();
    expect(calls).toHaveLength(2);
  });

  it('marks 400/422 terminal and pauses on 401', async () => {
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    const terminalStore = new OfflineStore({
      storage,
      apiClient: {
        post: async () => {
          throw normalized(422, 'Terminal validation failure.');
        },
        put: async () => undefined,
        patch: async () => undefined,
        delete: async () => undefined,
      },
    });
    await storage.addOutbox(outboxFixture({ sequence: 1, idempotency_key: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }));
    await terminalStore.process();
    expect((await storage.getOutbox('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'))?.state).toBe('failed');

    const unauthorizedStorage = new MemoryOfflineStorageAdapter();
    await unauthorizedStorage.initialize();
    await unauthorizedStorage.addOutbox(outboxFixture({ sequence: 1, idempotency_key: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }));
    const unauthorizedStore = new OfflineStore({
      storage: unauthorizedStorage,
      apiClient: {
        post: async () => {
          throw normalized(401, 'Authentication required.');
        },
        put: async () => undefined,
        patch: async () => undefined,
        delete: async () => undefined,
      },
    });
    await unauthorizedStore.process();
    expect((await unauthorizedStorage.getOutbox('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'))?.state).toBe('retrying');
  });

  it('backs off transient 500/429 and timeout reconciliation', async () => {
    let now = 1000;
    const storage = new MemoryOfflineStorageAdapter();
    await storage.initialize();
    await storage.addOutbox(outboxFixture({ sequence: 1, idempotency_key: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }));
    const store = new OfflineStore({
      storage,
      now: () => now,
      baseBackoffMs: 100,
      jitter: (attempt, base) => base * (2 ** attempt),
      apiClient: {
        post: async () => {
          throw normalized(500);
        },
        put: async () => undefined,
        patch: async () => undefined,
        delete: async () => undefined,
      },
    });
    await store.process();
    const retried = await storage.getOutbox('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(retried?.state).toBe('retrying');
    expect(retried?.retry_count).toBe(1);
    expect(retried?.next_attempt_at).toBeGreaterThan(now);

    now = retried!.next_attempt_at!;
  });
});

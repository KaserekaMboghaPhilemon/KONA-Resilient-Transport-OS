import type { OutboxRecord } from '../../src/storage/storeTypes';

export function outboxFixture(
  overrides: Partial<OutboxRecord> = {},
): OutboxRecord {
  return {
    sequence: 1,
    idempotency_key: 'k1'.padEnd(32, 'a'),
    method: 'POST',
    url: '/api/v1/sync/action',
    body: { idempotency_key: 'k1', action_type: 'CREATE_TRIP', payload: {} },
    state: 'pending',
    retry_count: 0,
    created_at: 1000,
    updated_at: 1000,
    next_attempt_at: null,
    last_error: null,
    ...overrides,
  };
}

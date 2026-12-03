import {
  derivePayloadIdempotencyKey,
  reuseOrCreateIdempotencyKey,
  validateIdempotencyKey,
} from '../../src/client/idempotency';

describe('FE-1 idempotency', () => {
  it('derives canonical keys and validates keys', async () => {
    const one = await derivePayloadIdempotencyKey(
      'scope',
      'POST:/action',
      { b: 2, a: 1 },
    );
    const two = await derivePayloadIdempotencyKey(
      'scope',
      'POST:/action',
      { a: 1, b: 2 },
    );
    expect(one).toBe(two);
    expect(validateIdempotencyKey(one)).toBe(one);
  });

  it('reuses an explicit persisted key for retries', async () => {
    const values = new Map<string, string>();
    const persistence = {
      get: async (key: string) => values.get(key) ?? null,
      set: async (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const first = await reuseOrCreateIdempotencyKey({
      scope: 'https://api.test',
      operation: 'POST:/api/v1/payments/checkout/stk',
      payload: { amount_minor: 100 },
      persistence,
    });
    const retry = await reuseOrCreateIdempotencyKey({
      scope: 'https://api.test',
      operation: 'POST:/api/v1/payments/checkout/stk',
      payload: { amount_minor: 100 },
      persistence,
    });
    expect(retry).toBe(first);
  });
});

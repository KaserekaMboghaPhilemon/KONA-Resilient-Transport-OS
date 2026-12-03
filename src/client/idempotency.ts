export interface IdempotencyPersistence {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface ReuseIdempotencyOptions {
  scope: string;
  operation: string;
  payload: unknown;
  persistence: IdempotencyPersistence;
}

const KEY_PATTERN = /^[A-Za-z0-9._~-]{16,128}$/;

export function validateIdempotencyKey(key: unknown): string {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    throw new TypeError(
      'Idempotency-Key must be a 16-128 character URL-safe string.',
    );
  }
  return key;
}

export function generateIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.getRandomValues) {
    throw new Error(
      '[KONA] Cryptographically strong random values are unavailable.',
    );
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(32));
  return toHex(bytes);
}

export async function derivePayloadIdempotencyKey(
  scope: string,
  operation: string,
  payload: unknown,
): Promise<string> {
  const canonicalPayload = canonicalSerialize(payload);
  const canonical = `${scope}:${operation}:${canonicalPayload}`;
  const bytes = new TextEncoder().encode(canonical);
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error('[KONA] Cryptographic digest support is unavailable.');
  }
  const digest = await cryptoApi.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(digest));
}

export async function reuseOrCreateIdempotencyKey(
  options: ReuseIdempotencyOptions,
): Promise<string> {
  const payloadKey = await derivePayloadIdempotencyKey(
    options.scope,
    options.operation,
    options.payload,
  );
  const persistenceKey = `kona:idempotency:${options.scope}:${options.operation}:${payloadKey}`;
  const existing = await options.persistence.get(persistenceKey);
  if (existing) {
    return validateIdempotencyKey(existing);
  }

  const created = generateIdempotencyKey();
  await options.persistence.set(persistenceKey, created);
  return created;
}

export function canonicalSerialize(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalSerialize(record[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

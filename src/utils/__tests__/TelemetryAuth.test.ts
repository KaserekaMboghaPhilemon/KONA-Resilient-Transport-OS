import {
  canonicalRequestPayload,
  isRequestTimestampValid,
  REQUEST_CLOCK_SKEW_MS,
  telemetrySignaturePayload,
} from '../TelemetryAuth';

describe('canonical request authentication', () => {
  const now = 1_750_000_000_000;

  it('accepts the inclusive past and future clock-skew boundaries', () => {
    expect(isRequestTimestampValid(now - REQUEST_CLOCK_SKEW_MS, now)).toBe(true);
    expect(isRequestTimestampValid(now + REQUEST_CLOCK_SKEW_MS, now)).toBe(true);
    expect(isRequestTimestampValid(now - REQUEST_CLOCK_SKEW_MS - 1, now)).toBe(false);
    expect(isRequestTimestampValid(now + REQUEST_CLOCK_SKEW_MS + 1, now)).toBe(false);
  });

  it.each([undefined, null, '', 'not-a-time', '1.5', Number.MAX_SAFE_INTEGER + 1])(
    'rejects malformed or missing timestamps: %p',
    (timestamp) => {
      expect(isRequestTimestampValid(timestamp, now)).toBe(false);
    },
  );

  it('binds the timestamp, method, path, and payload into the canonical signature input', () => {
    const canonical = canonicalRequestPayload(now, 'post', '/api/v1/test', 'body');
    expect(canonical).toBe(`kona-request-v1\n${now}\nPOST\n/api/v1/test\nbody`);
    expect(canonicalRequestPayload(now, 'POST', '/api/v1/test', 'changed')).not.toBe(canonical);
    expect(canonicalRequestPayload(now, 'POST', '/api/v1/other', 'body')).not.toBe(canonical);
    expect(canonicalRequestPayload(now + 1, 'POST', '/api/v1/test', 'body')).not.toBe(canonical);
    expect(() => canonicalRequestPayload(now, 'POST\nGET', '/test', 'body')).toThrow(
      'Invalid canonical request fields.',
    );
  });

  it('preserves the legacy telemetry signing payload and uses canonical v1 only when timestamped', () => {
    const body = {
      trip_id: 'trip',
      point_count: 2,
      idempotency_key: 'key',
      payload_b45: 'encoded',
    };
    expect(telemetrySignaturePayload(body)).toBe('trip\n2\nkey\nencoded');
    expect(telemetrySignaturePayload({ ...body, request_timestamp: now })).toBe(
      `kona-request-v1\n${now}\nPOST\n/api/v1/telemetry/batch\ntrip\n2\nkey\nencoded`,
    );
  });

  it('binds optional accuracy metadata without changing legacy payload signatures', () => {
    const body = {
      trip_id: 'trip',
      point_count: 2,
      idempotency_key: 'key',
      payload_b45: 'encoded',
      accuracy_meters: [4.5, null],
    };

    expect(telemetrySignaturePayload(body)).toBe(
      'trip\n2\nkey\nencoded\naccuracy-v1\n[4.5,null]',
    );
    expect(
      telemetrySignaturePayload({
        ...body,
        accuracy_meters: [5, null],
      }),
    ).not.toBe(telemetrySignaturePayload(body));
  });
});
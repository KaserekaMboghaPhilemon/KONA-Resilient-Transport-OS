export interface TelemetryBatchBody {
  trip_id: string;
  payload_b45: string;
  point_count: number;
  idempotency_key: string;
  accuracy_meters?: Array<number | null>;
  request_timestamp?: number;
}

export const REQUEST_CLOCK_SKEW_MS = 300_000;

export function isRequestTimestampValid(
  value: unknown,
  now = Date.now(),
): value is number | string {
  const timestamp =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : Number.NaN;
  return (
    Number.isSafeInteger(timestamp) &&
    Number.isFinite(now) &&
    timestamp >= now - REQUEST_CLOCK_SKEW_MS &&
    timestamp <= now + REQUEST_CLOCK_SKEW_MS
  );
}

export function canonicalRequestPayload(
  timestamp: number | string,
  method: string,
  path: string,
  payload: string,
): string {
  const normalizedTimestamp = String(timestamp);
  const normalizedMethod = method.trim().toUpperCase();
  const normalizedPath = path.trim();
  if (
    !isRequestTimestampValid(normalizedTimestamp, Number(normalizedTimestamp)) ||
    !/^[A-Z]+$/.test(normalizedMethod) ||
    !normalizedPath.startsWith('/') ||
    /[\r\n]/.test(normalizedPath)
  ) {
    throw new TypeError('Invalid canonical request fields.');
  }
  return `kona-request-v1\n${normalizedTimestamp}\n${normalizedMethod}\n${normalizedPath}\n${payload}`;
}

export function telemetrySignaturePayload(body: TelemetryBatchBody): string {
  const payload = `${body.trip_id}\n${body.point_count}\n${body.idempotency_key}\n${body.payload_b45}`;
  const signedPayload = body.accuracy_meters === undefined
    ? payload
    : `${payload}\naccuracy-v1\n${JSON.stringify(body.accuracy_meters)}`;
  return body.request_timestamp === undefined
    ? signedPayload
    : canonicalRequestPayload(
        body.request_timestamp,
        'POST',
        '/api/v1/telemetry/batch',
        signedPayload,
      );
}

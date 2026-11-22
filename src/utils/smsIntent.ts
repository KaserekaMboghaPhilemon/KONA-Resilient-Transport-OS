import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  canonicalRequestPayload,
  isRequestTimestampValid,
} from './TelemetryAuth';

export interface SmsWebhookTrustOptions {
  signature?: string;
  timestamp?: string;
  secret?: string;
  sourceIp?: string;
  trustedIps?: readonly string[];
  enforceSignature?: boolean;
  enforceTimestamp?: boolean;
  enforceIpAllowlist?: boolean;
  allowUnsignedInTest?: boolean;
  rawBody?: string;
  now?: number;
}

export type SmsWebhookTrustResult =
  | { trusted: true }
  | {
      trusted: false;
      reason:
        | 'missing-secret'
        | 'missing-allowlist'
        | 'missing-timestamp'
        | 'invalid-timestamp'
        | 'invalid-signature'
        | 'untrusted-ip';
    };

export function normalizeIp(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.includes(',')) return normalizeIp(trimmed.split(',')[0]);
  const zoneRemoved = trimmed.replace(/%[0-9a-z]+$/i, '');
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(zoneRemoved)) {
    return zoneRemoved.slice(7);
  }
  if (/^\[.*\]$/.test(zoneRemoved)) {
    return zoneRemoved.slice(1, -1);
  }
  return zoneRemoved;
}

export function verifySmsWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  if (
    !rawBody ||
    !signature?.trim() ||
    !secret?.trim()
  ) {
    return false;
  }
  const normalizedSignature = signature.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f\d]{64}$/i.test(normalizedSignature)) {
    return false;
  }
  const expected = createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest();
  const received = Buffer.from(normalizedSignature, 'hex');
  return timingSafeEqual(expected, received);
}

export function smsWebhookSignaturePayload(timestamp: string, rawBody: string): string {
  return canonicalRequestPayload(
    timestamp,
    'POST',
    '/api/v1/sms/gateway-webhook',
    rawBody,
  );
}

export function verifySmsCanonicalWebhookSignature(
  rawBody: string,
  signature: string,
  secret: string,
  timestamp: string,
  now = Date.now(),
): boolean {
  if (!isRequestTimestampValid(timestamp, now) || !rawBody) {
    return false;
  }
  return verifySmsWebhookSignature(
    smsWebhookSignaturePayload(timestamp, rawBody),
    signature,
    secret,
  );
}

export function verifySmsWebhookTrust(options: SmsWebhookTrustOptions): SmsWebhookTrustResult {
  if (
    options.timestamp !== undefined &&
    !isRequestTimestampValid(options.timestamp, options.now)
  ) {
    return { trusted: false, reason: 'invalid-timestamp' };
  }

  if (options.enforceSignature !== false) {
    if (!options.secret?.trim()) {
      if (options.allowUnsignedInTest) return { trusted: true };
      return { trusted: false, reason: 'missing-secret' };
    }
    if (options.enforceTimestamp && !options.timestamp) {
      if (options.allowUnsignedInTest && !options.signature) return { trusted: true };
      return { trusted: false, reason: 'missing-timestamp' };
    }
    if (
      !options.signature?.trim() ||
      !options.rawBody ||
      !(options.timestamp
        ? verifySmsCanonicalWebhookSignature(
            options.rawBody,
            options.signature,
            options.secret,
            options.timestamp,
            options.now,
          )
        : verifySmsWebhookSignature(options.rawBody, options.signature, options.secret))
    ) {
      if (options.allowUnsignedInTest && !options.signature) return { trusted: true };
      return { trusted: false, reason: 'invalid-signature' };
    }
  }

  if (options.enforceIpAllowlist !== false) {
    if (!options.trustedIps || options.trustedIps.length === 0) {
      if (options.allowUnsignedInTest) return { trusted: true };
      return { trusted: false, reason: 'missing-allowlist' };
    }
    const sourceIp = normalizeIp(options.sourceIp ?? '');
    const trusted = options.trustedIps.some(
      (ip) => normalizeIp(ip) === sourceIp,
    );
    if (!trusted) {
      if (options.allowUnsignedInTest) return { trusted: true };
      return { trusted: false, reason: 'untrusted-ip' };
    }
  }

  return { trusted: true };
}

export function smsSourceIp(
  request: {
    headers?: Record<string, string | string[] | undefined>;
    socket?: { remoteAddress?: string };
  },
  trustProxy = false,
): string {
  if (trustProxy) {
    const forwarded = request.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return normalizeIp(forwarded);
    }
  }
  return normalizeIp(request.socket?.remoteAddress ?? '');
}

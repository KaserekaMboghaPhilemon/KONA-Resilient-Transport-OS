import { createHmac } from 'node:crypto';
import {
  normalizeIp,
  smsSourceIp,
  smsWebhookSignaturePayload,
  verifySmsWebhookSignature,
  verifySmsWebhookTrust,
} from '../smsIntent';

describe('SMS webhook trust', () => {
  const rawBody = '{"from":"+254700000001","text":"KONA:test"}';
  const secret = 'sms-provider-secret';

  it('normalizes IPv4-mapped and comma-separated proxy addresses', () => {
    expect(normalizeIp('::ffff:192.0.2.10')).toBe('192.0.2.10');
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:db8::1');
    expect(normalizeIp('203.0.113.20, 10.0.0.1')).toBe('203.0.113.20');
  });

  it('verifies HMAC-SHA256 signatures and rejects tampering', () => {
    const signature = createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

    expect(verifySmsWebhookSignature(rawBody, `sha256=${signature}`, secret)).toBe(true);
    expect(
      verifySmsWebhookSignature(`${rawBody}tampered`, signature, secret),
    ).toBe(false);
  });

  it('verifies timestamped canonical signatures within the shared clock-skew window', () => {
    const now = 1_750_000_000_000;
    for (const timestamp of [String(now - 300_000), String(now), String(now + 300_000)]) {
      const signature = createHmac('sha256', secret)
        .update(smsWebhookSignaturePayload(timestamp, rawBody))
        .digest('hex');
      expect(verifySmsWebhookTrust({
        signature,
        timestamp,
        secret,
        rawBody,
        enforceSignature: true,
        enforceTimestamp: true,
        enforceIpAllowlist: false,
        now,
      })).toEqual({ trusted: true });
    }
  });

  it.each([
    ['past', '1749999699999'],
    ['future', '1750000300001'],
    ['malformed', 'not-a-timestamp'],
  ])('rejects %s timestamped requests', (_label, timestamp) => {
    expect(verifySmsWebhookTrust({
      signature: 'a'.repeat(64),
      timestamp,
      secret,
      rawBody,
      enforceSignature: true,
      enforceIpAllowlist: false,
      now: 1_750_000_000_000,
    })).toEqual({ trusted: false, reason: 'invalid-timestamp' });
  });

  it('rejects timestamped requests with a missing timestamp or mismatched canonical payload', () => {
    expect(verifySmsWebhookTrust({
      signature: 'a'.repeat(64),
      secret,
      rawBody,
      enforceSignature: true,
      enforceTimestamp: true,
      enforceIpAllowlist: false,
    })).toEqual({ trusted: false, reason: 'missing-timestamp' });

    const timestamp = String(Date.now());
    const signature = createHmac('sha256', secret)
      .update(smsWebhookSignaturePayload(timestamp, rawBody))
      .digest('hex');
    expect(verifySmsWebhookTrust({
      signature,
      timestamp,
      secret,
      rawBody: `${rawBody}tampered`,
      enforceSignature: true,
      enforceIpAllowlist: false,
    })).toEqual({ trusted: false, reason: 'invalid-signature' });
  });

  it('allows only trusted source IPs', () => {
    expect(verifySmsWebhookTrust({
      enforceSignature: false,
      enforceIpAllowlist: true,
      sourceIp: '::ffff:192.0.2.10',
      trustedIps: ['192.0.2.10'],
      allowUnsignedInTest: false,
    })).toEqual({ trusted: true });

    expect(verifySmsWebhookTrust({
      enforceSignature: false,
      enforceIpAllowlist: true,
      sourceIp: '198.51.100.1',
      trustedIps: ['192.0.2.10'],
      allowUnsignedInTest: false,
    })).toEqual({ trusted: false, reason: 'untrusted-ip' });
  });

  it('fails closed when production secret or allowlist is missing', () => {
    expect(verifySmsWebhookTrust({
      enforceSignature: true,
      enforceIpAllowlist: true,
      rawBody,
      allowUnsignedInTest: false,
    })).toEqual({ trusted: false, reason: 'missing-secret' });

    expect(verifySmsWebhookTrust({
      enforceSignature: false,
      enforceIpAllowlist: true,
      sourceIp: '192.0.2.10',
      allowUnsignedInTest: false,
    })).toEqual({ trusted: false, reason: 'missing-allowlist' });
  });

  it('allows explicit test bypass only', () => {
    expect(verifySmsWebhookTrust({
      enforceSignature: true,
      enforceIpAllowlist: true,
      allowUnsignedInTest: true,
    })).toEqual({ trusted: true });
  });

  it('normalizes proxy IP only when proxy trust is enabled', () => {
    const request = {
      headers: { 'x-forwarded-for': '203.0.113.20, 10.0.0.1' },
      socket: { remoteAddress: '192.0.2.10' },
    };
    expect(smsSourceIp(request as never, true)).toBe('203.0.113.20');
    expect(smsSourceIp(request as never, false)).toBe('192.0.2.10');
  });
});

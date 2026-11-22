import { createHmac } from 'node:crypto';
import {
  normalizeIp,
  smsSourceIp,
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

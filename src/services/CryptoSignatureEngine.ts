import {
  createHmac,
  sign,
  verify,
  timingSafeEqual,
  type KeyObject,
} from 'crypto';

export type VersionedSignatureAlgorithm =
  | 'hmac-sha256-v1'
  | 'ed25519-v1';

export interface VersionedSignatureEnvelope {
  version: VersionedSignatureAlgorithm;
  keyId: string;
  signature: string;
}

export interface CreateVersionedSignatureOptions {
  keyId: string;
  hmacSecret?: string;
  ed25519PrivateKey?: string | KeyObject;
}

export interface VerifyVersionedSignatureOptions {
  hmacSecret?: string;
  ed25519PublicKey?: string | KeyObject;
}

/**
 * Sprint 11 - Compact symmetric HMAC engine for SMS payload integrity.
 */
export class CryptoSignatureEngine {
  private static readonly SIGNATURE_LEN = 8;

  public static async createVersionedEnvelope(
    payload: string,
    algorithm: VersionedSignatureAlgorithm,
    options: CreateVersionedSignatureOptions,
  ): Promise<VersionedSignatureEnvelope> {
    if (!payload || typeof payload !== 'string') {
      throw new TypeError('[CryptoEngine] Versioned signature payload must be a string.');
    }
    if (!options.keyId?.trim()) {
      throw new TypeError('[CryptoEngine] Versioned signature keyId is required.');
    }

    if (algorithm === 'hmac-sha256-v1') {
      if (!options.hmacSecret?.trim()) {
        throw new Error('[CryptoEngine] HMAC secret is required for hmac-sha256-v1.');
      }
      return {
        version: algorithm,
        keyId: options.keyId.trim(),
        signature: await this.generateStrongSignature(payload, options.hmacSecret),
      };
    }

    if (!options.ed25519PrivateKey) {
      throw new Error('[CryptoEngine] Ed25519 private key is required for ed25519-v1.');
    }
    const signature = sign(null, Buffer.from(payload, 'utf8'), options.ed25519PrivateKey);
    return {
      version: algorithm,
      keyId: options.keyId.trim(),
      signature: signature.toString('hex'),
    };
  }

  public static async verifyVersionedEnvelope(
    payload: string,
    envelope: VersionedSignatureEnvelope,
    options: VerifyVersionedSignatureOptions,
  ): Promise<boolean> {
    if (!payload || typeof payload !== 'string') {
      return false;
    }
    if (
      !envelope ||
      !['hmac-sha256-v1', 'ed25519-v1'].includes(envelope.version) ||
      !envelope.keyId?.trim() ||
      !envelope.signature
    ) {
      return false;
    }

    if (envelope.version === 'hmac-sha256-v1') {
      if (!options.hmacSecret?.trim()) {
        return false;
      }
      return this.verifyStrongSignature(payload, envelope.signature, options.hmacSecret);
    }

    if (!options.ed25519PublicKey || !/^[a-f\d]{128}$/i.test(envelope.signature)) {
      return false;
    }
    try {
      return verify(
        null,
        Buffer.from(payload, 'utf8'),
        options.ed25519PublicKey,
        Buffer.from(envelope.signature, 'hex'),
      );
    } catch {
      return false;
    }
  }

  /**
   * Generates a truncated 8-character uppercase HMAC-SHA256 signature.
   */
  public static async generateSignature(payload: string, secretKey: string): Promise<string> {
    const normalizedSecret = secretKey.trim();
    if (!normalizedSecret) {
      throw new Error('[CryptoEngine] Cannot sign payload: Missing secret authentication key.');
    }

    const fullDigest = createHmac('sha256', normalizedSecret)
      .update(payload)
      .digest('hex');

    return fullDigest.slice(0, this.SIGNATURE_LEN).toUpperCase();
  }

  /**
   * Verifies an incoming signature against a locally computed signature.
   */
  public static async verifySignature(
    payload: string,
    incomingSignature: string,
    secretKey: string,
  ): Promise<boolean> {
    const computed = await this.generateSignature(payload, secretKey);
    return computed === incomingSignature.trim().toUpperCase();
  }

  public static async generateStrongSignature(payload: string, secretKey: string): Promise<string> {
    const normalizedSecret = secretKey.trim();
    if (!normalizedSecret) {
      throw new Error('[CryptoEngine] Cannot sign payload: Missing secret authentication key.');
    }

    return createHmac('sha256', normalizedSecret).update(payload).digest('hex');
  }

  public static async verifyStrongSignature(
    payload: string,
    incomingSignature: string,
    secretKey: string,
  ): Promise<boolean> {
    if (!/^[a-f\d]{64}$/i.test(incomingSignature)) {
      return false;
    }
    const expected = Buffer.from(await this.generateStrongSignature(payload, secretKey), 'hex');
    const received = Buffer.from(incomingSignature, 'hex');
    return timingSafeEqual(expected, received);
  }
}

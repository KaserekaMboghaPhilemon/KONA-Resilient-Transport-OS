/**
 * SMS Intake Route – POST /api/v1/sms/gateway-webhook
 *
 * Receives inbound SMS segments forwarded by a telecom gateway (Africa's
 * Talking, Twilio, or any compatible provider) and feeds them into the
 * SMSReassemblyManager accumulation pipeline.
 *
 * Request body (application/x-www-form-urlencoded or application/json):
 *
 *   Africa's Talking format:
 *     { from: "+254700000001", text: "KONA:ABCD:1/2:…" }
 *
 *   Twilio format:
 *     { From: "+254700000001", Body: "KONA:ABCD:1/2:…" }
 *
 * The handler normalises both field-name casings so either gateway works
 * without upstream configuration changes.
 *
 * Response contract:
 *   200 OK       – Payload fully reassembled; ledger pipeline triggered.
 *   202 Accepted – Segment stored; still waiting for remaining frames.
 *   400 Bad Request – Missing or empty From / Body fields.
 *   500 Internal Server Error – Unexpected processing failure.
 *
 * Security notes:
 *   – This handler trusts gateway-supplied sender numbers. Production
 *     deployments MUST add request-signature validation middleware
 *     (e.g. Twilio's X-Twilio-Signature or AT's HMAC header) before
 *     mounting this router on a public interface.
 *   – Body size limits should be enforced by the parent express.json()
 *     and express.urlencoded() middleware to prevent oversized payloads.
 */

import { Router, Request, Response } from 'express';
import { SMSReassemblyManager } from '../services/SMSReassemblyManager';
import { SignatureAuthenticationError, SyncController } from '../controllers/SyncController';
import { DriverSecretRepository } from '../repositories/DriverSecretRepository';
import { CryptoSignatureEngine } from '../services/CryptoSignatureEngine';
import { storeTelemetryBatch } from './telemetry';
import type { TelemetryBatchBody } from '../utils/TelemetryAuth';
import {
  smsSourceIp,
  verifySmsWebhookTrust,
} from '../utils/smsIntent';

// ---------------------------------------------------------------------------
// Type definitions
// ---------------------------------------------------------------------------

/**
 * Expected fields in the parsed request body.
 * Both Africa's Talking and Twilio field-name conventions are supported:
 *
 *   Africa's Talking: { from, text }
 *   Twilio:           { From, Body }
 */
interface GatewayWebhookBody {
  // Africa's Talking field names (lowercase)
  from?: string;
  text?: string;
  // Twilio field names (title-case)
  From?: string;
  Body?: string;
}

/**
 * Structured JSON shape returned in every webhook response body.
 */
interface WebhookResponse {
  status: 'ok' | 'accepted' | 'error';
  message: string;
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const router = Router();

/**
 * POST /api/v1/sms/gateway-webhook
 *
 * Accepts a single inbound SMS segment from the telecom gateway, accumulates
 * it in SMSReassemblyManager, and triggers the ledger pipeline when all
 * segments of a multi-frame transmission have arrived.
 */
router.post(
  '/gateway-webhook',
  async (req: Request<unknown, WebhookResponse, GatewayWebhookBody>, res: Response<WebhookResponse>): Promise<void> => {
    try {
      const body = req.body as GatewayWebhookBody;
      const production = process.env.NODE_ENV === 'production';
      const signatureHeader =
        req.header('x-kona-webhook-signature') ??
        req.header('x-sms-signature') ??
        req.header('x-twilio-signature') ??
        req.header('x-africas-talking-signature');
      const requestTimestamp =
        req.header('x-kona-timestamp') ??
        req.header('x-sms-timestamp');
      const trustedIps = (process.env.KONA_SMS_TRUSTED_IPS ?? '')
        .split(',')
        .map((ip) => ip.trim())
        .filter(Boolean);
      const webhookTrust = verifySmsWebhookTrust({
        signature: signatureHeader,
        timestamp: requestTimestamp,
        secret: process.env.KONA_SMS_WEBHOOK_SECRET,
        sourceIp: smsSourceIp(
          req,
          process.env.KONA_SMS_TRUST_PROXY === 'true',
        ),
        trustedIps,
        enforceSignature: production,
        enforceTimestamp: process.env.KONA_SMS_REQUIRE_TIMESTAMP === 'true',
        enforceIpAllowlist: production,
        allowUnsignedInTest: !production,
        rawBody: JSON.stringify(body),
      });
      if (!webhookTrust.trusted) {
        if (
          webhookTrust.reason === 'missing-secret' ||
          webhookTrust.reason === 'missing-allowlist'
        ) {
          res.status(503).json({
            status: 'error',
            message: 'SMS webhook trust configuration is unavailable.',
          });
          return;
        }
        res.status(401).json({
          status: 'error',
          message: 'SMS webhook trust verification failed.',
        });
        return;
      }

      // ── Field extraction ────────────────────────────────────────────────
      // Accept both Africa's Talking (lowercase) and Twilio (title-case)
      // field conventions; prefer lowercase when both are present.
      const sender: string | undefined =
        (body.from ?? body.From ?? '').trim() || undefined;

      const rawBody: string | undefined =
        (body.text ?? body.Body ?? '').trim() || undefined;

      // ── Input validation ────────────────────────────────────────────────
      if (!sender) {
        res.status(400).json({
          status: 'error',
          message: 'Missing required field: "From" (sender phone number).',
        });
        return;
      }

      if (!rawBody) {
        res.status(400).json({
          status: 'error',
          message: 'Missing required field: "Body" (SMS message content).',
        });
        return;
      }

      // ── Reassembly pipeline ─────────────────────────────────────────────
      const payload = await SMSReassemblyManager.processIncomingSegment(
        sender,
        rawBody,
      );

      // ── Response dispatch ───────────────────────────────────────────────
      if (payload !== null) {
        if (payload.message_type === 'TELEMETRY_BATCH') {
          const signature =
            typeof payload.__kona_signature_hex === 'string'
              ? payload.__kona_signature_hex
              : '';
          const rawWire =
            typeof payload.__kona_raw_wire === 'string' ? payload.__kona_raw_wire : '';
          const authentication = await DriverSecretRepository.getAuthenticationByPhone(sender);
          if (!signature || !rawWire || !authentication) {
            throw new SignatureAuthenticationError(
              '[smsIntake] Missing telemetry signature or registered driver identity.',
            );
          }
          const expectedSignature = await CryptoSignatureEngine.generateSignature(
            rawWire,
            authentication.secret_key,
          );
          if (signature !== expectedSignature) {
            throw new SignatureAuthenticationError(
              '[smsIntake] Telemetry signature verification failed.',
            );
          }

          await storeTelemetryBatch(
            payload as unknown as TelemetryBatchBody,
            authentication.driver_id,
          );
          res.status(200).json({
            status: 'ok',
            message: 'Telemetry batch reassembled and stored.',
          });
          return;
        }

        // All segments received — payload fully decoded. Trigger ledger pipeline.
        await SyncController.executeAction(payload);

        res.status(200).json({
          status: 'ok',
          message: 'Payload reassembled and dispatched to the ledger pipeline.',
        });
        return;
      }

      // Segment stored; still waiting for more frames from this transmission.
      res.status(202).json({
        status: 'accepted',
        message: 'SMS segment accepted. Awaiting remaining frames.',
      });
    } catch (err) {
      if (err instanceof SignatureAuthenticationError) {
        res.status(401).json({
          status: 'error',
          message: err.message,
        });
        return;
      }

      const message =
        err instanceof Error ? err.message : 'An unexpected error occurred.';

      console.error('[smsIntake] Unhandled error in gateway-webhook handler:', err);

      res.status(500).json({
        status: 'error',
        message,
      });
    }
  },
);

export default router;

import { Router, type Request, type RequestHandler, type Response } from 'express';
import { knex } from '../database/knex';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  CommunicationHubError,
  CommunicationHubService,
  type CommunicationChannel,
  type CommunicationMessageType,
  type CommunicationThread,
  type CreateThreadInput,
  type MessageReceipt,
  type ParticipantRef,
  type SendMessageInput,
  type TranslationInput,
  type VoiceNoteMetadata,
} from '../services/CommunicationHubService';

type JsonRecord = Record<string, unknown>;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RouteService = Pick<
  CommunicationHubService,
  | 'createThread'
  | 'listThreads'
  | 'getThread'
  | 'sendMessage'
  | 'markDelivered'
  | 'markRead'
  | 'translateText'
  | 'sendMaskedCallSignal'
>;

export interface CommunicationHubRouterOptions {
  service?: RouteService;
  participantExists?: (participant: ParticipantRef) => Promise<boolean>;
}

class CommunicationRouteAuthError extends Error {}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidInput(message: string): never {
  throw new CommunicationHubError(message, 'INVALID_INPUT');
}

function parseParticipant(value: unknown, name: string): ParticipantRef {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.role !== 'string') {
    return invalidInput(`${name} must include an id and role.`);
  }
  if (!UUID_PATTERN.test(value.id)) {
    return invalidInput(`${name} id must be a UUID.`);
  }
  if (value.role !== 'client' && value.role !== 'driver' && value.role !== 'guest') {
    return invalidInput(`${name} role must be client, driver, or guest.`);
  }
  return { id: value.id, role: value.role };
}

function parseChannel(value: unknown): CommunicationChannel {
  if (value === 'app' || value === 'sms' || value === 'ussd' || value === 'ble') {
    return value;
  }
  return invalidInput('Channel must be app, sms, ussd, or ble.');
}

function parseMessageType(value: unknown): CommunicationMessageType {
  if (value === 'text' || value === 'voice_note' || value === 'call_signal') {
    return value;
  }
  return invalidInput('Message type is invalid.');
}

function parseBodyString(record: JsonRecord, field: string, required = false): string | undefined {
  const value = record[field];
  if (value == null && !required) return undefined;
  if (typeof value !== 'string') return invalidInput(`${field} must be a string.`);
  return value;
}

function parseOptionalVoiceNote(value: unknown): VoiceNoteMetadata | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) return invalidInput('voice_note must be an object.');
  if (
    typeof value.duration_seconds !== 'number' ||
    typeof value.mime_type !== 'string' ||
    typeof value.attachment_ref !== 'string'
  ) {
    return invalidInput('voice_note requires duration_seconds, mime_type, and attachment_ref.');
  }
  return {
    durationSeconds: value.duration_seconds,
    mimeType: value.mime_type,
    attachmentRef: value.attachment_ref,
  };
}

function actorFromRequest(request: Request): ParticipantRef {
  const identity = request.authIdentity;
  if (
    !identity ||
    (identity.role !== 'client' &&
      identity.role !== 'driver' &&
      identity.role !== 'guest') ||
    !UUID_PATTERN.test(identity.userId)
  ) {
    throw new CommunicationRouteAuthError('Authentication required.');
  }
  return { id: identity.userId, role: identity.role };
}

function parseUuidParameter(value: unknown, name: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    return invalidInput(`${name} must be a UUID.`);
  }
  return value;
}

function getIdempotencyKey(request: Request, body: JsonRecord): string {
  const headerKey = request.header('Idempotency-Key');
  const bodyKey = body.idempotency_key;
  if (bodyKey !== undefined && typeof bodyKey !== 'string') {
    return invalidInput('idempotency_key must be a string.');
  }
  if (headerKey && typeof bodyKey === 'string' && headerKey !== bodyKey) {
    return invalidInput('Idempotency-Key header and body key must match.');
  }
  const key = headerKey ?? (typeof bodyKey === 'string' ? bodyKey : '');
  if (!key.trim()) return invalidInput('An idempotency key is required.');
  return key;
}

function serializeThread(thread: CommunicationThread): JsonRecord {
  return {
    thread_id: thread.threadId,
    thread_type: thread.threadType,
    title: thread.title,
    created_by: thread.createdBy,
    status: thread.status,
    participants: thread.participants.map((participant) => ({
      participant_id: participant.id,
      participant_role: participant.role,
      joined_at: participant.joinedAt,
      left_at: participant.leftAt,
    })),
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
  };
}

function serializeMessage(
  message: Awaited<ReturnType<RouteService['sendMessage']>>['message'],
): JsonRecord {
  return {
    message_id: message.messageId,
    thread_id: message.threadId,
    message_type: message.messageType,
    channel: message.channel,
    sender_id: message.sender.id,
    sender_role: message.sender.role,
    recipient_id: message.recipient?.id ?? null,
    recipient_role: message.recipient?.role ?? null,
    idempotency_key: message.idempotencyKey,
    body: message.body,
    locale: message.locale,
    dialect_tag: message.dialectTag,
    voice_note: message.voiceNote
      ? {
          duration_seconds: message.voiceNote.durationSeconds,
          mime_type: message.voiceNote.mimeType,
          attachment_ref: message.voiceNote.attachmentRef,
        }
      : null,
    call: message.call
      ? {
          call_session_id: message.call.callSessionId,
          masked_contact_ref: message.call.maskedContactRef,
          state: message.call.state,
          fallback_channel: message.call.fallbackChannel,
          fallback_summary: message.call.fallbackSummary,
        }
      : null,
    delivered_at: message.deliveredAt,
    delivered_by: message.deliveredBy,
    read_at: message.readAt,
    read_by: message.readBy,
    created_at: message.createdAt,
  };
}

function serializeReceipt(receipt: MessageReceipt): JsonRecord {
  return {
    message_id: receipt.messageId,
    participant_id: receipt.participant.id,
    participant_role: receipt.participant.role,
    delivered_at: receipt.deliveredAt,
    read_at: receipt.readAt,
  };
}

function sendRouteError(response: Response, error: unknown): void {
  if (error instanceof CommunicationRouteAuthError) {
    response.status(401).json({ status: 'error', message: error.message });
    return;
  }
  if (error instanceof CommunicationHubError) {
    const status =
      error.code === 'INVALID_INPUT'
        ? 400
        : error.code === 'THREAD_CLOSED' || error.code === 'IDEMPOTENCY_CONFLICT'
          ? 409
          : 404;
    response.status(status).json({ status: 'error', message: error.message });
    return;
  }
  console.error('[communicationHub] Request failed:', error);
  response.status(500).json({
    status: 'error',
    message: 'Communication request is temporarily unavailable.',
  });
}

function endpoint(
  handler: (request: Request, response: Response) => Promise<void>,
): RequestHandler {
  return (request, response) => {
    void handler(request, response).catch((error: unknown) => sendRouteError(response, error));
  };
}

async function defaultParticipantExists(participant: ParticipantRef): Promise<boolean> {
  if (participant.role === 'client') {
    const row = await knex('clients')
      .where({ client_id: participant.id })
      .first('client_id');
    return Boolean(row);
  }
  if (participant.role === 'driver') {
    const row = await knex('drivers')
      .where({ driver_id: participant.id })
      .first('driver_id');
    return Boolean(row);
  }
  if (participant.role === 'guest') {
    const row = await knex('guest_sessions')
      .where({ guest_session_id: participant.id })
      .where('expires_at', '>', new Date())
      .first('guest_session_id');
    return Boolean(row);
  }
  return false;
}

export function createCommunicationHubRouter(
  options: CommunicationHubRouterOptions = {},
): ReturnType<typeof Router> {
  const router = Router();
  const service = options.service ?? new CommunicationHubService();
  const participantExists = options.participantExists ?? defaultParticipantExists;

  router.use(authorizeRole({ allowedRoles: ['client', 'driver', 'guest'] }));

  router.post(
    '/threads',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      if (!isRecord(request.body)) return invalidInput('A JSON request body is required.');
      const body = request.body;
      if (!Array.isArray(body.participants) || body.participants.length > 49) {
        return invalidInput('participants must be an array of at most 49 entries.');
      }
      const participants = body.participants.map((item) => parseParticipant(item, 'Participant'));
      for (const participant of participants) {
        if (participant.id === actor.id && participant.role !== actor.role) {
          return invalidInput('A participant cannot reuse the caller id with a different role.');
        }
        if (participant.id !== actor.id || participant.role !== actor.role) {
          if (!(await participantExists(participant))) {
            throw new CommunicationHubError('Participant was not found.', 'NOT_FOUND');
          }
        }
      }

      const threadType =
        body.thread_type === undefined ? 'direct' : body.thread_type;
      if (threadType !== 'direct' && threadType !== 'group') {
        return invalidInput('thread_type must be direct or group.');
      }
      const title = parseBodyString(body, 'title');
      const input: CreateThreadInput = {
        creator: actor,
        participants,
        threadType,
        title: title ?? null,
        idempotencyKey: getIdempotencyKey(request, body),
      };
      const thread = await service.createThread(input);
      response.status(201).json({ status: 'ok', thread: serializeThread(thread) });
    }),
  );

  router.get(
    '/threads',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const rawLimit = request.query.limit;
      let limit = 20;
      if (rawLimit !== undefined) {
        if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)) {
          return invalidInput('limit must be an integer from 1 to 50.');
        }
        limit = Number(rawLimit);
      }
      const threads = await service.listThreads(actor, limit);
      response.status(200).json({
        status: 'ok',
        threads: threads.map(serializeThread),
      });
    }),
  );

  router.get(
    '/threads/:threadId',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const thread = await service.getThread(
        parseUuidParameter(request.params.threadId, 'threadId'),
        actor,
      );
      if (!thread) {
        response.status(404).json({ status: 'error', message: 'Thread not found.' });
        return;
      }
      response.status(200).json({ status: 'ok', thread: serializeThread(thread) });
    }),
  );

  router.post(
    '/threads/:threadId/messages',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      if (!isRecord(request.body)) return invalidInput('A JSON request body is required.');
      const body = request.body;
      const messageType = parseMessageType(body.message_type ?? 'text');
      if (messageType === 'call_signal') {
        return invalidInput('Use the call-signals endpoint for masked-call signaling.');
      }
      let recipient: ParticipantRef | null = null;
      if (body.recipient_id !== undefined || body.recipient_role !== undefined) {
        recipient = parseParticipant(
          { id: body.recipient_id, role: body.recipient_role },
          'Recipient',
        );
      }
      const locale = parseBodyString(body, 'locale');
      const dialectTag = parseBodyString(body, 'dialect_tag');
      const input: SendMessageInput = {
        threadId: parseUuidParameter(request.params.threadId, 'threadId'),
        sender: actor,
        recipient,
        channel: parseChannel(body.channel ?? 'app'),
        idempotencyKey: getIdempotencyKey(request, body),
        messageType,
        body: parseBodyString(body, 'body'),
        locale,
        dialectTag,
        voiceNote: parseOptionalVoiceNote(body.voice_note),
      };
      const result = await service.sendMessage(input);
      response.status(200).json({
        status: 'ok',
        message: serializeMessage(result.message),
        fallback: result.fallback,
      });
    }),
  );

  router.post(
    '/threads/:threadId/translate',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const thread = await service.getThread(
        parseUuidParameter(request.params.threadId, 'threadId'),
        actor,
      );
      if (!thread) {
        response.status(404).json({ status: 'error', message: 'Thread not found.' });
        return;
      }
      if (!isRecord(request.body)) return invalidInput('A JSON request body is required.');
      const body = request.body;
      const input: TranslationInput = {
        text: parseBodyString(body, 'text', true)!,
        sourceLocale: parseBodyString(body, 'source_locale', true)!,
        targetLocale: parseBodyString(body, 'target_locale', true)!,
      };
      const result = await service.translateText(input);
      response.status(200).json({
        status: 'ok',
        text: result.text,
        source_locale: result.sourceLocale,
        target_locale: result.targetLocale,
        translated: result.translated,
        fallback: result.fallback,
      });
    }),
  );

  router.post(
    '/threads/:threadId/call-signals',
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      if (!isRecord(request.body)) return invalidInput('A JSON request body is required.');
      const body = request.body;
      const recipient = parseParticipant(
        { id: body.recipient_id, role: body.recipient_role },
        'Recipient',
      );
      const callSessionId = parseBodyString(body, 'call_session_id');
      const maskedContactRef = parseBodyString(body, 'masked_contact_ref', true)!;
      const state = parseBodyString(body, 'state', true)!;
      const fallbackChannel = parseBodyString(body, 'fallback_channel', true)!;
      if (
        state !== 'initiated' &&
        state !== 'ringing' &&
        state !== 'connected' &&
        state !== 'ended' &&
        state !== 'fallback'
      ) {
        return invalidInput('Call state is invalid.');
      }
      if (fallbackChannel !== 'sms' && fallbackChannel !== 'ussd' && fallbackChannel !== 'none') {
        return invalidInput('fallback_channel must be sms, ussd, or none.');
      }
      const result = await service.sendMaskedCallSignal({
        threadId: parseUuidParameter(request.params.threadId, 'threadId'),
        sender: actor,
        recipient,
        channel: body.channel === undefined ? 'app' : parseChannel(body.channel),
        idempotencyKey: getIdempotencyKey(request, body),
        callSessionId,
        maskedContactRef,
        state,
        fallbackChannel,
      });
      response.status(200).json({
        status: 'ok',
        message: serializeMessage(result.message),
        fallback: result.fallback,
      });
    }),
  );

  const receiptHandler = (read: boolean): RequestHandler =>
    endpoint(async (request, response) => {
      const actor = actorFromRequest(request);
      const receipt = read
        ? await service.markRead(parseUuidParameter(request.params.messageId, 'messageId'), actor)
        : await service.markDelivered(parseUuidParameter(request.params.messageId, 'messageId'), actor);
      response.status(200).json({ status: 'ok', receipt: serializeReceipt(receipt) });
    });

  router.post('/messages/:messageId/delivered', receiptHandler(false));
  router.post('/messages/:messageId/read', receiptHandler(true));

  return router;
}

const communicationHubRouter = createCommunicationHubRouter();
export default communicationHubRouter;

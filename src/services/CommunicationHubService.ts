import { createHash, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex as defaultKnex } from '../database/knex';

export type CommunicationChannel = 'app' | 'sms' | 'ussd' | 'ble';
export type CommunicationMessageType = 'text' | 'voice_note' | 'call_signal';
export type CommunicationThreadType = 'direct' | 'group';
export type CallState = 'initiated' | 'ringing' | 'connected' | 'ended' | 'fallback';
export type CallFallbackChannel = 'sms' | 'ussd' | 'none';

export interface ParticipantRef {
  id: string;
  role: string;
}

export interface CommunicationParticipant extends ParticipantRef {
  joinedAt: Date;
  leftAt: Date | null;
}

export interface CommunicationThread {
  threadId: string;
  threadType: CommunicationThreadType;
  title: string | null;
  createdBy: string;
  status: 'active' | 'closed';
  participants: CommunicationParticipant[];
  createdAt: Date;
  updatedAt: Date;
}

export interface VoiceNoteMetadata {
  durationSeconds: number;
  mimeType: string;
  attachmentRef: string;
}

export interface MaskedCallMetadata {
  callSessionId: string;
  maskedContactRef: string;
  state: CallState;
  fallbackChannel: CallFallbackChannel;
  fallbackSummary: string;
}

export interface CommunicationMessage {
  messageId: string;
  threadId: string;
  messageType: CommunicationMessageType;
  channel: CommunicationChannel;
  sender: ParticipantRef;
  recipient: ParticipantRef | null;
  idempotencyKey: string;
  body: string | null;
  lowBandwidthSummary: string;
  locale: string | null;
  dialectTag: string | null;
  voiceNote: VoiceNoteMetadata | null;
  call: MaskedCallMetadata | null;
  deliveredAt: Date | null;
  deliveredBy: string | null;
  readAt: Date | null;
  readBy: string | null;
  createdAt: Date;
}

export interface MessageReceipt {
  messageId: string;
  participant: ParticipantRef;
  deliveredAt: Date;
  readAt: Date | null;
}

export interface CreateThreadInput {
  creator: ParticipantRef;
  participants: ParticipantRef[];
  threadType?: CommunicationThreadType;
  title?: string | null;
  idempotencyKey?: string;
}

export interface SendMessageInput {
  threadId: string;
  sender: ParticipantRef;
  recipient?: ParticipantRef | null;
  channel: CommunicationChannel;
  idempotencyKey: string;
  messageType?: CommunicationMessageType;
  body?: string | null;
  locale?: string | null;
  dialectTag?: string | null;
  voiceNote?: VoiceNoteMetadata;
  call?: Omit<MaskedCallMetadata, 'callSessionId' | 'fallbackSummary'> & {
    callSessionId?: string;
  };
}

export interface SendMessageResult {
  message: CommunicationMessage;
  fallback: { sms: string; ussd: string };
}

export interface CreateMaskedCallSignalInput {
  threadId: string;
  sender: ParticipantRef;
  recipient: ParticipantRef;
  channel?: CommunicationChannel;
  idempotencyKey: string;
  callSessionId?: string;
  maskedContactRef: string;
  state: CallState;
  fallbackChannel: CallFallbackChannel;
}

export interface TranslationInput {
  text: string;
  sourceLocale: string;
  targetLocale: string;
}

export interface TranslationResult {
  text: string;
  sourceLocale: string;
  targetLocale: string;
  translated: boolean;
  fallback: boolean;
}

export type TranslationHook = (input: TranslationInput) => Promise<string>;

export interface CommunicationHubStore {
  createThread(input: {
    creator: ParticipantRef;
    participants: ParticipantRef[];
    threadType: CommunicationThreadType;
    title: string | null;
    idempotencyKey: string | null;
    payloadSha256: string | null;
  }): Promise<CommunicationThread>;
  getThread(threadId: string, viewer: ParticipantRef): Promise<CommunicationThread | null>;
  listThreads(viewer: ParticipantRef, limit: number): Promise<CommunicationThread[]>;
  sendMessage(input: {
    threadId: string;
    sender: ParticipantRef;
    recipient: ParticipantRef | null;
    channel: CommunicationChannel;
    idempotencyKey: string;
    payloadSha256: string;
    messageType: CommunicationMessageType;
    body: string | null;
    lowBandwidthSummary: string;
    locale: string | null;
    dialectTag: string | null;
    voiceNote: VoiceNoteMetadata | null;
    call: MaskedCallMetadata | null;
  }): Promise<CommunicationMessage>;
  markDelivered(messageId: string, participant: ParticipantRef, now: Date): Promise<MessageReceipt>;
  markRead(messageId: string, participant: ParticipantRef, now: Date): Promise<MessageReceipt>;
}

export class CommunicationHubError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_INPUT'
      | 'NOT_FOUND'
      | 'NOT_A_PARTICIPANT'
      | 'THREAD_CLOSED'
      | 'NOT_A_RECIPIENT'
      | 'IDEMPOTENCY_CONFLICT',
  ) {
    super(message);
    this.name = 'CommunicationHubError';
  }
}

interface ThreadRow {
  thread_id: string;
  thread_type: CommunicationThreadType;
  title: string | null;
  created_by: string;
  status: 'active' | 'closed';
  created_at: Date;
  updated_at: Date;
  creation_payload_sha256: string | null;
}

interface ParticipantRow {
  participant_id: string;
  participant_role: string;
  joined_at: Date;
  left_at: Date | null;
}

interface MessageRow {
  message_id: string;
  thread_id: string;
  message_type: CommunicationMessageType;
  channel: CommunicationChannel;
  sender_id: string;
  sender_role: string;
  recipient_id: string | null;
  recipient_role: string | null;
  idempotency_key: string;
  payload_sha256: string;
  body: string | null;
  low_bandwidth_summary: string | null;
  delivered_at: Date | null;
  delivered_by: string | null;
  read_at: Date | null;
  read_by: string | null;
  voice_note_duration_seconds: number | null;
  voice_note_mime_type: string | null;
  attachment_ref: string | null;
  locale: string | null;
  dialect_tag: string | null;
  call_session_id: string | null;
  masked_contact_ref: string | null;
  call_state: CallState | null;
  fallback_channel: CallFallbackChannel | null;
  fallback_summary: string | null;
  created_at: Date;
}

interface ReceiptRow {
  delivered_at: Date | null;
  read_at: Date | null;
}

interface PreparedMessage {
  threadId: string;
  sender: ParticipantRef;
  recipient: ParticipantRef | null;
  channel: CommunicationChannel;
  idempotencyKey: string;
  payloadSha256: string;
  messageType: CommunicationMessageType;
  body: string | null;
  lowBandwidthSummary: string;
  locale: string | null;
  dialectTag: string | null;
  voiceNote: VoiceNoteMetadata | null;
  call: MaskedCallMetadata | null;
}

function hashPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}

function mapThread(row: ThreadRow, participants: ParticipantRow[]): CommunicationThread {
  return {
    threadId: row.thread_id,
    threadType: row.thread_type,
    title: row.title,
    createdBy: row.created_by,
    status: row.status,
    participants: participants.map((participant) => ({
      id: participant.participant_id,
      role: participant.participant_role,
      joinedAt: new Date(participant.joined_at),
      leftAt: participant.left_at ? new Date(participant.left_at) : null,
    })),
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapMessage(row: MessageRow): CommunicationMessage {
  return {
    messageId: row.message_id,
    threadId: row.thread_id,
    messageType: row.message_type,
    channel: row.channel,
    sender: { id: row.sender_id, role: row.sender_role },
    recipient:
      row.recipient_id && row.recipient_role
        ? { id: row.recipient_id, role: row.recipient_role }
        : null,
    idempotencyKey: row.idempotency_key,
    body: row.body,
    lowBandwidthSummary: row.low_bandwidth_summary ?? '',
    locale: row.locale,
    dialectTag: row.dialect_tag,
    voiceNote:
      row.voice_note_duration_seconds !== null &&
      row.voice_note_mime_type !== null &&
      row.attachment_ref !== null
        ? {
            durationSeconds: Number(row.voice_note_duration_seconds),
            mimeType: row.voice_note_mime_type,
            attachmentRef: row.attachment_ref,
          }
        : null,
    call:
      row.call_session_id &&
      row.masked_contact_ref &&
      row.call_state &&
      row.fallback_channel
        ? {
            callSessionId: row.call_session_id,
            maskedContactRef: row.masked_contact_ref,
            state: row.call_state,
            fallbackChannel: row.fallback_channel,
            fallbackSummary: row.fallback_summary ?? '',
          }
        : null,
    deliveredAt: row.delivered_at ? new Date(row.delivered_at) : null,
    deliveredBy: row.delivered_by,
    readAt: row.read_at ? new Date(row.read_at) : null,
    readBy: row.read_by,
    createdAt: new Date(row.created_at),
  };
}

function validateId(value: unknown, name: string, maxLength = 128): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new CommunicationHubError(`${name} is invalid.`, 'INVALID_INPUT');
  }
  return value.trim();
}

function validateCallSessionId(value?: string): string {
  const sessionId = value ? validateId(value, 'Call session id', 36) : randomUUID();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    throw new CommunicationHubError('Call session id must be a UUID.', 'INVALID_INPUT');
  }
  return sessionId;
}

function normalizeParticipant(participant: ParticipantRef, name: string): ParticipantRef {
  if (!participant || typeof participant !== 'object') {
    throw new CommunicationHubError(`${name} is required.`, 'INVALID_INPUT');
  }
  return {
    id: validateId(participant.id, `${name} id`),
    role: validateId(participant.role, `${name} role`, 32),
  };
}

function participantKey(participant: ParticipantRef): string {
  return `${participant.role}\u0000${participant.id}`;
}

function cleanText(value: string, maxLength: number): string {
  const cleaned = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length === 0 || cleaned.length > maxLength) {
    throw new CommunicationHubError(`Text must contain 1 to ${maxLength} characters.`, 'INVALID_INPUT');
  }
  return cleaned;
}

function normalizeLocale(value: string | null | undefined, name: string): string | null {
  if (value == null || value.trim() === '') return null;
  const parts = value.trim().replace(/_/g, '-').split('-');
  const language = parts[0].toLowerCase();
  if (
    !['en', 'sw', 'fr'].includes(language) ||
    parts.length > 3 ||
    parts.slice(1).some((part) => !/^[A-Za-z0-9]{2,8}$/.test(part))
  ) {
    throw new CommunicationHubError(`${name} must use an English, Swahili, or French locale tag.`, 'INVALID_INPUT');
  }
  return [language, ...parts.slice(1).map((part) => part.length === 2 ? part.toUpperCase() : part)]
    .join('-');
}

function compactAscii(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/[^A-Za-z0-9 .,!?'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function boundedSummary(prefix: string, content: string, maximum = 160): string {
  const normalized = compactAscii(`${prefix} ${content}`);
  return normalized.length <= maximum ? normalized : normalized.slice(0, maximum).trimEnd();
}

function createFallbackSummary(
  messageType: CommunicationMessageType,
  body: string | null,
  voiceNote: VoiceNoteMetadata | null,
  call: MaskedCallMetadata | null,
): string {
  if (messageType === 'voice_note' && voiceNote) {
    return boundedSummary('VOICE', `${voiceNote.durationSeconds}s audio note`);
  }
  if (messageType === 'call_signal' && call) {
    const channel = call.fallbackChannel === 'none' ? 'text support' : call.fallbackChannel;
    return boundedSummary('CALL', `${call.state}; continue by ${channel}`);
  }
  return boundedSummary('MSG', body ?? '');
}

function mapReceipt(
  messageId: string,
  participant: ParticipantRef,
  deliveredAt: Date,
  readAt: Date | null,
): MessageReceipt {
  return {
    messageId,
    participant,
    deliveredAt: new Date(deliveredAt),
    readAt: readAt ? new Date(readAt) : null,
  };
}

class KnexCommunicationHubStore implements CommunicationHubStore {
  constructor(private readonly db: Knex) {}

  async createThread(input: {
    creator: ParticipantRef;
    participants: ParticipantRef[];
    threadType: CommunicationThreadType;
    title: string | null;
    idempotencyKey: string | null;
    payloadSha256: string | null;
  }): Promise<CommunicationThread> {
    return this.db.transaction(async (trx) => {
      const threadValues = {
        thread_type: input.threadType,
        title: input.title,
        created_by: input.creator.id,
        create_idempotency_key: input.idempotencyKey,
        creation_payload_sha256: input.payloadSha256,
        status: 'active',
        created_at: trx.fn.now(),
        updated_at: trx.fn.now(),
      };
      let inserted: ThreadRow[] = [];
      if (input.idempotencyKey) {
        inserted = (await trx('communication_threads')
          .insert(threadValues)
          .onConflict(['created_by', 'create_idempotency_key'])
          .ignore()
          .returning('*')) as ThreadRow[];
      } else {
        inserted = (await trx('communication_threads')
          .insert(threadValues)
          .returning('*')) as ThreadRow[];
      }

      let thread = inserted[0];
      if (!thread && input.idempotencyKey) {
        thread = await trx('communication_threads')
          .where({
            created_by: input.creator.id,
            create_idempotency_key: input.idempotencyKey,
          })
          .forUpdate()
          .first<ThreadRow>();
        if (thread?.creation_payload_sha256 !== input.payloadSha256) {
          throw new CommunicationHubError(
            'Thread idempotency key was already used with different details.',
            'IDEMPOTENCY_CONFLICT',
          );
        }
      }
      if (!thread) {
        throw new CommunicationHubError('Thread could not be created.', 'NOT_FOUND');
      }

      await trx('communication_participants')
        .insert(
          input.participants.map((participant) => ({
            thread_id: thread!.thread_id,
            participant_id: participant.id,
            participant_role: participant.role,
          })),
        )
        .onConflict(['thread_id', 'participant_id', 'participant_role'])
        .ignore();

      const creatorMembership = await trx('communication_participants')
        .where({
          thread_id: thread.thread_id,
          participant_id: input.creator.id,
          participant_role: input.creator.role,
        })
        .whereNull('left_at')
        .first('participant_row_id');
      if (!creatorMembership) {
        throw new CommunicationHubError('Creator is not an active thread participant.', 'NOT_A_PARTICIPANT');
      }

      const participants = (await trx('communication_participants')
        .where({ thread_id: thread.thread_id })
        .orderBy(['joined_at', 'participant_id'])
        .select(['participant_id', 'participant_role', 'joined_at', 'left_at'])) as ParticipantRow[];
      return mapThread(thread, participants);
    });
  }

  async getThread(threadId: string, viewer: ParticipantRef): Promise<CommunicationThread | null> {
    const row = await this.db('communication_threads as thread')
      .join('communication_participants as participant', 'participant.thread_id', 'thread.thread_id')
      .where({
        'thread.thread_id': threadId,
        'participant.participant_id': viewer.id,
        'participant.participant_role': viewer.role,
      })
      .whereNull('participant.left_at')
      .select('thread.*')
      .first<ThreadRow>();
    if (!row) return null;
    const participants = (await this.db('communication_participants')
      .where({ thread_id: threadId })
      .orderBy(['joined_at', 'participant_id'])
      .select(['participant_id', 'participant_role', 'joined_at', 'left_at'])) as ParticipantRow[];
    return mapThread(row, participants);
  }

  async listThreads(viewer: ParticipantRef, limit: number): Promise<CommunicationThread[]> {
    const rows = (await this.db('communication_threads as thread')
      .join('communication_participants as participant', 'participant.thread_id', 'thread.thread_id')
      .where({
        'participant.participant_id': viewer.id,
        'participant.participant_role': viewer.role,
      })
      .whereNull('participant.left_at')
      .orderBy('thread.updated_at', 'desc')
      .limit(limit)
      .select('thread.*')) as ThreadRow[];
    if (rows.length === 0) return [];

    const threadIds = rows.map((row) => row.thread_id);
    const participantRows = (await this.db('communication_participants')
      .whereIn('thread_id', threadIds)
      .orderBy(['joined_at', 'participant_id'])
      .select(['thread_id', 'participant_id', 'participant_role', 'joined_at', 'left_at'])) as Array<
      ParticipantRow & { thread_id: string }
    >;
    const participantsByThread = new Map<string, ParticipantRow[]>();
    for (const participant of participantRows) {
      const current = participantsByThread.get(participant.thread_id) ?? [];
      current.push(participant);
      participantsByThread.set(participant.thread_id, current);
    }
    return rows.map((row) => mapThread(row, participantsByThread.get(row.thread_id) ?? []));
  }

  async sendMessage(input: PreparedMessage): Promise<CommunicationMessage> {
    return this.db.transaction(async (trx) => {
      const existing = await trx('communication_messages')
        .where({ sender_id: input.sender.id, idempotency_key: input.idempotencyKey })
        .forUpdate()
        .first<MessageRow>();
      if (existing) {
        if (existing.payload_sha256 !== input.payloadSha256) {
          throw new CommunicationHubError(
            'Message idempotency key was already used with different content.',
            'IDEMPOTENCY_CONFLICT',
          );
        }
        const membership = await trx('communication_participants')
          .where({
            thread_id: existing.thread_id,
            participant_id: input.sender.id,
            participant_role: input.sender.role,
          })
          .whereNull('left_at')
          .first('participant_row_id');
        if (!membership) {
          throw new CommunicationHubError('Sender is not an active thread participant.', 'NOT_A_PARTICIPANT');
        }
        return mapMessage(existing);
      }

      const thread = await trx('communication_threads')
        .where({ thread_id: input.threadId })
        .forUpdate()
        .first<{ thread_id: string; status: string }>();
      if (!thread) throw new CommunicationHubError('Thread was not found.', 'NOT_FOUND');
      if (thread.status !== 'active') {
        throw new CommunicationHubError('Thread is closed.', 'THREAD_CLOSED');
      }
      const senderMembership = await trx('communication_participants')
        .where({
          thread_id: input.threadId,
          participant_id: input.sender.id,
          participant_role: input.sender.role,
        })
        .whereNull('left_at')
        .first('participant_row_id');
      if (!senderMembership) {
        throw new CommunicationHubError('Sender is not an active thread participant.', 'NOT_A_PARTICIPANT');
      }
      if (input.recipient) {
        const recipientMembership = await trx('communication_participants')
          .where({
            thread_id: input.threadId,
            participant_id: input.recipient.id,
            participant_role: input.recipient.role,
          })
          .whereNull('left_at')
          .first('participant_row_id');
        if (!recipientMembership) {
          throw new CommunicationHubError('Recipient is not an active thread participant.', 'NOT_A_PARTICIPANT');
        }
      }

      const values = {
        thread_id: input.threadId,
        message_type: input.messageType,
        channel: input.channel,
        sender_id: input.sender.id,
        sender_role: input.sender.role,
        recipient_id: input.recipient?.id ?? null,
        recipient_role: input.recipient?.role ?? null,
        idempotency_key: input.idempotencyKey,
        payload_sha256: input.payloadSha256,
        body: input.body,
        low_bandwidth_summary: input.lowBandwidthSummary,
        locale: input.locale,
        dialect_tag: input.dialectTag,
        voice_note_duration_seconds: input.voiceNote?.durationSeconds ?? null,
        voice_note_mime_type: input.voiceNote?.mimeType ?? null,
        attachment_ref: input.voiceNote?.attachmentRef ?? null,
        call_session_id: input.call?.callSessionId ?? null,
        masked_contact_ref: input.call?.maskedContactRef ?? null,
        call_state: input.call?.state ?? null,
        fallback_channel: input.call?.fallbackChannel ?? null,
        fallback_summary: input.call?.fallbackSummary ?? null,
        created_at: trx.fn.now(),
      };
      let inserted: MessageRow[] = (await trx('communication_messages')
        .insert(values)
        .onConflict(['sender_id', 'idempotency_key'])
        .ignore()
        .returning('*')) as MessageRow[];
      const created = inserted.length > 0;
      if (!inserted[0]) {
        const racedMessage = await trx('communication_messages')
          .where({ sender_id: input.sender.id, idempotency_key: input.idempotencyKey })
          .forUpdate()
          .first<MessageRow>();
        if (!racedMessage) {
          throw new CommunicationHubError('Message could not be created.', 'NOT_FOUND');
        }
        if (racedMessage.payload_sha256 !== input.payloadSha256) {
          throw new CommunicationHubError(
            'Message idempotency key was already used with different content.',
            'IDEMPOTENCY_CONFLICT',
          );
        }
        inserted = [racedMessage];
      }
      if (created) {
        await trx('communication_threads')
          .where({ thread_id: input.threadId })
          .update({ updated_at: trx.fn.now() });
      }
      return mapMessage(inserted[0]);
    });
  }

  async markDelivered(
    messageId: string,
    participant: ParticipantRef,
    now: Date,
  ): Promise<MessageReceipt> {
    return this.updateReceipt(messageId, participant, now, false);
  }

  async markRead(
    messageId: string,
    participant: ParticipantRef,
    now: Date,
  ): Promise<MessageReceipt> {
    return this.updateReceipt(messageId, participant, now, true);
  }

  private async updateReceipt(
    messageId: string,
    participant: ParticipantRef,
    now: Date,
    read: boolean,
  ): Promise<MessageReceipt> {
    return this.db.transaction(async (trx) => {
      const message = await trx('communication_messages')
        .where({ message_id: messageId })
        .forUpdate()
        .first<MessageRow>();
      if (!message) throw new CommunicationHubError('Message was not found.', 'NOT_FOUND');
      if (
        message.sender_id === participant.id &&
        message.sender_role === participant.role
      ) {
        throw new CommunicationHubError('A sender cannot receipt their own message.', 'NOT_A_RECIPIENT');
      }
      if (
        message.recipient_id !== null &&
        (message.recipient_id !== participant.id || message.recipient_role !== participant.role)
      ) {
        throw new CommunicationHubError('Participant is not a message recipient.', 'NOT_A_RECIPIENT');
      }
      const membership = await trx('communication_participants')
        .where({
          thread_id: message.thread_id,
          participant_id: participant.id,
          participant_role: participant.role,
        })
        .whereNull('left_at')
        .first('participant_row_id');
      if (!membership) {
        throw new CommunicationHubError('Participant is not in this thread.', 'NOT_A_PARTICIPANT');
      }

      const existing = await trx('communication_message_receipts')
        .where({
          message_id: messageId,
          participant_id: participant.id,
          participant_role: participant.role,
        })
        .forUpdate()
        .first<ReceiptRow>();
      const deliveredAt = existing?.delivered_at ?? now;
      const readAt = read ? existing?.read_at ?? now : existing?.read_at ?? null;
      if (existing) {
        await trx('communication_message_receipts')
          .where({
            message_id: messageId,
            participant_id: participant.id,
            participant_role: participant.role,
          })
          .update({
            delivered_at: deliveredAt,
            read_at: readAt,
            updated_at: now,
          });
      } else {
        await trx('communication_message_receipts').insert({
          message_id: messageId,
          participant_id: participant.id,
          participant_role: participant.role,
          delivered_at: deliveredAt,
          read_at: readAt,
          updated_at: now,
        });
      }
      await trx('communication_messages')
        .where({ message_id: messageId })
        .update({
          delivered_at: trx.raw('COALESCE(??, ?)', ['delivered_at', deliveredAt]),
          delivered_by: trx.raw('COALESCE(??, ?)', ['delivered_by', participant.id]),
          ...(read
            ? {
                read_at: trx.raw('COALESCE(??, ?)', ['read_at', readAt]),
                read_by: trx.raw('COALESCE(??, ?)', ['read_by', participant.id]),
              }
            : {}),
        });

      return mapReceipt(messageId, participant, deliveredAt, readAt);
    });
  }
}

export interface CommunicationHubServiceOptions {
  store?: CommunicationHubStore;
  db?: Knex;
  translator?: TranslationHook;
  clock?: () => Date;
}

export class CommunicationHubService {
  private readonly store: CommunicationHubStore;
  private readonly translator?: TranslationHook;
  private readonly clock: () => Date;

  constructor(options: CommunicationHubServiceOptions = {}) {
    this.store = options.store ?? new KnexCommunicationHubStore(options.db ?? defaultKnex);
    this.translator = options.translator;
    this.clock = options.clock ?? (() => new Date());
  }

  async createThread(input: CreateThreadInput): Promise<CommunicationThread> {
    const creator = normalizeParticipant(input.creator, 'Creator');
    const threadType = input.threadType ?? 'direct';
    if (threadType !== 'direct' && threadType !== 'group') {
      throw new CommunicationHubError('Thread type is invalid.', 'INVALID_INPUT');
    }
    if (!Array.isArray(input.participants) || input.participants.length > 49) {
      throw new CommunicationHubError('Thread participants are invalid.', 'INVALID_INPUT');
    }
    const participantsByKey = new Map<string, ParticipantRef>();
    participantsByKey.set(participantKey(creator), creator);
    for (const participant of input.participants) {
      const normalized = normalizeParticipant(participant, 'Participant');
      participantsByKey.set(participantKey(normalized), normalized);
    }
    const participants = [...participantsByKey.values()].sort((a, b) =>
      participantKey(a).localeCompare(participantKey(b)),
    );
    if (participants.length < 2 || (threadType === 'direct' && participants.length !== 2)) {
      throw new CommunicationHubError(
        'Direct threads require two participants; group threads require at least two.',
        'INVALID_INPUT',
      );
    }
    const title = input.title == null ? null : cleanText(input.title, 96);
    const idempotencyKey =
      input.idempotencyKey == null
        ? null
        : validateId(input.idempotencyKey, 'Thread idempotency key');
    const payloadSha256 = idempotencyKey
      ? hashPayload({ creator, participants, threadType, title })
      : null;
    return this.store.createThread({
      creator,
      participants,
      threadType,
      title,
      idempotencyKey,
      payloadSha256,
    });
  }

  async getThread(threadId: string, viewer: ParticipantRef): Promise<CommunicationThread | null> {
    const id = validateId(threadId, 'Thread id');
    return this.store.getThread(id, normalizeParticipant(viewer, 'Viewer'));
  }

  async listThreads(viewer: ParticipantRef, limit = 20): Promise<CommunicationThread[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new CommunicationHubError('Thread list limit must be from 1 to 50.', 'INVALID_INPUT');
    }
    return this.store.listThreads(normalizeParticipant(viewer, 'Viewer'), limit);
  }

  async sendMessage(input: SendMessageInput): Promise<SendMessageResult> {
    const prepared = this.prepareMessage(input);
    const message = await this.store.sendMessage(prepared);
    return {
      message,
      fallback: {
        sms: boundedSummary('KONA', message.lowBandwidthSummary),
        ussd: boundedSummary('KONA', message.lowBandwidthSummary),
      },
    };
  }

  async markDelivered(messageId: string, participant: ParticipantRef): Promise<MessageReceipt> {
    return this.store.markDelivered(
      validateId(messageId, 'Message id'),
      normalizeParticipant(participant, 'Recipient'),
      this.clock(),
    );
  }

  async markRead(messageId: string, participant: ParticipantRef): Promise<MessageReceipt> {
    return this.store.markRead(
      validateId(messageId, 'Message id'),
      normalizeParticipant(participant, 'Recipient'),
      this.clock(),
    );
  }

  async sendMaskedCallSignal(input: CreateMaskedCallSignalInput): Promise<SendMessageResult> {
    const callSessionId = validateCallSessionId(input.callSessionId);
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(input.maskedContactRef) || /^\d+$/.test(input.maskedContactRef)) {
      throw new CommunicationHubError('Masked contact reference must be an opaque token.', 'INVALID_INPUT');
    }
    if (!['initiated', 'ringing', 'connected', 'ended', 'fallback'].includes(input.state)) {
      throw new CommunicationHubError('Call state is invalid.', 'INVALID_INPUT');
    }
    if (!['sms', 'ussd', 'none'].includes(input.fallbackChannel)) {
      throw new CommunicationHubError('Call fallback channel is invalid.', 'INVALID_INPUT');
    }
    const call: MaskedCallMetadata = {
      callSessionId,
      maskedContactRef: input.maskedContactRef,
      state: input.state,
      fallbackChannel: input.fallbackChannel,
      fallbackSummary: boundedSummary(
        'CALL',
        `${input.state}; continue by ${
          input.fallbackChannel === 'none' ? 'text support' : input.fallbackChannel
        }`,
      ),
    };
    return this.sendMessage({
      threadId: input.threadId,
      sender: input.sender,
      recipient: input.recipient,
      channel: input.channel ?? 'app',
      idempotencyKey: input.idempotencyKey,
      messageType: 'call_signal',
      call,
    });
  }

  async translateText(input: TranslationInput): Promise<TranslationResult> {
    const text = cleanText(input.text, 2_000);
    const sourceLocale = normalizeLocale(input.sourceLocale, 'Source locale');
    const targetLocale = normalizeLocale(input.targetLocale, 'Target locale');
    if (!sourceLocale || !targetLocale) {
      throw new CommunicationHubError('Source and target locales are required.', 'INVALID_INPUT');
    }
    if (!this.translator) {
      return { text, sourceLocale, targetLocale, translated: false, fallback: true };
    }
    try {
      const translated = await this.translator({ text, sourceLocale, targetLocale });
      if (typeof translated !== 'string' || translated.trim().length === 0) {
        return { text, sourceLocale, targetLocale, translated: false, fallback: true };
      }
      return {
        text: cleanText(translated, 2_000),
        sourceLocale,
        targetLocale,
        translated: true,
        fallback: false,
      };
    } catch {
      return { text, sourceLocale, targetLocale, translated: false, fallback: true };
    }
  }

  private prepareMessage(input: SendMessageInput): PreparedMessage {
    const sender = normalizeParticipant(input.sender, 'Sender');
    const recipient = input.recipient
      ? normalizeParticipant(input.recipient, 'Recipient')
      : null;
    const threadId = validateId(input.threadId, 'Thread id');
    const idempotencyKey = validateId(input.idempotencyKey, 'Message idempotency key');
    const messageType = input.messageType ?? 'text';
    if (!['text', 'voice_note', 'call_signal'].includes(messageType)) {
      throw new CommunicationHubError('Message type is invalid.', 'INVALID_INPUT');
    }
    if (!['app', 'sms', 'ussd', 'ble'].includes(input.channel)) {
      throw new CommunicationHubError('Message channel is invalid.', 'INVALID_INPUT');
    }
    const body =
      input.body == null
        ? null
        : cleanText(input.body, 2_000);
    const voiceNote = input.voiceNote
      ? this.validateVoiceNote(input.voiceNote)
      : null;
    const call = input.call
      ? this.validateCall(input.call)
      : null;
    if (
      (messageType === 'text' && (!body || voiceNote || call)) ||
      (messageType === 'voice_note' && (!voiceNote || call)) ||
      (messageType === 'call_signal' && (!call || voiceNote || body))
    ) {
      throw new CommunicationHubError('Message content does not match its type.', 'INVALID_INPUT');
    }
    const locale = normalizeLocale(input.locale, 'Locale');
    const dialectTag = normalizeLocale(input.dialectTag, 'Dialect tag');
    const lowBandwidthSummary = createFallbackSummary(messageType, body, voiceNote, call);
    const payloadSha256 = hashPayload({
      threadId,
      sender,
      recipient,
      channel: input.channel,
      messageType,
      body,
      locale,
      dialectTag,
      voiceNote,
      call,
    });
    return {
      threadId,
      sender,
      recipient,
      channel: input.channel,
      idempotencyKey,
      payloadSha256,
      messageType,
      body,
      lowBandwidthSummary,
      locale,
      dialectTag,
      voiceNote,
      call,
    };
  }

  private validateVoiceNote(input: VoiceNoteMetadata): VoiceNoteMetadata {
    if (
      !Number.isInteger(input.durationSeconds) ||
      input.durationSeconds < 1 ||
      input.durationSeconds > 300
    ) {
      throw new CommunicationHubError('Voice-note duration must be from 1 to 300 seconds.', 'INVALID_INPUT');
    }
    const mimeType = validateId(input.mimeType, 'Voice-note MIME type', 64).toLowerCase();
    if (!/^audio\/[a-z0-9.+-]+$/.test(mimeType)) {
      throw new CommunicationHubError('Voice-note MIME type must identify audio.', 'INVALID_INPUT');
    }
    const attachmentRef = validateId(input.attachmentRef, 'Opaque attachment reference', 256);
    if (
      /^https?:\/\//i.test(attachmentRef) ||
      /^data:/i.test(attachmentRef) ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(attachmentRef)
    ) {
      throw new CommunicationHubError('Voice notes require an opaque attachment reference, not media data or a URL.', 'INVALID_INPUT');
    }
    return { durationSeconds: input.durationSeconds, mimeType, attachmentRef };
  }

  private validateCall(
    input: NonNullable<SendMessageInput['call']>,
  ): MaskedCallMetadata {
    const callSessionId = validateCallSessionId(input.callSessionId);
    if (
      !/^[A-Za-z0-9_-]{8,128}$/.test(input.maskedContactRef) ||
      /^\d+$/.test(input.maskedContactRef)
    ) {
      throw new CommunicationHubError('Masked contact reference must be an opaque token.', 'INVALID_INPUT');
    }
    if (!['initiated', 'ringing', 'connected', 'ended', 'fallback'].includes(input.state)) {
      throw new CommunicationHubError('Call state is invalid.', 'INVALID_INPUT');
    }
    if (!['sms', 'ussd', 'none'].includes(input.fallbackChannel)) {
      throw new CommunicationHubError('Call fallback channel is invalid.', 'INVALID_INPUT');
    }
    const call: MaskedCallMetadata = {
      callSessionId,
      maskedContactRef: input.maskedContactRef,
      state: input.state,
      fallbackChannel: input.fallbackChannel,
      fallbackSummary: '',
    };
    call.fallbackSummary = createFallbackSummary('call_signal', null, null, call);
    return call;
  }
}

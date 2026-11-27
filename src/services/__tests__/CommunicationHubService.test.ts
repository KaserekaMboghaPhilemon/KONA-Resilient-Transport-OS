import {
  CommunicationHubError,
  CommunicationHubService,
  type CommunicationHubStore,
  type CommunicationMessage,
  type CommunicationThread,
  type CreateThreadInput,
  type MessageReceipt,
  type ParticipantRef,
  type SendMessageInput,
} from '../CommunicationHubService';

class MemoryCommunicationStore implements CommunicationHubStore {
  private readonly threads = new Map<string, CommunicationThread>();
  private readonly threadKeys = new Map<string, { hash: string; threadId: string }>();
  private readonly messages = new Map<string, CommunicationMessage>();
  private readonly messageKeys = new Map<string, { hash: string; messageId: string }>();
  private readonly receipts = new Map<string, MessageReceipt>();
  private nextId = 1;

  async createThread(input: Parameters<CommunicationHubStore['createThread']>[0]): Promise<CommunicationThread> {
    const key = input.idempotencyKey
      ? `${input.creator.id}:${input.idempotencyKey}`
      : null;
    if (key) {
      const prior = this.threadKeys.get(key);
      if (prior) {
        if (prior.hash !== input.payloadSha256) {
          throw new CommunicationHubError('conflict', 'IDEMPOTENCY_CONFLICT');
        }
        return this.threads.get(prior.threadId)!;
      }
    }
    const now = new Date('2026-11-27T12:00:00.000Z');
    const thread: CommunicationThread = {
      threadId: `thread-${this.nextId++}`,
      threadType: input.threadType,
      title: input.title,
      createdBy: input.creator.id,
      status: 'active',
      participants: input.participants.map((participant) => ({
        ...participant,
        joinedAt: now,
        leftAt: null,
      })),
      createdAt: now,
      updatedAt: now,
    };
    this.threads.set(thread.threadId, thread);
    if (key) this.threadKeys.set(key, { hash: input.payloadSha256!, threadId: thread.threadId });
    return thread;
  }

  async getThread(threadId: string, viewer: ParticipantRef): Promise<CommunicationThread | null> {
    const thread = this.threads.get(threadId);
    return thread?.participants.some(
      (participant) =>
        participant.id === viewer.id &&
        participant.role === viewer.role &&
        participant.leftAt === null,
    )
      ? thread
      : null;
  }

  async listThreads(viewer: ParticipantRef, limit: number): Promise<CommunicationThread[]> {
    return [...this.threads.values()]
      .filter((thread) =>
        thread.participants.some(
          (participant) =>
            participant.id === viewer.id &&
            participant.role === viewer.role &&
            participant.leftAt === null,
        ),
      )
      .slice(0, limit);
  }

  async sendMessage(
    input: Parameters<CommunicationHubStore['sendMessage']>[0],
  ): Promise<CommunicationMessage> {
    const key = `${input.sender.id}:${input.idempotencyKey}`;
    const prior = this.messageKeys.get(key);
    if (prior) {
      if (prior.hash !== input.payloadSha256) {
        throw new CommunicationHubError('conflict', 'IDEMPOTENCY_CONFLICT');
      }
      return this.messages.get(prior.messageId)!;
    }
    const thread = this.threads.get(input.threadId);
    if (!thread) throw new CommunicationHubError('missing', 'NOT_FOUND');
    if (thread.status !== 'active') throw new CommunicationHubError('closed', 'THREAD_CLOSED');
    if (!this.hasParticipant(thread, input.sender)) {
      throw new CommunicationHubError('not member', 'NOT_A_PARTICIPANT');
    }
    if (input.recipient && !this.hasParticipant(thread, input.recipient)) {
      throw new CommunicationHubError('not member', 'NOT_A_PARTICIPANT');
    }
    const messageId = `message-${this.nextId++}`;
    const now = new Date('2026-11-27T12:01:00.000Z');
    const message: CommunicationMessage = {
      messageId,
      threadId: input.threadId,
      messageType: input.messageType,
      channel: input.channel,
      sender: input.sender,
      recipient: input.recipient,
      idempotencyKey: input.idempotencyKey,
      body: input.body,
      lowBandwidthSummary: input.lowBandwidthSummary,
      locale: input.locale,
      dialectTag: input.dialectTag,
      voiceNote: input.voiceNote,
      call: input.call,
      deliveredAt: null,
      deliveredBy: null,
      readAt: null,
      readBy: null,
      createdAt: now,
    };
    this.messages.set(messageId, message);
    this.messageKeys.set(key, { hash: input.payloadSha256, messageId });
    return message;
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

  private updateReceipt(
    messageId: string,
    participant: ParticipantRef,
    now: Date,
    read: boolean,
  ): MessageReceipt {
    const message = this.messages.get(messageId);
    if (!message) throw new CommunicationHubError('missing', 'NOT_FOUND');
    if (
      message.sender.id === participant.id &&
      message.sender.role === participant.role
    ) {
      throw new CommunicationHubError('sender receipt', 'NOT_A_RECIPIENT');
    }
    if (
      message.recipient &&
      (message.recipient.id !== participant.id || message.recipient.role !== participant.role)
    ) {
      throw new CommunicationHubError('not recipient', 'NOT_A_RECIPIENT');
    }
    const thread = this.threads.get(message.threadId)!;
    if (!this.hasParticipant(thread, participant)) {
      throw new CommunicationHubError('not member', 'NOT_A_PARTICIPANT');
    }
    const key = `${messageId}:${participant.role}:${participant.id}`;
    const prior = this.receipts.get(key);
    const receipt: MessageReceipt = {
      messageId,
      participant,
      deliveredAt: prior?.deliveredAt ?? now,
      readAt: read ? prior?.readAt ?? now : prior?.readAt ?? null,
    };
    this.receipts.set(key, receipt);
    if (!message.deliveredAt) {
      message.deliveredAt = receipt.deliveredAt;
      message.deliveredBy = participant.id;
    }
    if (read && !message.readAt) {
      message.readAt = receipt.readAt;
      message.readBy = participant.id;
    }
    return receipt;
  }

  private hasParticipant(thread: CommunicationThread, participant: ParticipantRef): boolean {
    return thread.participants.some(
      (member) =>
        member.id === participant.id &&
        member.role === participant.role &&
        member.leftAt === null,
    );
  }
}

describe('CommunicationHubService', () => {
  const client = { id: 'client-1', role: 'client' };
  const driver = { id: 'driver-1', role: 'driver' };

  function createService(translator?: (input: {
    text: string;
    sourceLocale: string;
    targetLocale: string;
  }) => Promise<string>) {
    const store = new MemoryCommunicationStore();
    const service = new CommunicationHubService({
      store,
      translator,
      clock: () => new Date('2026-11-27T12:02:00.000Z'),
    });
    return { service, store };
  }

  async function createDirectThread(service: CommunicationHubService): Promise<CommunicationThread> {
    return service.createThread({
      creator: client,
      participants: [driver],
      threadType: 'direct',
      idempotencyKey: 'thread-create-1',
    });
  }

  it('creates an idempotent thread and limits lookup to its participants', async () => {
    const { service } = createService();
    const input: CreateThreadInput = {
      creator: client,
      participants: [driver],
      threadType: 'direct',
      idempotencyKey: 'thread-create-1',
    };
    const first = await service.createThread(input);
    const replay = await service.createThread(input);

    expect(replay.threadId).toBe(first.threadId);
    expect(first.participants.map(({ id }) => id).sort()).toEqual(['client-1', 'driver-1']);
    await expect(service.getThread(first.threadId, driver)).resolves.toMatchObject({
      threadId: first.threadId,
    });
    await expect(service.listThreads(driver)).resolves.toEqual([first]);
    await expect(service.getThread(first.threadId, { id: 'stranger', role: 'client' })).resolves.toBeNull();
    await expect(
      service.createThread({ ...input, title: 'different request' }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('sends messages with idempotent replay and rejects key reuse with different content', async () => {
    const { service } = createService();
    const thread = await createDirectThread(service);
    const input: SendMessageInput = {
      threadId: thread.threadId,
      sender: client,
      recipient: driver,
      channel: 'app',
      idempotencyKey: 'message-1',
      body: 'Pickup is by the east gate.',
      locale: 'en-KE',
      dialectTag: 'sw-CD',
    };
    const first = await service.sendMessage(input);
    const replay = await service.sendMessage(input);

    expect(replay.message.messageId).toBe(first.message.messageId);
    expect(first.message).toMatchObject({
      channel: 'app',
      locale: 'en-KE',
      dialectTag: 'sw-CD',
      deliveredAt: null,
      readAt: null,
    });
    expect(first.fallback.sms.length).toBeLessThanOrEqual(160);
    expect(first.fallback.ussd.length).toBeLessThanOrEqual(160);
    await expect(
      service.sendMessage({ ...input, body: 'A different message.' }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('keeps SMS carrier acceptance separate from server delivery and read receipts', async () => {
    const { service } = createService();
    const thread = await createDirectThread(service);
    const sent = await service.sendMessage({
      threadId: thread.threadId,
      sender: client,
      recipient: driver,
      channel: 'sms',
      idempotencyKey: 'sms-message-1',
      body: 'I am waiting at the gate.',
    });

    expect(sent.message.deliveredAt).toBeNull();
    expect(sent.message.readAt).toBeNull();
    const delivered = await service.markDelivered(sent.message.messageId, driver);
    expect(delivered).toMatchObject({ deliveredAt: new Date('2026-11-27T12:02:00.000Z'), readAt: null });
    const read = await service.markRead(sent.message.messageId, driver);
    expect(read.deliveredAt).toEqual(delivered.deliveredAt);
    expect(read.readAt).toEqual(delivered.deliveredAt);
    await expect(service.markDelivered(sent.message.messageId, client)).rejects.toMatchObject({
      code: 'NOT_A_RECIPIENT',
    });
  });

  it('validates metadata-only voice notes and falls back safely when translation is unavailable', async () => {
    const { service } = createService(async () => {
      throw new Error('translator unavailable');
    });
    const thread = await createDirectThread(service);
    const sent = await service.sendMessage({
      threadId: thread.threadId,
      sender: client,
      recipient: driver,
      channel: 'ussd',
      idempotencyKey: 'voice-message-1',
      messageType: 'voice_note',
      voiceNote: {
        durationSeconds: 24,
        mimeType: 'audio/ogg',
        attachmentRef: 'asset_key_123',
      },
      locale: 'sw-KE',
    });

    expect(sent.message.voiceNote).toEqual({
      durationSeconds: 24,
      mimeType: 'audio/ogg',
      attachmentRef: 'asset_key_123',
    });
    expect(sent.message.lowBandwidthSummary).toBe('VOICE 24s audio note');
    await expect(
      service.sendMessage({
        threadId: thread.threadId,
        sender: client,
        recipient: driver,
        channel: 'app',
        idempotencyKey: 'bad-voice',
        messageType: 'voice_note',
        voiceNote: {
          durationSeconds: 24,
          mimeType: 'audio/ogg',
          attachmentRef: 'https://example.invalid/audio.ogg',
        },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(
      service.translateText({
        text: 'Habari',
        sourceLocale: 'sw-KE',
        targetLocale: 'fr-CD',
      }),
    ).resolves.toEqual({
      text: 'Habari',
      sourceLocale: 'sw-KE',
      targetLocale: 'fr-CD',
      translated: false,
      fallback: true,
    });
  });

  it('uses the configured translation hook and rejects unsupported locale families', async () => {
    const { service } = createService(async ({ text, targetLocale }) => `${targetLocale}: ${text}`);
    await expect(
      service.translateText({
        text: 'Hello',
        sourceLocale: 'en',
        targetLocale: 'sw',
      }),
    ).resolves.toMatchObject({
      text: 'sw: Hello',
      translated: true,
      fallback: false,
    });
    await expect(
      service.translateText({
        text: 'Hello',
        sourceLocale: 'de',
        targetLocale: 'sw',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('creates masked-call signaling without exposing the relay token in low-bandwidth fallbacks', async () => {
    const { service } = createService();
    const thread = await createDirectThread(service);
    const sent = await service.sendMaskedCallSignal({
      threadId: thread.threadId,
      sender: client,
      recipient: driver,
      channel: 'app',
      idempotencyKey: 'call-signal-1',
      callSessionId: '323e4567-e89b-42d3-a456-426614174000',
      maskedContactRef: 'relay_token_01',
      state: 'fallback',
      fallbackChannel: 'sms',
    });

    expect(sent.message.call).toMatchObject({
      callSessionId: '323e4567-e89b-42d3-a456-426614174000',
      maskedContactRef: 'relay_token_01',
      state: 'fallback',
      fallbackChannel: 'sms',
    });
    expect(sent.fallback.sms).toBe('KONA CALL fallback continue by sms');
    expect(sent.fallback.ussd).not.toContain('relay_token_01');
    expect(sent.fallback.sms.length).toBeLessThanOrEqual(160);
    expect(sent.fallback.ussd.length).toBeLessThanOrEqual(160);
    await expect(
      service.sendMaskedCallSignal({
        threadId: thread.threadId,
        sender: client,
        recipient: driver,
        idempotencyKey: 'bad-call',
        maskedContactRef: '+254700000000',
        state: 'initiated',
        fallbackChannel: 'ussd',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('keeps fallback summaries compact and independent of existing SMS action/P2P envelopes', async () => {
    const { service } = createService();
    const thread = await createDirectThread(service);
    const sent = await service.sendMessage({
      threadId: thread.threadId,
      sender: client,
      recipient: driver,
      channel: 'sms',
      idempotencyKey: 'long-message-1',
      body: `${'Meet at the clinic. '.repeat(30)} café`,
    });

    expect(sent.fallback.sms.length).toBeLessThanOrEqual(160);
    expect(sent.fallback.ussd.length).toBeLessThanOrEqual(160);
    expect(sent.fallback.sms).toMatch(/^KONA MSG /);
    expect(sent.fallback.sms).not.toMatch(/[^\x20-\x7e]/);
    expect(sent.fallback.sms).not.toMatch(/^KONA:/);
    expect(sent.message.channel).toBe('sms');
  });
});

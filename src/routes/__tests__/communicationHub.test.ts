import express from 'express';
import request from 'supertest';
import { InMemorySlidingWindowStore, rateLimit } from '../../middleware/rateLimit';
import {
  type CommunicationMessage,
  type CommunicationThread,
  type MessageReceipt,
  type ParticipantRef,
  type SendMessageInput,
  type TranslationResult,
} from '../../services/CommunicationHubService';
import { decodeSMSToAction, encodeActionToSMS } from '../../utils/TelephonyBridge';
import { app as serverApp } from '../../index';
import {
  createCommunicationHubRouter,
  type CommunicationHubRouterOptions,
} from '../communicationHub';

jest.mock('../../database/knex', () => ({ knex: {} }));

const client: ParticipantRef = { id: '10000000-0000-4000-8000-000000000001', role: 'client' };
const driver: ParticipantRef = { id: '20000000-0000-4000-8000-000000000002', role: 'driver' };
const guest: ParticipantRef = { id: '30000000-0000-4000-8000-000000000003', role: 'guest' };
const createdAt = new Date('2026-11-27T12:00:00.000Z');

const thread: CommunicationThread = {
  threadId: '30000000-0000-4000-8000-000000000003',
  threadType: 'direct',
  title: null,
  createdBy: client.id,
  status: 'active',
  participants: [
    { ...client, joinedAt: createdAt, leftAt: null },
    { ...driver, joinedAt: createdAt, leftAt: null },
  ],
  createdAt,
  updatedAt: createdAt,
};

const message: CommunicationMessage = {
  messageId: '40000000-0000-4000-8000-000000000004',
  threadId: thread.threadId,
  messageType: 'text',
  channel: 'app',
  sender: client,
  recipient: driver,
  idempotencyKey: 'message-key-1',
  body: 'Meet at the clinic.',
  lowBandwidthSummary: 'MSG Meet at the clinic.',
  locale: 'en-KE',
  dialectTag: 'sw-CD',
  voiceNote: null,
  call: null,
  deliveredAt: null,
  deliveredBy: null,
  readAt: null,
  readBy: null,
  createdAt,
};

function makeRouteService() {
  const service = {
    createThread: jest.fn().mockResolvedValue(thread),
    listThreads: jest.fn().mockResolvedValue([thread]),
    getThread: jest.fn().mockResolvedValue(thread),
    sendMessage: jest.fn().mockImplementation(async (input: SendMessageInput) => ({
      message: {
        ...message,
        threadId: input.threadId,
        messageType: input.messageType ?? 'text',
        channel: input.channel,
        sender: input.sender,
        recipient: input.recipient ?? null,
        idempotencyKey: input.idempotencyKey,
        body: input.body ?? null,
        locale: input.locale ?? null,
        dialectTag: input.dialectTag ?? null,
        voiceNote: input.voiceNote ?? null,
      },
      fallback: { sms: 'KONA MSG Meet at the clinic.', ussd: 'KONA MSG Meet at the clinic.' },
    })),
    markDelivered: jest.fn().mockResolvedValue({
      messageId: message.messageId,
      participant: driver,
      deliveredAt: createdAt,
      readAt: null,
    } satisfies MessageReceipt),
    markRead: jest.fn().mockResolvedValue({
      messageId: message.messageId,
      participant: driver,
      deliveredAt: createdAt,
      readAt: createdAt,
    } satisfies MessageReceipt),
    translateText: jest.fn().mockResolvedValue({
      text: 'Habari',
      sourceLocale: 'en',
      targetLocale: 'sw',
      translated: true,
      fallback: false,
    } satisfies TranslationResult),
    sendMaskedCallSignal: jest.fn().mockResolvedValue({
      message: {
        ...message,
        messageType: 'call_signal',
        body: null,
        lowBandwidthSummary: 'CALL fallback continue by sms',
        call: {
          callSessionId: '323e4567-e89b-42d3-a456-426614174000',
          maskedContactRef: 'relay_token_01',
          state: 'fallback',
          fallbackChannel: 'sms',
          fallbackSummary: 'CALL fallback continue by sms',
        },
      },
      fallback: {
        sms: 'KONA CALL fallback continue by sms',
        ussd: 'KONA CALL fallback continue by sms',
      },
    }),
  };
  return service as unknown as NonNullable<CommunicationHubRouterOptions['service']>;
}

function makeApp(
  service: NonNullable<CommunicationHubRouterOptions['service']>,
  options: {
    role?: string;
    authenticated?: boolean;
    participantExists?: (participant: ParticipantRef) => Promise<boolean>;
    limiter?: boolean;
  } = {},
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    if (options.authenticated !== false && authorization?.startsWith('Bearer ')) {
      const role =
        options.role ??
        (authorization === 'Bearer driver-token' ? 'driver' : 'client');
      req.authIdentity = {
        userId: role === 'driver' ? driver.id : role === 'guest' ? guest.id : client.id,
        role,
        deviceId: 'device-1',
        familyId: 'family-1',
        jti: 'jti-1',
      };
    }
    next();
  });
  if (options.limiter) {
    app.use(
      '/api/v1/communications',
      rateLimit({
        limit: 1,
        windowSeconds: 60,
        namespace: 'communication-route-test',
        store: new InMemorySlidingWindowStore(),
        now: () => 1_000,
      }),
    );
  }
  app.use(
    '/api/v1/communications',
    createCommunicationHubRouter({
      service,
      participantExists: options.participantExists ?? (async () => true),
    }),
  );
  return app;
}

describe('Communication Hub routes', () => {
  it('requires bearer identity and restricts communication endpoints to client/driver roles', async () => {
    const service = makeRouteService();
    const app = makeApp(service);

    const anonymous = await request(app).get('/api/v1/communications/threads');
    expect(anonymous.status).toBe(401);

    const forbidden = await request(makeApp(service, { role: 'operator' }))
      .get('/api/v1/communications/threads')
      .set('Authorization', 'Bearer operator-token');
    expect(forbidden.status).toBe(403);
    expect(service.listThreads).not.toHaveBeenCalled();
  });

  it('allows an authenticated guest to access passenger communication threads', async () => {
    const service = makeRouteService();
    const response = await request(makeApp(service, { role: 'guest' }))
      .get('/api/v1/communications/threads')
      .set('Authorization', 'Bearer guest-token');

    expect(response.status).toBe(200);
    expect(service.listThreads).toHaveBeenCalledWith(guest, 20);
  });

  it('creates and lists only member threads using caller identity, with participant existence checks', async () => {
    const service = makeRouteService();
    const participantExists = jest.fn(async () => true);
    const app = makeApp(service, { participantExists });

    const created = await request(app)
      .post('/api/v1/communications/threads')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'thread-key-1')
      .send({
        thread_type: 'direct',
        participants: [{ id: driver.id, role: driver.role }],
      });

    expect(created.status).toBe(201);
    expect(service.createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        creator: client,
        participants: [driver],
        idempotencyKey: 'thread-key-1',
      }),
    );
    expect(participantExists).toHaveBeenCalledWith(driver);
    expect(created.body.thread.thread_id).toBe(thread.threadId);

    const listed = await request(app)
      .get('/api/v1/communications/threads?limit=10')
      .set('Authorization', 'Bearer client-token');
    expect(listed.status).toBe(200);
    expect(listed.body.threads[0]).toMatchObject({
      thread_id: thread.threadId,
    });
    expect(listed.body.threads[0].participants).toEqual(
      expect.arrayContaining([expect.objectContaining({ participant_id: client.id })]),
    );

    const missingTarget = await request(
      makeApp(service, { participantExists: async () => false }),
    )
      .post('/api/v1/communications/threads')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'thread-key-2')
      .send({ participants: [{ id: driver.id, role: driver.role }] });
    expect(missingTarget.status).toBe(404);
  });

  it('sends idempotent messages and serializes server receipt timestamps', async () => {
    const service = makeRouteService();
    const app = makeApp(service);
    const sent = await request(app)
      .post(`/api/v1/communications/threads/${thread.threadId}/messages`)
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'message-key-1')
      .send({
        recipient_id: driver.id,
        recipient_role: driver.role,
        channel: 'sms',
        body: 'Meet at the clinic.',
        locale: 'en-KE',
        dialect_tag: 'sw-CD',
      });

    expect(sent.status).toBe(200);
    expect(service.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        sender: client,
        idempotencyKey: 'message-key-1',
        channel: 'sms',
        locale: 'en-KE',
        dialectTag: 'sw-CD',
      }),
    );
    expect(sent.body.message).toMatchObject({
      message_id: message.messageId,
      delivered_at: null,
      read_at: null,
    });
    expect(sent.body.fallback.sms.length).toBeLessThanOrEqual(160);
    const replay = await request(app)
      .post(`/api/v1/communications/threads/${thread.threadId}/messages`)
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'message-key-1')
      .send({
        recipient_id: driver.id,
        recipient_role: driver.role,
        channel: 'sms',
        body: 'Meet at the clinic.',
        locale: 'en-KE',
        dialect_tag: 'sw-CD',
      });
    expect(replay.status).toBe(200);
    expect(replay.body.message.message_id).toBe(sent.body.message.message_id);
    expect(service.sendMessage).toHaveBeenCalledTimes(2);

    const delivered = await request(app)
      .post(`/api/v1/communications/messages/${message.messageId}/delivered`)
      .set('Authorization', 'Bearer driver-token');
    expect(delivered.status).toBe(200);
    expect(delivered.body.receipt).toMatchObject({
      message_id: message.messageId,
      participant_id: driver.id,
      delivered_at: createdAt.toISOString(),
      read_at: null,
    });
    const read = await request(app)
      .post(`/api/v1/communications/messages/${message.messageId}/read`)
      .set('Authorization', 'Bearer driver-token');
    expect(read.status).toBe(200);
    expect(read.body.receipt.read_at).toBe(createdAt.toISOString());
  });

  it('routes voice-note metadata, locale translation, and masked-call fallbacks without media payloads', async () => {
    const service = makeRouteService();
    const app = makeApp(service);
    const voice = await request(app)
      .post(`/api/v1/communications/threads/${thread.threadId}/messages`)
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'voice-key-1')
      .send({
        message_type: 'voice_note',
        recipient_id: driver.id,
        recipient_role: driver.role,
        voice_note: {
          duration_seconds: 24,
          mime_type: 'audio/ogg',
          attachment_ref: 'asset_key_123',
        },
        locale: 'sw-KE',
      });
    expect(voice.status).toBe(200);
    expect(voice.body.message.voice_note).toEqual({
      duration_seconds: 24,
      mime_type: 'audio/ogg',
      attachment_ref: 'asset_key_123',
    });
    expect(service.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        messageType: 'voice_note',
        voiceNote: {
          durationSeconds: 24,
          mimeType: 'audio/ogg',
          attachmentRef: 'asset_key_123',
        },
      }),
    );

    const translated = await request(app)
      .post(`/api/v1/communications/threads/${thread.threadId}/translate`)
      .set('Authorization', 'Bearer client-token')
      .send({ text: 'Hello', source_locale: 'en', target_locale: 'sw' });
    expect(translated.status).toBe(200);
    expect(translated.body).toMatchObject({
      text: 'Habari',
      source_locale: 'en',
      target_locale: 'sw',
      translated: true,
      fallback: false,
    });

    const call = await request(app)
      .post(`/api/v1/communications/threads/${thread.threadId}/call-signals`)
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'call-key-1')
      .send({
        recipient_id: driver.id,
        recipient_role: driver.role,
        call_session_id: '323e4567-e89b-42d3-a456-426614174000',
        masked_contact_ref: 'relay_token_01',
        state: 'fallback',
        fallback_channel: 'sms',
      });
    expect(call.status).toBe(200);
    expect(call.body.message.call.masked_contact_ref).toBe('relay_token_01');
    expect(call.body.fallback.sms).not.toContain('relay_token_01');
    expect(call.body.fallback.ussd.length).toBeLessThanOrEqual(160);
  });

  it('applies the communication rate limit and keeps legacy routes/wire formats mounted', async () => {
    const service = makeRouteService();
    const limitedApp = makeApp(service, { limiter: true });
    const first = await request(limitedApp)
      .get('/api/v1/communications/threads')
      .set('Authorization', 'Bearer client-token');
    const limited = await request(limitedApp)
      .get('/api/v1/communications/threads')
      .set('Authorization', 'Bearer client-token');
    expect(first.status).toBe(200);
    expect(limited.status).toBe(429);

    const mountedUnauthenticated = await request(serverApp)
      .get('/api/v1/communications/threads');
    expect(mountedUnauthenticated.status).toBe(401);
    const root = await request(serverApp).get('/');
    expect(root.status).toBe(200);
    expect(root.body.message).toBe('KONA Transport OS API is running');

    const orderId = '123e4567-e89b-42d3-a456-426614174001';
    const actionWire = encodeActionToSMS(orderId, 'mileage_deduction', {
      actual_km: '1.250',
      phase: 'progress',
    });
    expect(decodeSMSToAction(actionWire)).toEqual({
      order_id: orderId,
      action_type: 'mileage_deduction',
      payload: { actual_km: '1.250', phase: 'progress' },
    });
  });
});

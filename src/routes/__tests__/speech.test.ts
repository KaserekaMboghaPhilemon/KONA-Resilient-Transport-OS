import express from 'express';
import request from 'supertest';
import { globalErrorHandler, notFoundHandler } from '../../middleware/errorHandler';
import {
  SpeechTranscriptionService,
  SpeechTranscriptionUnavailableError,
  type SpeechTranscriptionProvider,
} from '../../services/SpeechTranscriptionService';
import { createSpeechRouter } from '../speech';

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';

function createApp(service: SpeechTranscriptionService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.authIdentity = {
      userId: CLIENT_ID,
      role: 'client',
      deviceId: 'test-device',
      familyId: 'test-family',
      jti: 'test-jti',
    };
    next();
  });
  app.use('/api/v1/speech', createSpeechRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('speech transcription route', () => {
  it('returns a transcription for validated metadata', async () => {
    const service = new SpeechTranscriptionService({
      transcribe: jest.fn().mockResolvedValue({
        transcript: 'Nani Muthurwa',
        language: 'sw',
        confidence: 0.94,
        provider: 'test-provider',
        cached: false,
        fallbackUsed: false,
      }),
    });
    const response = await request(createApp(service))
      .post('/api/v1/speech/transcribe')
      .set('Authorization', 'Bearer client')
      .send({
        language: 'sw',
        dialect: 'sw-KE',
        audio: {
          attachment_ref: 'voice-note-123',
          mime_type: 'audio/mpeg',
          duration_seconds: 30,
        },
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      transcript: 'Nani Muthurwa',
      language: 'sw',
      confidence: 0.94,
    });
  });

  it('requires auth and rejects invalid audio metadata', async () => {
    const service = new SpeechTranscriptionService({
      transcribe: jest.fn(),
    });
    const app = express();
    app.use(express.json());
    app.use('/api/v1/speech', createSpeechRouter({ service }));
    app.use(notFoundHandler);
    app.use(globalErrorHandler);

    const anonymous = await request(app)
      .post('/api/v1/speech/transcribe')
      .send({
        language: 'sw',
        audio: {
          attachment_ref: 'voice-note-123',
          mime_type: 'audio/mpeg',
          duration_seconds: 30,
        },
      });
    expect(anonymous.status).toBe(401);

    const invalid = await request(createApp(service))
      .post('/api/v1/speech/transcribe')
      .set('Authorization', 'Bearer client')
      .send({
        language: 'sw',
        audio: {
          attachment_ref: 'data:audio/mpeg;base64,AAAA',
          mime_type: 'text/plain',
          duration_seconds: 301,
        },
      });
    expect(invalid.status).toBe(400);
  });

  it('returns 503 without a configured provider', async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.authIdentity = {
        userId: CLIENT_ID,
        role: 'client',
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      };
      next();
    });
    const unavailableProvider: SpeechTranscriptionProvider = {
      async transcribe() {
        throw new SpeechTranscriptionUnavailableError();
      },
    };
    app.use('/api/v1/speech', createSpeechRouter({ provider: unavailableProvider }));
    app.use(notFoundHandler);
    app.use(globalErrorHandler);

    const response = await request(app)
      .post('/api/v1/speech/transcribe')
      .set('Authorization', 'Bearer client')
      .send({
        language: 'sw',
        audio: {
          attachment_ref: 'voice-note-123',
          mime_type: 'audio/mpeg',
          duration_seconds: 30,
        },
      });
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('SPEECH_UNAVAILABLE');
  });
});

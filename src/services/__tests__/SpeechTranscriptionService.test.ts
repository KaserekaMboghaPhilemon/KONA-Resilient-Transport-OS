import {
  HttpSpeechTranscriptionProvider,
  SpeechTranscriptionService,
  SpeechTranscriptionUnavailableError,
} from '../SpeechTranscriptionService';

describe('SpeechTranscriptionService', () => {
  it('transcribes validated opaque attachment metadata', async () => {
    const provider = {
      transcribe: jest.fn().mockResolvedValue({
        transcript: 'Nani Muthurwa',
        confidence: 0.94,
        provider: 'test-provider',
        cached: false,
        fallbackUsed: false,
      }),
    };
    const service = new SpeechTranscriptionService(provider);

    await expect(service.transcribe({
      language: 'sw-KE',
      dialect: 'sw-KE',
      audio: {
        attachmentRef: 'voice_note_123',
        mimeType: 'audio/mpeg',
        durationSeconds: 30,
      },
    })).resolves.toEqual({
      status: 'ok',
      transcript: 'Nani Muthurwa',
      language: 'sw',
      confidence: 0.94,
      provider: 'test-provider',
      cached: false,
      fallbackUsed: false,
    });
  });

  it('rejects raw URLs, invalid MIME types and invalid durations', async () => {
    const service = new SpeechTranscriptionService({
      transcribe: jest.fn(),
    });

    await expect(service.transcribe({
      language: 'sw',
      audio: {
        attachmentRef: 'https://example.com/audio.mp3',
        mimeType: 'audio/mpeg',
        durationSeconds: 30,
      },
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    await expect(service.transcribe({
      language: 'sw',
      audio: {
        attachmentRef: 'opaque-ref',
        mimeType: 'text/plain',
        durationSeconds: 30,
      },
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });

    await expect(service.transcribe({
      language: 'sw',
      audio: {
        attachmentRef: 'opaque-ref',
        mimeType: 'audio/ogg',
        durationSeconds: 301,
      },
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('maps provider failure to a retryable unavailable error', async () => {
    const service = new SpeechTranscriptionService({
      transcribe: jest.fn().mockRejectedValue(new Error('provider unavailable')),
    });

    await expect(service.transcribe({
      language: 'sw',
      audio: {
        attachmentRef: 'opaque-ref',
        mimeType: 'audio/ogg',
        durationSeconds: 12,
      },
    })).rejects.toBeInstanceOf(SpeechTranscriptionUnavailableError);
  });

  it('calls configured HTTP provider without sending raw audio', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        transcript: 'Nani',
        confidence: 0.8,
        provider: 'http-provider',
        cached: false,
        fallback_used: false,
      }),
    });
    const provider = new HttpSpeechTranscriptionProvider({
      url: 'https://provider.internal/transcribe',
      secret: 'server-secret',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await provider.transcribe({
      language: 'sw',
      dialect: 'sw-KE',
      audio: {
        attachmentRef: 'opaque-ref',
        mimeType: 'audio/ogg',
        durationSeconds: 12,
      },
      timeoutMs: 100,
    });

    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(JSON.stringify(init.body)).not.toContain('base64');
    expect(JSON.stringify(init.body)).not.toContain('data:');
    expect(JSON.stringify(init.body)).toContain('opaque-ref');
  });
});

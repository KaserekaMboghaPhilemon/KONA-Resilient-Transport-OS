import { HttpValidationError } from '../middleware/errorHandler';

export interface SpeechAudioMetadata {
  attachmentRef: string;
  mimeType: string;
  durationSeconds: number;
}

export interface SpeechTranscriptionInput {
  language: string;
  dialect?: string;
  audio: SpeechAudioMetadata;
}

export interface SpeechTranscriptionResult {
  status: 'ok';
  transcript: string;
  language: string;
  confidence: number | null;
  provider: string;
  cached: boolean;
  fallbackUsed: boolean;
}

export interface SpeechTranscriptionProviderInput extends SpeechTranscriptionInput {
  timeoutMs: number;
}

export interface SpeechTranscriptionProvider {
  transcribe(
    input: SpeechTranscriptionProviderInput,
  ): Promise<Omit<SpeechTranscriptionResult, 'status' | 'language'>>;
}

export class SpeechTranscriptionUnavailableError extends Error {
  constructor(message = 'Speech transcription is temporarily unavailable.') {
    super(message);
    this.name = 'SpeechTranscriptionUnavailableError';
  }
}

const SUPPORTED_MIME_PATTERN = /^audio\/[a-z0-9][a-z0-9.+-]*$/i;
const OPAQUE_ATTACHMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

export class SpeechTranscriptionService {
  constructor(
    private readonly provider: SpeechTranscriptionProvider,
    private readonly timeoutMs = 15_000,
  ) {}

  async transcribe(input: SpeechTranscriptionInput): Promise<SpeechTranscriptionResult> {
    const language =
      typeof input.language === 'string'
        ? input.language.trim().toLowerCase().split('-')[0]
        : '';
    if (!language || language.length > 16) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'language must be a supported, non-empty locale code.',
        { field: 'language' },
      );
    }

    const dialect =
      input.dialect === undefined
        ? undefined
        : typeof input.dialect === 'string'
          ? input.dialect.trim()
          : '';
    if (dialect !== undefined && (!dialect || dialect.length > 64)) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'dialect must be a non-empty locale tag.',
        { field: 'dialect' },
      );
    }

    const attachmentRef = input.audio?.attachmentRef?.trim();
    if (
      !attachmentRef ||
      !OPAQUE_ATTACHMENT_PATTERN.test(attachmentRef) ||
      /^https?:\/\//i.test(attachmentRef) ||
      /^data:/i.test(attachmentRef)
    ) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'audio.attachment_ref must be an opaque media reference.',
        { field: 'audio.attachment_ref' },
      );
    }

    const mimeType = input.audio?.mimeType?.trim().toLowerCase();
    if (!mimeType || !SUPPORTED_MIME_PATTERN.test(mimeType) || mimeType.length > 64) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'audio.mime_type must be a valid audio MIME type.',
        { field: 'audio.mime_type' },
      );
    }
    if (!Number.isInteger(input.audio?.durationSeconds) ||
        input.audio.durationSeconds < 1 ||
        input.audio.durationSeconds > 300) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'audio.duration_seconds must be an integer from 1 to 300.',
        { field: 'audio.duration_seconds' },
      );
    }

    try {
      const result = await this.provider.transcribe({
        language,
        ...(dialect ? { dialect } : {}),
        audio: {
          attachmentRef,
          mimeType,
          durationSeconds: input.audio.durationSeconds,
        },
        timeoutMs: this.timeoutMs,
      });
      if (
        typeof result.transcript !== 'string' ||
        result.transcript.trim().length === 0 ||
        typeof result.provider !== 'string' ||
        result.provider.trim().length === 0
      ) {
        throw new SpeechTranscriptionUnavailableError();
      }
      const confidence =
        result.confidence === null ||
        (typeof result.confidence === 'number' &&
          Number.isFinite(result.confidence) &&
          result.confidence >= 0 &&
          result.confidence <= 1)
          ? result.confidence
          : null;
      return {
        status: 'ok',
        transcript: result.transcript.trim(),
        language,
        confidence,
        provider: result.provider,
        cached: result.cached === true,
        fallbackUsed: result.fallbackUsed === true,
      };
    } catch (error) {
      if (error instanceof SpeechTranscriptionUnavailableError) throw error;
      throw new SpeechTranscriptionUnavailableError();
    }
  }
}

export class HttpSpeechTranscriptionProvider implements SpeechTranscriptionProvider {
  constructor(
    private readonly options: {
      url: string;
      secret?: string;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async transcribe(
    input: SpeechTranscriptionProviderInput,
  ): Promise<Omit<SpeechTranscriptionResult, 'status' | 'language'>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const response = await (this.options.fetchImpl ?? fetch)(
        this.options.url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(this.options.secret
              ? { Authorization: `Bearer ${this.options.secret}` }
              : {}),
          },
          body: JSON.stringify({
            language: input.language,
            ...(input.dialect ? { dialect: input.dialect } : {}),
            audio: input.audio,
          }),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        throw new SpeechTranscriptionUnavailableError();
      }
      const body = await response.json() as {
        transcript?: unknown;
        confidence?: unknown;
        provider?: unknown;
        cached?: unknown;
        fallback_used?: unknown;
      };
      return {
        transcript: typeof body.transcript === 'string' ? body.transcript : '',
        confidence: typeof body.confidence === 'number' ? body.confidence : null,
        provider: typeof body.provider === 'string' ? body.provider : 'configured-provider',
        cached: body.cached === true,
        fallbackUsed: body.fallback_used === true,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

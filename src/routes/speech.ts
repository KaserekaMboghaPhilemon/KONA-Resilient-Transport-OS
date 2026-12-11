import { Router, type Request, type Response } from 'express';
import { authorizeRole } from '../middleware/authorizeRole';
import {
  HttpValidationError,
  requireNonEmptyString,
} from '../middleware/errorHandler';
import {
  HttpSpeechTranscriptionProvider,
  SpeechTranscriptionService,
  SpeechTranscriptionUnavailableError,
  type SpeechTranscriptionProvider,
  type SpeechTranscriptionResult,
} from '../services/SpeechTranscriptionService';

const ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface SpeechRouterOptions {
  service?: SpeechTranscriptionService;
  provider?: SpeechTranscriptionProvider;
}

export function createSpeechRouter(options: SpeechRouterOptions = {}): ReturnType<typeof Router> {
  const router = Router();
  const configuredProvider =
    options.provider ??
    (process.env.KONA_SPEECH_PROVIDER_URL?.trim()
      ? new HttpSpeechTranscriptionProvider({
          url: process.env.KONA_SPEECH_PROVIDER_URL.trim(),
          secret: process.env.KONA_SPEECH_PROVIDER_SECRET?.trim(),
        })
      : undefined);

  const unavailableProvider: SpeechTranscriptionProvider = {
    async transcribe(): Promise<Omit<SpeechTranscriptionResult, 'status' | 'language'>> {
      throw new SpeechTranscriptionUnavailableError();
    },
  };

  const service =
    options.service ??
    new SpeechTranscriptionService(configuredProvider ?? unavailableProvider);

  router.post(
    '/transcribe',
    authorizeRole({ allowedRoles: ROLES }),
    async (request: Request, response: Response): Promise<void> => {
      if (!isRecord(request.body)) {
        throw new HttpValidationError(
          400,
          'VALIDATION_ERROR',
          'A JSON request body is required.',
          { field: 'body' },
        );
      }
      const body = request.body;
      const audio = isRecord(body.audio) ? body.audio : null;
      if (!audio) {
        throw new HttpValidationError(
          400,
          'VALIDATION_ERROR',
          'audio must be an object.',
          { field: 'audio' },
        );
      }
      try {
        const result = await service.transcribe({
          language: requireNonEmptyString(body.language, 'language'),
          ...(body.dialect === undefined
            ? {}
            : { dialect: requireNonEmptyString(body.dialect, 'dialect') }),
          audio: {
            attachmentRef: requireNonEmptyString(
              audio.attachment_ref,
              'audio.attachment_ref',
            ),
            mimeType: requireNonEmptyString(audio.mime_type, 'audio.mime_type'),
            durationSeconds: typeof audio.duration_seconds === 'number'
              ? audio.duration_seconds
              : NaN,
          },
        });
        response.status(200).json(result);
      } catch (error) {
        if (error instanceof SpeechTranscriptionUnavailableError) {
          response.status(503).json({
            status: 'error',
            code: 'SPEECH_UNAVAILABLE',
            message: error.message,
          });
          return;
        }
        throw error;
      }
    },
  );

  return router;
}

export default createSpeechRouter();

import type { NormalizedError } from './errors';
import { normalizeClientError, normalizeHttpError } from './errors';
import { validateIdempotencyKey } from './idempotency';
import {
  reuseOrCreateIdempotencyKey,
  type IdempotencyPersistence,
} from './idempotency';
import type { SessionManager } from './sessionManager';
import type {
  AuthIdentity,
  ComplaintCategory,
  ComplaintSeverity,
  GuestSession,
  HelplineSession,
  PaymentCheckoutRequest,
  PaymentIntent,
  PlatformComplaint,
  PassengerBookingRequest,
  PassengerOrder,
  PassengerOrderRequestEnvelope,
  PassengerQuote,
  PickupEtaResponse,
  SpeechTranscriptionResponse,
  TranslationResult,
} from './types';
import { endpoints } from './endpoints';

export interface HttpTransportResponse {
  ok: boolean;
  status: number;
  statusText?: string;
  json(): Promise<unknown>;
  text(): Promise<string>;
  headers?: { get(name: string): string | null };
}

export type HttpTransport = (
  url: string,
  init: RequestInit,
) => Promise<HttpTransportResponse>;

export interface ApiClientOptions {
  baseUrl: string;
  sessionManager?: SessionManager;
  transport?: HttpTransport;
  timeoutMs?: number;
  idempotencyPersistence?: IdempotencyPersistence;
}

export interface ApiRequestOptions {
  headers?: Record<string, string>;
  body?: unknown;
  idempotencyKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

class MemoryIdempotencyPersistence implements IdempotencyPersistence {
  private readonly values = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

export class ApiClientError extends Error {
  constructor(public readonly normalized: NormalizedError) {
    super(normalized.error.message);
    this.name = 'ApiClientError';
  }
}

export class ApiClient {
  private readonly baseUrl: string;
  private readonly sessionManager?: SessionManager;
  private readonly transport: HttpTransport;
  private readonly timeoutMs: number;
  private readonly idempotencyPersistence: IdempotencyPersistence;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.sessionManager = options.sessionManager;
    this.transport =
      options.transport ??
      ((url, init) =>
        globalThis.fetch(url, init) as Promise<HttpTransportResponse>);
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.idempotencyPersistence =
      options.idempotencyPersistence ?? new MemoryIdempotencyPersistence();
  }

  get<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    return this.request<T>('GET', path, options);
  }

  post<T>(
    path: string,
    body?: unknown,
    options: ApiRequestOptions = {},
  ): Promise<T> {
    return this.request<T>('POST', path, { ...options, body });
  }

  put<T>(
    path: string,
    body?: unknown,
    options: ApiRequestOptions = {},
  ): Promise<T> {
    return this.request<T>('PUT', path, { ...options, body });
  }

  patch<T>(
    path: string,
    body?: unknown,
    options: ApiRequestOptions = {},
  ): Promise<T> {
    return this.request<T>('PATCH', path, { ...options, body });
  }

  delete<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    return this.request<T>('DELETE', path, options);
  }

  async getSessionRole(): Promise<'guest' | 'client' | 'driver' | 'admin' | 'operator' | null> {
    const token = await this.sessionManager?.getAccessToken();
    if (!token) return null;
    const session = await this.sessionManager?.getSession();
    return session?.identity.role ?? null;
  }

  async getSessionIdentity(): Promise<AuthIdentity | null> {
    const token = await this.sessionManager?.getAccessToken();
    if (!token) return null;
    const session = await this.sessionManager?.getSession();
    return session?.identity ?? null;
  }

  async createGuestSession(input: {
    preferredLocale: string;
    phoneE164?: string | null;
  }): Promise<GuestSession> {
    if (!this.sessionManager) {
      throw new Error(
        'Guest session creation requires a secure SessionManager adapter.',
      );
    }
    const deviceId = await this.sessionManager.getOrCreateDeviceId();
    const response = await this.post<{
      status: 'ok';
      guest_session: GuestSession;
      access_token: string;
      refresh_token?: string;
      refresh_expires_at?: string;
    }>(endpoints.accounts.guestSessions, {
      device_id: deviceId,
      preferred_locale: input.preferredLocale,
      ...(input.phoneE164 !== undefined
        ? { phone_e164: input.phoneE164 }
        : {}),
    });
    await this.sessionManager.persistGuestSession(
      response.access_token,
      response.guest_session,
      response.refresh_token,
      response.refresh_expires_at
        ? Date.parse(response.refresh_expires_at)
        : undefined,
    );
    return response.guest_session;
  }

  async createPassengerQuote(
    booking: PassengerBookingRequest,
  ): Promise<{ status: 'ok'; quote: PassengerQuote }> {
    return this.post(endpoints.passenger.quotes, booking);
  }

  async createPassengerOrder(
    booking: PassengerBookingRequest,
    idempotencyKey?: string,
  ): Promise<{ status: 'ok'; order: PassengerOrder }> {
    const envelope: PassengerOrderRequestEnvelope = {
      action_type: 'CREATE_TRIP',
      payload: booking,
    };
    return this.post(
      endpoints.passenger.orders,
      envelope,
      idempotencyKey ? { idempotencyKey } : {},
    );
  }

  async translateText(input: {
    text: string;
    targetLocale: string;
    sourceLocale?: string;
  }): Promise<{ status: 'ok'; results: TranslationResult[] }> {
    return this.post(endpoints.i18n.translate, {
      text: input.text,
      target_locale: input.targetLocale,
      ...(input.sourceLocale ? { source_locale: input.sourceLocale } : {}),
    });
  }

  async getPickupEta(tripId: string): Promise<PickupEtaResponse> {
    return this.get(endpoints.telemetry.pickupEta(encodeURIComponent(tripId)));
  }

  async getPassengerOrder(
    orderId: string,
  ): Promise<{ status: 'ok'; order: PassengerOrder }> {
    return this.get(endpoints.passenger.order(encodeURIComponent(orderId)));
  }

  async cancelPassengerOrder(
    orderId: string,
  ): Promise<{ status: 'ok'; order: PassengerOrder }> {
    return this.post(endpoints.passenger.cancelOrder(encodeURIComponent(orderId)));
  }

  async createPaymentIntent(
    request: PaymentCheckoutRequest,
  ): Promise<{ status: 'ok'; intent: PaymentIntent }> {
    if (!request.payerPhoneE164) {
      throw new TypeError('A verified payer phone number is required for M-Pesa checkout.');
    }
    return this.post(
      endpoints.payments.checkoutStk,
      {
        purpose: request.purpose,
        payer_phone_e164: request.payerPhoneE164,
        amount_minor: request.amountMinor,
        currency: request.currency,
        order_id: request.orderId,
      },
      request.idempotencyKey
        ? { idempotencyKey: request.idempotencyKey }
        : {},
    );
  }

  async reconcilePaymentIntent(
    intentId: string,
  ): Promise<{ status: 'ok'; intent: PaymentIntent }> {
    return this.post(
      endpoints.payments.reconcileIntent(encodeURIComponent(intentId)),
    );
  }

  async getPaymentIntent(
    intentId: string,
  ): Promise<{ status: 'ok'; intent: PaymentIntent }> {
    return this.get(endpoints.payments.intent(encodeURIComponent(intentId)));
  }

  async transcribeSpeech(input: {
    language: string;
    dialect?: string;
    audio: {
      attachmentRef: string;
      mimeType: string;
      durationSeconds: number;
    };
  }): Promise<SpeechTranscriptionResponse> {
    return this.post(
      endpoints.speech.transcribe,
      {
        language: input.language,
        ...(input.dialect ? { dialect: input.dialect } : {}),
        audio: {
          attachment_ref: input.audio.attachmentRef,
          mime_type: input.audio.mimeType,
          duration_seconds: input.audio.durationSeconds,
        },
      },
    );
  }

  async initiatePassengerSos(input: {
    orderId?: string;
    locale?: string;
  } = {}): Promise<{ status: 'ok'; session: HelplineSession }> {
    return this.post(endpoints.helpline.sessions, {
      ...(input.orderId ? { order_id: input.orderId } : {}),
      ...(input.locale ? { locale: input.locale } : {}),
      urgency: 'sos',
    });
  }

  async submitComplaint(input: {
    category: ComplaintCategory;
    description: string;
    orderId?: string;
    severity?: ComplaintSeverity;
    sourceLocale?: string;
  }): Promise<{ status: 'ok'; complaint: PlatformComplaint }> {
    return this.post(endpoints.helpline.complaints, {
      category: input.category,
      description: input.description,
      ...(input.orderId ? { order_id: input.orderId } : {}),
      ...(input.severity ? { severity: input.severity } : {}),
      ...(input.sourceLocale ? { source_locale: input.sourceLocale } : {}),
    });
  }

  async refreshSession(refreshToken: string): Promise<{
    access_token: string;
    access_expires_at: string;
    refresh_token: string;
    refresh_expires_at: string;
    session: AuthIdentity;
  }> {
    const response = await this.transport(
      `${this.baseUrl}${endpoints.accounts.refreshSession}`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
      },
    );
    if (!response.ok || response.status < 200 || response.status >= 300) {
      const normalized = await normalizeHttpError(response);
      throw new ApiClientError(normalized);
    }
    return (await response.json()) as {
      access_token: string;
      access_expires_at: string;
      refresh_token: string;
      refresh_expires_at: string;
      session: AuthIdentity;
    };
  }

  async logoutSession(): Promise<void> {
    const token = await this.sessionManager?.getAccessToken();
    if (!token) return;
    const response = await this.transport(
      `${this.baseUrl}${endpoints.accounts.logoutSession}`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      },
    );
    if (!response.ok || response.status < 200 || response.status >= 300) {
      const normalized = await normalizeHttpError(response);
      throw new ApiClientError(normalized);
    }
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    options: ApiRequestOptions,
  ): Promise<T> {
    const controller = new AbortController();
    const externalSignal = options.signal;
    if (externalSignal) {
      externalSignal.addEventListener(
        'abort',
        () => controller.abort(),
        { once: true },
      );
    }
    const timeout = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? this.timeoutMs,
    );
    try {
      const token = await this.sessionManager?.getAccessToken();
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...options.headers,
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';

      let idempotencyKey: string | undefined;
      if (method !== 'GET') {
        idempotencyKey = options.idempotencyKey
          ? validateIdempotencyKey(options.idempotencyKey)
          : await reuseOrCreateIdempotencyKey({
              scope: this.baseUrl,
              operation: `${method}:${path}`,
              payload: options.body ?? null,
              persistence: this.idempotencyPersistence,
            });
        headers['Idempotency-Key'] = idempotencyKey;
      }

      const send = async (requestHeaders: Record<string, string>) =>
        this.transport(
        `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`,
        {
          method,
          headers: requestHeaders,
          body: options.body === undefined
            ? undefined
            : JSON.stringify(options.body),
          signal: controller.signal,
        },
      );

      let response = await send(headers);
      if (
        response.status === 401 &&
        path !== endpoints.accounts.refreshSession &&
        path !== endpoints.accounts.logoutSession &&
        this.sessionManager
      ) {
        try {
          await this.sessionManager.renewSession();
        } catch {
          const normalized = await normalizeHttpError(response);
          throw new ApiClientError(normalized);
        }
        const renewedToken = await this.sessionManager.getAccessToken();
        const retryHeaders: Record<string, string> = {
          ...headers,
          ...(renewedToken
            ? { Authorization: `Bearer ${renewedToken}` }
            : {}),
        };
        if (idempotencyKey) retryHeaders['Idempotency-Key'] = idempotencyKey;
        response = await send(retryHeaders);
      }

      if (response.status === 401) {
        await this.sessionManager?.handle401();
      }
      if (!response.ok || response.status < 200 || response.status >= 300) {
        const normalized = await normalizeHttpError(response);
        throw new ApiClientError(normalized);
      }

      if (response.status === 204) return undefined as T;
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof ApiClientError) throw error;
      const normalized = normalizeClientError(error);
      throw new ApiClientError(normalized);
    } finally {
      clearTimeout(timeout);
    }
  }
}

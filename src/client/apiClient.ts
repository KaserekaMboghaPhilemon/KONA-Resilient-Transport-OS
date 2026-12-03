import type { NormalizedError } from './errors';
import { normalizeClientError, normalizeHttpError } from './errors';
import { validateIdempotencyKey } from './idempotency';
import {
  reuseOrCreateIdempotencyKey,
  type IdempotencyPersistence,
} from './idempotency';
import type { SessionManager } from './sessionManager';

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
        () => controller.abort(externalSignal.reason),
        { once: true },
      );
    }
    const timeout = setTimeout(
      () => controller.abort(new Error('Request timed out')),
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

      if (method !== 'GET') {
        const idempotencyKey = options.idempotencyKey
          ? validateIdempotencyKey(options.idempotencyKey)
          : await reuseOrCreateIdempotencyKey({
              scope: this.baseUrl,
              operation: `${method}:${path}`,
              payload: options.body ?? null,
              persistence: this.idempotencyPersistence,
            });
        headers['Idempotency-Key'] = idempotencyKey;
      }

      const response = await this.transport(
        `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`,
        {
          method,
          headers,
          body: options.body === undefined
            ? undefined
            : JSON.stringify(options.body),
          signal: controller.signal,
        },
      );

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

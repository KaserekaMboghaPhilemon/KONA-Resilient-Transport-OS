import { Platform } from 'react-native';
import { ApiClient } from '../../client/apiClient';
import { OfflineStore } from '../../client/offlineStore';
import {
  ExpoSecureStoreAdapter,
  SessionManager,
  type SecureStorageAdapter,
} from '../../client/sessionManager';
import { resolveApiBaseUrl } from '../../services/ApiConfig';
import { SqliteOfflineStorageAdapter } from '../../storage/sqlite/sqliteAdapter';
import type {
  CachedEntity,
  OfflineStorageAdapter,
  OutboxRecord,
  OutboxState,
} from '../../storage/storeTypes';

const WEB_OUTBOX_KEY = 'kona.fresh-ui.outbox.v1';
const WEB_ENTITIES_KEY = 'kona.fresh-ui.entities.v1';
const WEB_SECURE_PREFIX = 'kona.fresh-ui.secure.';

export interface KonaRuntime {
  apiClient: ApiClient | null;
  configurationError: string | null;
  offlineStore: OfflineStore;
  offlineStorage: OfflineStorageAdapter;
  sessionManager: SessionManager;
}

class WebStorageAdapter implements SecureStorageAdapter {
  async getItem(key: string): Promise<string | null> {
    return getBrowserStorage().getItem(`${WEB_SECURE_PREFIX}${key}`);
  }

  async setItem(key: string, value: string): Promise<void> {
    getBrowserStorage().setItem(`${WEB_SECURE_PREFIX}${key}`, value);
  }

  async deleteItem(key: string): Promise<void> {
    getBrowserStorage().removeItem(`${WEB_SECURE_PREFIX}${key}`);
  }
}

export class WebOfflineStorageAdapter implements OfflineStorageAdapter {
  async initialize(): Promise<void> {
    getBrowserStorage();
  }

  async close(): Promise<void> {}

  async addOutbox(record: OutboxRecord): Promise<void> {
    const records = readOutboxRecords();
    if (records.some((item) => item.idempotency_key === record.idempotency_key)) {
      throw new Error('Outbox idempotency_key must be unique.');
    }
    records.push(record);
    writeBrowserValue(WEB_OUTBOX_KEY, records);
  }

  async getOutbox(idempotencyKey: string): Promise<OutboxRecord | null> {
    return readOutboxRecords().find(
      (record) => record.idempotency_key === idempotencyKey,
    ) ?? null;
  }

  async listOutbox(states?: OutboxState[]): Promise<OutboxRecord[]> {
    const allowed = states ? new Set(states) : null;
    return readOutboxRecords()
      .filter((record) => !allowed || allowed.has(record.state))
      .sort((left, right) => left.sequence - right.sequence);
  }

  async updateOutbox(
    idempotencyKey: string,
    patch: Partial<OutboxRecord>,
  ): Promise<void> {
    const records = readOutboxRecords();
    const index = records.findIndex(
      (record) => record.idempotency_key === idempotencyKey,
    );
    if (index < 0) return;
    records[index] = {
      ...records[index],
      ...patch,
      updated_at: Date.now(),
    };
    writeBrowserValue(WEB_OUTBOX_KEY, records);
  }

  async putEntity(
    entityType: string,
    entityKey: string,
    value: unknown,
  ): Promise<void> {
    const entities = readEntities();
    const key = entityKeyFor(entityType, entityKey);
    entities[key] = {
      entity_type: entityType,
      entity_key: entityKey,
      value,
      updated_at: Date.now(),
    };
    writeBrowserValue(WEB_ENTITIES_KEY, entities);
  }

  async getEntity(
    entityType: string,
    entityKey: string,
  ): Promise<unknown | null> {
    return readEntities()[entityKeyFor(entityType, entityKey)]?.value ?? null;
  }

  async getEntities(entityType: string): Promise<CachedEntity[]> {
    return Object.values(readEntities()).filter(
      (entity) => entity.entity_type === entityType,
    );
  }

  async deleteEntity(entityType: string, entityKey: string): Promise<void> {
    const entities = readEntities();
    delete entities[entityKeyFor(entityType, entityKey)];
    writeBrowserValue(WEB_ENTITIES_KEY, entities);
  }
}

let runtimePromise: Promise<KonaRuntime> | undefined;

export function getKonaRuntime(): Promise<KonaRuntime> {
  runtimePromise ??= initializeKonaRuntime();
  return runtimePromise;
}

async function initializeKonaRuntime(): Promise<KonaRuntime> {
  const sessionStorage: SecureStorageAdapter =
    Platform.OS === 'web'
      ? new WebStorageAdapter()
      : new ExpoSecureStoreAdapter();
  const sessionManager = new SessionManager(sessionStorage);
  const offlineStorage: OfflineStorageAdapter =
    Platform.OS === 'web'
      ? new WebOfflineStorageAdapter()
      : new SqliteOfflineStorageAdapter();
  await offlineStorage.initialize();

  let apiClient: ApiClient | null = null;
  let configurationError: string | null = null;
  try {
    apiClient = new ApiClient({
      baseUrl: resolveApiBaseUrl(),
      sessionManager,
      idempotencyPersistence: {
        get: (key) => sessionStorage.getItem(`idempotency.${key}`),
        set: (key, value) => sessionStorage.setItem(`idempotency.${key}`, value),
      },
    });
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('[ApiConfig]')) {
      throw error;
    }
    configurationError = error.message;
  }

  const offlineStore = new OfflineStore({
    storage: offlineStorage,
    sessionManager,
    apiClient: {
      post: (path, body, options) => requireApiClient(apiClient, configurationError).post(path, body, options),
      put: (path, body, options) => requireApiClient(apiClient, configurationError).put(path, body, options),
      patch: (path, body, options) => requireApiClient(apiClient, configurationError).patch(path, body, options),
      delete: (path, options) => requireApiClient(apiClient, configurationError).delete(path, options),
    },
  });

  sessionManager.setRefreshExecutor(async (refreshToken) => {
    const liveApiClient = requireApiClient(apiClient, configurationError);
    const renewed = await liveApiClient.refreshSession(refreshToken);
    const renewedExpiresAt = Date.parse(renewed.access_expires_at);
    const refreshExpiresAt = Date.parse(renewed.refresh_expires_at);
    if (!Number.isFinite(renewedExpiresAt) || !Number.isFinite(refreshExpiresAt)) {
      throw new TypeError('The renewed session has invalid expiry timestamps.');
    }
    return {
      accessToken: renewed.access_token,
      accessExpiresAt: renewedExpiresAt,
      refreshToken: renewed.refresh_token,
      refreshExpiresAt,
      identity: renewed.session,
    };
  });
  sessionManager.setLogoutExecutor(async () => {
    await requireApiClient(apiClient, configurationError).logoutSession();
  });

  return {
    apiClient,
    configurationError,
    offlineStore,
    offlineStorage,
    sessionManager,
  };
}

function requireApiClient(
  apiClient: ApiClient | null,
  configurationError: string | null,
): ApiClient {
  if (apiClient) return apiClient;
  throw new Error(
    configurationError ?? 'The KONA API client is not configured.',
  );
}

function getBrowserStorage(): Storage {
  if (typeof globalThis.localStorage === 'undefined') {
    throw new Error('Persistent browser storage is unavailable.');
  }
  return globalThis.localStorage;
}

function readOutboxRecords(): OutboxRecord[] {
  const parsed = readBrowserValue(WEB_OUTBOX_KEY);
  if (parsed === null) return [];
  if (!Array.isArray(parsed) || !parsed.every(isOutboxRecord)) {
    throw new TypeError('Persistent browser outbox data is invalid.');
  }
  return parsed;
}

function readEntities(): Record<string, CachedEntity> {
  const parsed = readBrowserValue(WEB_ENTITIES_KEY);
  if (parsed === null) return {};
  if (
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    !Object.values(parsed).every(isCachedEntity)
  ) {
    throw new TypeError('Persistent browser cache data is invalid.');
  }
  return parsed as Record<string, CachedEntity>;
}

function readBrowserValue(key: string): unknown | null {
  const value = getBrowserStorage().getItem(key);
  return value === null ? null : JSON.parse(value);
}

function writeBrowserValue(key: string, value: unknown): void {
  getBrowserStorage().setItem(key, JSON.stringify(value));
}

function isOutboxRecord(value: unknown): value is OutboxRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.sequence === 'number' &&
    typeof record.idempotency_key === 'string' &&
    (record.method === 'POST' ||
      record.method === 'PUT' ||
      record.method === 'PATCH' ||
      record.method === 'DELETE') &&
    typeof record.url === 'string' &&
    (record.state === 'pending' ||
      record.state === 'retrying' ||
      record.state === 'synced' ||
      record.state === 'failed') &&
    typeof record.retry_count === 'number' &&
    typeof record.created_at === 'number' &&
    typeof record.updated_at === 'number' &&
    (record.next_attempt_at === null ||
      typeof record.next_attempt_at === 'number') &&
    (record.last_error === null || typeof record.last_error === 'string')
  );
}

function isCachedEntity(value: unknown): value is CachedEntity {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const entity = value as Record<string, unknown>;
  return (
    typeof entity.entity_type === 'string' &&
    typeof entity.entity_key === 'string' &&
    typeof entity.updated_at === 'number' &&
    Object.prototype.hasOwnProperty.call(entity, 'value')
  );
}

function entityKeyFor(entityType: string, entityKey: string): string {
  return `${entityType}:${entityKey}`;
}

import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireE164Phone,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';
import {
  AuthSessionService,
  type IssueSessionInput,
} from './AuthSessionService';

export type AccountProfileRole = 'client' | 'driver' | 'admin' | 'operator';
export type AccountVerificationStatus =
  | 'unverified'
  | 'pending'
  | 'verified'
  | 'suspended';

export interface GuestSession {
  guest_session_id: string;
  device_id: string;
  phone_e164: string | null;
  preferred_locale: string;
  active_order_id: string | null;
  converted_client_id: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface AccountProfile {
  subject_id: string;
  subject_role: AccountProfileRole;
  preferred_locale: string;
  dialect_tag: string | null;
  verification_status: AccountVerificationStatus;
  metadata_json: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

export interface CreateGuestSessionInput {
  device_id: string;
  phone_e164?: string | null;
  preferred_locale?: string;
}

export interface UpsertAccountProfileInput {
  subject_id: string;
  subject_role: AccountProfileRole;
  preferred_locale?: string;
  dialect_tag?: string | null;
  verification_status?: AccountVerificationStatus;
  metadata_json?: Record<string, unknown>;
}

export interface GuestProfileStore {
  insertGuestSession(session: GuestSession): Promise<void>;
  getGuestSession(guestSessionId: string): Promise<GuestSession | null>;
  convertGuestSession(
    guestSessionId: string,
    clientId: string,
    now: Date,
  ): Promise<
    | { status: 'converted'; session: GuestSession }
    | { status: 'missing' }
    | { status: 'expired' }
    | { status: 'conflict' }
  >;
  upsertAccountProfile(
    input: UpsertAccountProfileInput,
    now: Date,
  ): Promise<AccountProfile>;
  getAccountProfile(
    subjectId: string,
    subjectRole: AccountProfileRole,
  ): Promise<AccountProfile | null>;
}

export interface GuestProfileServiceOptions {
  store?: GuestProfileStore;
  authSessionService?: Pick<AuthSessionService, 'issueSession'>;
  clock?: () => Date;
}

export class InMemoryGuestProfileStore implements GuestProfileStore {
  private readonly guestSessions = new Map<string, GuestSession>();
  private readonly profiles = new Map<string, AccountProfile>();

  async insertGuestSession(session: GuestSession): Promise<void> {
    this.guestSessions.set(session.guest_session_id, cloneGuestSession(session));
  }

  async getGuestSession(guestSessionId: string): Promise<GuestSession | null> {
    const session = this.guestSessions.get(guestSessionId);
    return session ? cloneGuestSession(session) : null;
  }

  async convertGuestSession(
    guestSessionId: string,
    clientId: string,
    now: Date,
  ): Promise<
    | { status: 'converted'; session: GuestSession }
    | { status: 'missing' }
    | { status: 'expired' }
    | { status: 'conflict' }
  > {
    const session = this.guestSessions.get(guestSessionId);
    if (!session) return { status: 'missing' };
    if (session.expires_at.getTime() <= now.getTime()) return { status: 'expired' };
    if (session.converted_client_id && session.converted_client_id !== clientId) {
      return { status: 'conflict' };
    }

    session.converted_client_id = clientId;
    session.updated_at = new Date(now);
    this.guestSessions.set(guestSessionId, session);
    return { status: 'converted', session: cloneGuestSession(session) };
  }

  async upsertAccountProfile(
    input: UpsertAccountProfileInput,
    now: Date,
  ): Promise<AccountProfile> {
    const key = profileKey(input.subject_id, input.subject_role);
    const existing = this.profiles.get(key);
    const profile: AccountProfile = existing
      ? {
          ...existing,
          ...(input.preferred_locale !== undefined
            ? { preferred_locale: input.preferred_locale }
            : {}),
          ...(input.dialect_tag !== undefined ? { dialect_tag: input.dialect_tag } : {}),
          ...(input.verification_status !== undefined
            ? { verification_status: input.verification_status }
            : {}),
          ...(input.metadata_json !== undefined
            ? { metadata_json: { ...input.metadata_json } }
            : {}),
          updated_at: new Date(now),
        }
      : {
          subject_id: input.subject_id,
          subject_role: input.subject_role,
          preferred_locale: input.preferred_locale ?? 'en',
          dialect_tag: input.dialect_tag ?? null,
          verification_status: input.verification_status ?? 'unverified',
          metadata_json: { ...(input.metadata_json ?? {}) },
          created_at: new Date(now),
          updated_at: new Date(now),
        };
    this.profiles.set(key, profile);
    return cloneProfile(profile);
  }

  async getAccountProfile(
    subjectId: string,
    subjectRole: AccountProfileRole,
  ): Promise<AccountProfile | null> {
    const profile = this.profiles.get(profileKey(subjectId, subjectRole));
    return profile ? cloneProfile(profile) : null;
  }
}

class KnexGuestProfileStore implements GuestProfileStore {
  constructor(private readonly db: Knex) {}

  async insertGuestSession(session: GuestSession): Promise<void> {
    await this.db('guest_sessions').insert(session);
  }

  async getGuestSession(guestSessionId: string): Promise<GuestSession | null> {
    const session = await this.db('guest_sessions')
      .where({ guest_session_id: guestSessionId })
      .first<GuestSession>();
    return session ?? null;
  }

  async convertGuestSession(
    guestSessionId: string,
    clientId: string,
    now: Date,
  ): Promise<
    | { status: 'converted'; session: GuestSession }
    | { status: 'missing' }
    | { status: 'expired' }
    | { status: 'conflict' }
  > {
    return this.db.transaction(async (trx) => {
      const session = await trx('guest_sessions')
        .where({ guest_session_id: guestSessionId })
        .forUpdate()
        .first<GuestSession>();
      if (!session) return { status: 'missing' };
      if (new Date(session.expires_at).getTime() <= now.getTime()) {
        return { status: 'expired' };
      }
      if (session.converted_client_id && session.converted_client_id !== clientId) {
        return { status: 'conflict' };
      }

      const [updatedSession] = await trx('guest_sessions')
        .where({ guest_session_id: guestSessionId })
        .update({ converted_client_id: clientId, updated_at: now })
        .returning('*') as GuestSession[];
      return { status: 'converted', session: updatedSession };
    });
  }

  async upsertAccountProfile(
    input: UpsertAccountProfileInput,
    now: Date,
  ): Promise<AccountProfile> {
    const insert: Record<string, unknown> = {
      subject_id: input.subject_id,
      subject_role: input.subject_role,
      created_at: now,
      updated_at: now,
    };
    if (input.preferred_locale !== undefined) insert.preferred_locale = input.preferred_locale;
    if (input.dialect_tag !== undefined) insert.dialect_tag = input.dialect_tag;
    if (input.verification_status !== undefined) {
      insert.verification_status = input.verification_status;
    }
    if (input.metadata_json !== undefined) insert.metadata_json = input.metadata_json;

    const updates: Record<string, unknown> = { updated_at: now };
    if (input.preferred_locale !== undefined) updates.preferred_locale = input.preferred_locale;
    if (input.dialect_tag !== undefined) updates.dialect_tag = input.dialect_tag;
    if (input.verification_status !== undefined) {
      updates.verification_status = input.verification_status;
    }
    if (input.metadata_json !== undefined) updates.metadata_json = input.metadata_json;

    const [profile] = await this.db('account_profiles')
      .insert(insert)
      .onConflict(['subject_id', 'subject_role'])
      .merge(updates)
      .returning('*') as AccountProfile[];
    return profile;
  }

  async getAccountProfile(
    subjectId: string,
    subjectRole: AccountProfileRole,
  ): Promise<AccountProfile | null> {
    const profile = await this.db('account_profiles')
      .where({ subject_id: subjectId, subject_role: subjectRole })
      .first<AccountProfile>();
    return profile ?? null;
  }
}

function profileKey(subjectId: string, subjectRole: AccountProfileRole): string {
  return `${subjectId}:${subjectRole}`;
}

function cloneGuestSession(session: GuestSession): GuestSession {
  return {
    ...session,
    expires_at: new Date(session.expires_at),
    created_at: new Date(session.created_at),
    updated_at: new Date(session.updated_at),
  };
}

function cloneProfile(profile: AccountProfile): AccountProfile {
  return {
    ...profile,
    metadata_json: { ...profile.metadata_json },
    created_at: new Date(profile.created_at),
    updated_at: new Date(profile.updated_at),
  };
}

export class GuestProfileService {
  private readonly store: GuestProfileStore;
  private readonly clock: () => Date;
  private authSessionService?: Pick<AuthSessionService, 'issueSession'>;

  constructor(options: GuestProfileServiceOptions = {}) {
    this.store = options.store ?? new KnexGuestProfileStore(knex);
    this.authSessionService = options.authSessionService;
    this.clock = options.clock ?? (() => new Date());
  }

  async createGuestSession(
    input: CreateGuestSessionInput,
  ): Promise<{
    guest_session: GuestSession;
    access_token: string;
    refresh_token: string;
    refresh_expires_at: string;
  }> {
    const deviceId = requireNonEmptyString(input?.device_id, 'device_id');
    const phone = input.phone_e164 == null
      ? null
      : requireE164Phone(input.phone_e164, 'phone_e164');
    const preferredLocale = input.preferred_locale === undefined
      ? 'en'
      : requireNonEmptyString(input.preferred_locale, 'preferred_locale');
    const now = this.clock();
    const guestSession: GuestSession = {
      guest_session_id: randomUUID(),
      device_id: deviceId,
      phone_e164: phone,
      preferred_locale: preferredLocale,
      active_order_id: null,
      converted_client_id: null,
      expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      created_at: new Date(now),
      updated_at: new Date(now),
    };

    const issued = await this.getAuthSessionService().issueSession({
      userId: guestSession.guest_session_id,
      role: 'guest',
      deviceId,
      accessTokenTtlSeconds: 24 * 60 * 60,
      refreshTokenTtlSeconds: 24 * 60 * 60,
    });
    await this.store.insertGuestSession(guestSession);
    return {
      guest_session: guestSession,
      access_token: issued.accessToken,
      refresh_token: issued.refreshToken,
      refresh_expires_at: new Date(issued.refreshExpiresAt).toISOString(),
    };
  }

  async getGuestSession(guestSessionId: string): Promise<GuestSession> {
    const id = requireUuid(guestSessionId, 'guestSessionId');
    const session = await this.store.getGuestSession(id);
    if (!session) {
      throw new HttpValidationError(404, 'GUEST_SESSION_NOT_FOUND', 'Guest session not found.');
    }
    if (new Date(session.expires_at).getTime() <= this.clock().getTime()) {
      throw new HttpValidationError(
        410,
        'GUEST_SESSION_EXPIRED',
        'Guest session has expired.',
      );
    }
    return session;
  }

  async convertGuestToClient(input: {
    guest_session_id: string;
    client_id: string;
  }): Promise<GuestSession> {
    const guestSessionId = requireUuid(input?.guest_session_id, 'guest_session_id');
    const clientId = requireUuid(input?.client_id, 'client_id');
    const result = await this.store.convertGuestSession(
      guestSessionId,
      clientId,
      this.clock(),
    );
    if (result.status === 'missing') {
      throw new HttpValidationError(404, 'GUEST_SESSION_NOT_FOUND', 'Guest session not found.');
    }
    if (result.status === 'expired') {
      throw new HttpValidationError(
        410,
        'GUEST_SESSION_EXPIRED',
        'Guest session has expired.',
      );
    }
    if (result.status === 'conflict') {
      throw new HttpValidationError(
        409,
        'GUEST_SESSION_ALREADY_CONVERTED',
        'Guest session is already linked to a different client account.',
      );
    }
    return result.session;
  }

  async upsertAccountProfile(
    input: UpsertAccountProfileInput,
  ): Promise<AccountProfile> {
    const subjectId = requireUuid(input?.subject_id, 'subject_id');
    const subjectRole = requireEnum(
      input.subject_role,
      'subject_role',
      ['client', 'driver', 'admin', 'operator'] as const,
    );
    const preferredLocale = input.preferred_locale === undefined
      ? undefined
      : requireNonEmptyString(input.preferred_locale, 'preferred_locale');
    const dialectTag = input.dialect_tag === undefined || input.dialect_tag === null
      ? input.dialect_tag
      : requireNonEmptyString(input.dialect_tag, 'dialect_tag');
    const verificationStatus = input.verification_status === undefined
      ? undefined
      : requireEnum(
          input.verification_status,
          'verification_status',
          ['unverified', 'pending', 'verified', 'suspended'] as const,
        );
    if (
      input.metadata_json !== undefined &&
      (!input.metadata_json || typeof input.metadata_json !== 'object' ||
        Array.isArray(input.metadata_json))
    ) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'metadata_json must be an object.',
        { field: 'metadata_json' },
      );
    }

    return this.store.upsertAccountProfile(
      {
        subject_id: subjectId,
        subject_role: subjectRole,
        ...(preferredLocale !== undefined ? { preferred_locale: preferredLocale } : {}),
        ...(dialectTag !== undefined ? { dialect_tag: dialectTag } : {}),
        ...(verificationStatus !== undefined
          ? { verification_status: verificationStatus }
          : {}),
        ...(input.metadata_json !== undefined
          ? { metadata_json: input.metadata_json }
          : {}),
      },
      this.clock(),
    );
  }

  async getAccountProfile(
    subjectId: string,
    subjectRole: AccountProfileRole,
  ): Promise<AccountProfile | null> {
    return this.store.getAccountProfile(
      requireUuid(subjectId, 'subject_id'),
      requireEnum(subjectRole, 'subject_role', ['client', 'driver', 'admin', 'operator'] as const),
    );
  }

  private getAuthSessionService(): Pick<AuthSessionService, 'issueSession'> {
    this.authSessionService ??= new AuthSessionService({
      clock: this.clock,
    });
    return this.authSessionService;
  }
}

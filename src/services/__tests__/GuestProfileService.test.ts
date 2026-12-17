import { HttpValidationError } from '../../middleware/errorHandler';
import {
  GuestProfileService,
  InMemoryGuestProfileStore,
} from '../GuestProfileService';

jest.mock('../../database/knex', () => ({ knex: {} }));

describe('GuestProfileService', () => {
  const now = new Date('2026-12-01T09:00:00.000Z');
  let currentTime: Date;
  let store: InMemoryGuestProfileStore;
  let issueSession: jest.Mock;
  let service: GuestProfileService;

  beforeEach(() => {
    currentTime = new Date(now);
    store = new InMemoryGuestProfileStore();
    issueSession = jest.fn().mockResolvedValue({
      accessToken: 'signed-guest-access-token',
      refreshToken: 'signed-guest-refresh-token',
      accessExpiresAt: now.getTime() + 24 * 60 * 60 * 1000,
      refreshExpiresAt: now.getTime() + 24 * 60 * 60 * 1000,
      identity: {
        userId: '123e4567-e89b-42d3-a456-426614174002',
        role: 'guest',
        deviceId: 'device-guest-1',
        familyId: 'guest-family',
        jti: 'guest-jti',
      },
    });
    service = new GuestProfileService({
      store,
      authSessionService: { issueSession },
      clock: () => currentTime,
    });
  });

  it('creates a guest session with a 24-hour bearer token', async () => {
    const result = await service.createGuestSession({
      device_id: 'device-guest-1',
      phone_e164: '+254700000001',
      preferred_locale: 'sw-KE',
    });

    expect(result.guest_session).toMatchObject({
      device_id: 'device-guest-1',
      phone_e164: '+254700000001',
      preferred_locale: 'sw-KE',
      active_order_id: null,
      converted_client_id: null,
      expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    });
    expect(result.access_token).toBe('signed-guest-access-token');
    expect(result.refresh_token).toBe('signed-guest-refresh-token');
    expect(result.refresh_expires_at).toBe('2026-12-02T09:00:00.000Z');
    expect(issueSession).toHaveBeenCalledWith({
      userId: result.guest_session.guest_session_id,
      role: 'guest',
      deviceId: 'device-guest-1',
      accessTokenTtlSeconds: 24 * 60 * 60,
      refreshTokenTtlSeconds: 24 * 60 * 60,
    });
    await expect(
      service.getGuestSession(result.guest_session.guest_session_id),
    ).resolves.toEqual(result.guest_session);
  });

  it('reports an expired guest session as 410 GUEST_SESSION_EXPIRED', async () => {
    const { guest_session: guestSession } = await service.createGuestSession({
      device_id: 'device-guest-1',
    });
    currentTime = new Date(guestSession.expires_at.getTime() + 1);

    await expect(service.getGuestSession(guestSession.guest_session_id)).rejects.toMatchObject({
      status: 410,
      code: 'GUEST_SESSION_EXPIRED',
    });
  });

  it('converts a guest session idempotently and rejects a different client', async () => {
    const { guest_session: guestSession } = await service.createGuestSession({
      device_id: 'device-guest-1',
    });
    const clientId = '123e4567-e89b-42d3-a456-426614174000';

    const firstConversion = await service.convertGuestToClient({
      guest_session_id: guestSession.guest_session_id,
      client_id: clientId,
    });
    const repeatedConversion = await service.convertGuestToClient({
      guest_session_id: guestSession.guest_session_id,
      client_id: clientId,
    });

    expect(firstConversion.converted_client_id).toBe(clientId);
    expect(repeatedConversion.converted_client_id).toBe(clientId);
    await expect(
      service.convertGuestToClient({
        guest_session_id: guestSession.guest_session_id,
        client_id: '123e4567-e89b-42d3-a456-426614174001',
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'GUEST_SESSION_ALREADY_CONVERTED',
    });
  });

  it('upserts and reads independent client and driver profiles', async () => {
    const subjectId = '123e4567-e89b-42d3-a456-426614174000';

    const clientProfile = await service.upsertAccountProfile({
      subject_id: subjectId,
      subject_role: 'client',
      preferred_locale: 'sw-KE',
      metadata_json: { source: 'signup' },
    });
    const driverProfile = await service.upsertAccountProfile({
      subject_id: subjectId,
      subject_role: 'driver',
      dialect_tag: 'sw-CD',
      verification_status: 'pending',
    });
    const updatedClientProfile = await service.upsertAccountProfile({
      subject_id: subjectId,
      subject_role: 'client',
      preferred_locale: 'fr-CD',
    });

    expect(clientProfile.preferred_locale).toBe('sw-KE');
    expect(driverProfile).toMatchObject({
      subject_role: 'driver',
      preferred_locale: 'en',
      dialect_tag: 'sw-CD',
      verification_status: 'pending',
    });
    expect(updatedClientProfile).toMatchObject({
      subject_role: 'client',
      preferred_locale: 'fr-CD',
      metadata_json: { source: 'signup' },
    });
    await expect(service.getAccountProfile(subjectId, 'driver')).resolves.toEqual(
      driverProfile,
    );
    await expect(
      service.getAccountProfile(subjectId, 'client'),
    ).resolves.toEqual(updatedClientProfile);
  });

  it('rejects invalid guest session and profile inputs with validation errors', async () => {
    await expect(
      service.createGuestSession({ device_id: '  ' }),
    ).rejects.toBeInstanceOf(HttpValidationError);
    await expect(
      service.upsertAccountProfile({
        subject_id: 'not-a-uuid',
        subject_role: 'client',
      }),
    ).rejects.toBeInstanceOf(HttpValidationError);
  });
});

import {
  HelplineComplaintService,
  InMemoryHelplineComplaintStore,
} from '../HelplineComplaintService';

jest.mock('../../database/knex', () => ({ knex: {} }));

const NOW = new Date('2026-12-04T10:00:00.000Z');
const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const ADMIN_ID = '123e4567-e89b-42d3-a456-426614174002';

function createService() {
  return new HelplineComplaintService({
    store: new InMemoryHelplineComplaintStore(),
    clock: () => NOW,
  });
}

describe('HelplineComplaintService', () => {
  it('provides ranked Kenya/East Africa defaults when no channels exist', async () => {
    const service = createService();
    const channels = await service.listHelplineChannels({ region_code: 'KE', locale: 'sw' });

    expect(channels.length).toBeGreaterThanOrEqual(2);
    expect(channels[0]).toMatchObject({
      region_code: 'KE',
      supported_locales: expect.arrayContaining(['sw']),
      is_active: true,
    });
  });

  it('creates helpline sessions and rejects missing or inactive helplines', async () => {
    const service = createService();
    const session = await service.initiateHelplineSession({
      caller_id: CLIENT_ID,
      caller_role: 'client',
      locale: 'sw',
      urgency: 'urgent',
      order_id: '123e4567-e89b-42d3-a456-426614174003',
    });
    expect(session).toMatchObject({
      caller_id: CLIENT_ID,
      caller_role: 'client',
      locale: 'sw',
      urgency: 'urgent',
      status: 'initiated',
    });

    await expect(
      service.initiateHelplineSession({
        caller_id: CLIENT_ID,
        caller_role: 'client',
        helpline_id: '123e4567-e89b-42d3-a456-426614174004',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'HELPLINE_NOT_FOUND' });
  });

  it('creates complaints and prevents existence leaks with complainant-only access', async () => {
    const service = createService();
    const complaint = await service.submitComplaint({
      complainant_id: CLIENT_ID,
      complainant_role: 'client',
      against_id: DRIVER_ID,
      against_role: 'driver',
      order_id: '123e4567-e89b-42d3-a456-426614174003',
      category: 'fare_dispute',
      severity: 'high',
      description: 'The meter fare differs from the agreed trip fare.',
      source_locale: 'en',
      evidence_refs: ['s3://evidence/receipt-001'],
    });
    expect(complaint).toMatchObject({
      complainant_id: CLIENT_ID,
      category: 'fare_dispute',
      severity: 'high',
      status: 'submitted',
      evidence_refs: ['s3://evidence/receipt-001'],
    });

    await expect(
      service.getComplaint(complaint.complaint_id, DRIVER_ID, 'driver'),
    ).rejects.toMatchObject({ status: 404, code: 'COMPLAINT_NOT_FOUND' });
    await expect(
      service.getComplaint(complaint.complaint_id, CLIENT_ID, 'client'),
    ).resolves.toMatchObject({ complaint_id: complaint.complaint_id });
    await expect(
      service.getComplaint(complaint.complaint_id, ADMIN_ID, 'admin'),
    ).resolves.toMatchObject({ complaint_id: complaint.complaint_id });
  });

  it('enforces complaint status transitions and moderator roles', async () => {
    const service = createService();
    const complaint = await service.submitComplaint({
      complainant_id: CLIENT_ID,
      complainant_role: 'client',
      category: 'safety',
      description: 'Unsafe driving near a pedestrian crossing.',
    });

    await expect(
      service.updateComplaintStatus({
        complaint_id: complaint.complaint_id,
        to_status: 'under_review',
        actor_id: DRIVER_ID,
        actor_role: 'driver',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'COMPLAINT_UPDATE_FORBIDDEN' });

    const reviewed = await service.updateComplaintStatus({
      complaint_id: complaint.complaint_id,
      to_status: 'under_review',
      actor_id: ADMIN_ID,
      actor_role: 'admin',
    });
    expect(reviewed.status).toBe('under_review');

    await expect(
      service.updateComplaintStatus({
        complaint_id: complaint.complaint_id,
        to_status: 'submitted',
        actor_id: ADMIN_ID,
        actor_role: 'admin',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'INVALID_COMPLAINT_TRANSITION' });

    const escalated = await service.updateComplaintStatus({
      complaint_id: complaint.complaint_id,
      to_status: 'escalated',
      actor_id: ADMIN_ID,
      actor_role: 'operator',
    });
    expect(escalated.status).toBe('escalated');

    const resolved = await service.updateComplaintStatus({
      complaint_id: complaint.complaint_id,
      to_status: 'resolved',
      resolution_note: 'Evidence reviewed and compensation approved.',
      actor_id: ADMIN_ID,
      actor_role: 'operator',
    });
    expect(resolved).toMatchObject({
      status: 'resolved',
      resolution_note: 'Evidence reviewed and compensation approved.',
      resolved_by: ADMIN_ID,
    });
  });
});

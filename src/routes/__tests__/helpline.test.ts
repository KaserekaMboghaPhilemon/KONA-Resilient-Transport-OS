import express from 'express';
import request from 'supertest';
import {
  globalErrorHandler,
  notFoundHandler,
} from '../../middleware/errorHandler';
import {
  HelplineComplaintService,
  InMemoryHelplineComplaintStore,
} from '../../services/HelplineComplaintService';
import { createHelplineRouter } from '../helpline';

jest.mock('../../database/knex', () => ({ knex: {} }));

const CLIENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const DRIVER_ID = '123e4567-e89b-42d3-a456-426614174001';
const GUEST_ID = '123e4567-e89b-42d3-a456-426614174002';
const ADMIN_ID = '123e4567-e89b-42d3-a456-426614174003';

function createApp(service: HelplineComplaintService) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authorization = req.header('authorization');
    const identities = {
      'Bearer client': { userId: CLIENT_ID, role: 'client' },
      'Bearer driver': { userId: DRIVER_ID, role: 'driver' },
      'Bearer guest': { userId: GUEST_ID, role: 'guest' },
      'Bearer admin': { userId: ADMIN_ID, role: 'admin' },
      'Bearer operator': { userId: ADMIN_ID, role: 'operator' },
    } as const;
    const identity = authorization
      ? identities[authorization as keyof typeof identities]
      : undefined;
    if (identity) {
      req.authIdentity = {
        ...identity,
        deviceId: 'test-device',
        familyId: 'test-family',
        jti: 'test-jti',
      };
    }
    next();
  });
  app.use('/api/v1/helpline', createHelplineRouter({ service }));
  app.use(notFoundHandler);
  app.use(globalErrorHandler);
  return app;
}

describe('helpline routes', () => {
  it('lists channels and initiates sessions for every supported caller role', async () => {
    const service = new HelplineComplaintService({
      store: new InMemoryHelplineComplaintStore(),
    });
    const app = createApp(service);

    const channels = await request(app)
      .get('/api/v1/helpline/channels')
      .query({ region_code: 'KE', locale: 'sw' })
      .set('Authorization', 'Bearer guest');
    expect(channels.status).toBe(200);
    expect(channels.body.status).toBe('ok');
    expect(channels.body.channels.length).toBeGreaterThanOrEqual(2);

    const session = await request(app)
      .post('/api/v1/helpline/sessions')
      .set('Authorization', 'Bearer guest')
      .send({ locale: 'sw', urgency: 'sos' });
    expect(session.status).toBe(201);
    expect(session.body.session).toMatchObject({
      caller_id: GUEST_ID,
      caller_role: 'guest',
      locale: 'sw',
      urgency: 'sos',
      status: 'initiated',
    });

    const missingHelpline = await request(app)
      .post('/api/v1/helpline/sessions')
      .set('Authorization', 'Bearer client')
      .send({ helpline_id: '123e4567-e89b-42d3-a456-426614174099' });
    expect(missingHelpline.status).toBe(404);
  });

  it('creates complaints and hides unrelated complainants from existence', async () => {
    const service = new HelplineComplaintService({
      store: new InMemoryHelplineComplaintStore(),
    });
    const app = createApp(service);
    const submitted = await request(app)
      .post('/api/v1/helpline/complaints')
      .set('Authorization', 'Bearer client')
      .send({
        against_id: DRIVER_ID,
        against_role: 'driver',
        category: 'vehicle_condition',
        severity: 'critical',
        description: 'The vehicle had a broken seatbelt.',
        evidence_refs: ['https://example.test/evidence.jpg'],
      });
    expect(submitted.status).toBe(201);
    expect(submitted.body.complaint).toMatchObject({
      complainant_id: CLIENT_ID,
      complainant_role: 'client',
      status: 'submitted',
    });
    const complaintId = submitted.body.complaint.complaint_id as string;

    const ownerRead = await request(app)
      .get(`/api/v1/helpline/complaints/${complaintId}`)
      .set('Authorization', 'Bearer client');
    const unrelatedRead = await request(app)
      .get(`/api/v1/helpline/complaints/${complaintId}`)
      .set('Authorization', 'Bearer driver');
    const adminRead = await request(app)
      .get(`/api/v1/helpline/complaints/${complaintId}`)
      .set('Authorization', 'Bearer admin');
    expect(ownerRead.status).toBe(200);
    expect(unrelatedRead.status).toBe(404);
    expect(adminRead.status).toBe(200);
  });

  it('restricts status updates to admins/operators and validates transitions', async () => {
    const service = new HelplineComplaintService({
      store: new InMemoryHelplineComplaintStore(),
    });
    const app = createApp(service);
    const submitted = await request(app)
      .post('/api/v1/helpline/complaints')
      .set('Authorization', 'Bearer guest')
      .send({
        category: 'misconduct',
        description: 'A formal misconduct report.',
      });
    const complaintId = submitted.body.complaint.complaint_id as string;

    const forbidden = await request(app)
      .patch(`/api/v1/helpline/complaints/${complaintId}/status`)
      .set('Authorization', 'Bearer driver')
      .send({ to_status: 'under_review' });
    const invalid = await request(app)
      .patch(`/api/v1/helpline/complaints/${complaintId}/status`)
      .set('Authorization', 'Bearer admin')
      .send({ to_status: 'resolved' });
    const reviewed = await request(app)
      .patch(`/api/v1/helpline/complaints/${complaintId}/status`)
      .set('Authorization', 'Bearer operator')
      .send({ to_status: 'under_review' });
    const dismissed = await request(app)
      .patch(`/api/v1/helpline/complaints/${complaintId}/status`)
      .set('Authorization', 'Bearer admin')
      .send({ to_status: 'dismissed', resolution_note: 'Insufficient evidence.' });

    expect(forbidden.status).toBe(403);
    expect(invalid.status).toBe(409);
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.complaint.status).toBe('under_review');
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.complaint).toMatchObject({
      status: 'dismissed',
      resolution_note: 'Insufficient evidence.',
      resolved_by: ADMIN_ID,
    });
  });
});

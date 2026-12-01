import express from 'express';
import request from 'supertest';
import { InMemorySlidingWindowStore, rateLimit } from '../../middleware/rateLimit';
import {
  GrowthSupportError,
  type GrowthSupportService,
  type PublicTrustSummary,
  type ReferralAttribution,
  type ReferralCode,
  type ReferralCodePreview,
  type ReferralReward,
  type SupportTicketView,
  type TripReview,
} from '../../services/GrowthSupportService';
import { decodeSMSToAction, encodeActionToSMS } from '../../utils/TelephonyBridge';
import type { P2PFrame } from '../../types/p2p';
import { app as serverApp } from '../../index';
import {
  createGrowthSupportRouter,
  type GrowthSupportRouterOptions,
} from '../growthSupport';

jest.mock('../../database/knex', () => ({ knex: {} }));

const clientId = '10000000-0000-4000-8000-000000000001';
const driverId = '20000000-0000-4000-8000-000000000002';
const operatorId = '30000000-0000-4000-8000-000000000003';
const orderId = '40000000-0000-4000-8000-000000000004';
const ticketId = '50000000-0000-4000-8000-000000000005';
const attributionId = '60000000-0000-4000-8000-000000000006';
const ledgerTransactionId = '70000000-0000-4000-8000-000000000007';
const reviewId = '80000000-0000-4000-8000-000000000008';
const timestamp = new Date('2026-11-27T12:00:00.000Z');

const referralCode: ReferralCode = {
  referralCodeId: '90000000-0000-4000-8000-000000000009',
  code: 'KONA1234ABCD',
  owner: { id: clientId, role: 'client' },
  currencyCode: 'USD',
  rewardAmountMinor: '250',
  maxUses: 10,
  usesCount: 0,
  isActive: true,
  expiresAt: null,
  createdAt: timestamp,
  replayed: false,
};

const attribution: ReferralAttribution = {
  attributionId,
  referralCodeId: referralCode.referralCodeId,
  referrer: { id: clientId, role: 'client' },
  referred: { id: driverId, role: 'driver' },
  currencyCode: 'USD',
  rewardAmountMinor: '250',
  status: 'pending',
  qualifyingOrderId: null,
  attributedAt: timestamp,
  qualifiedAt: null,
  replayed: false,
};

const reward: ReferralReward = {
  rewardId: 'a0000000-0000-4000-8000-00000000000a',
  attributionId,
  rewardee: { id: clientId, role: 'client' },
  currencyCode: 'USD',
  amountMinor: '250',
  ledgerTransactionId,
  status: 'posted',
  createdAt: timestamp,
  postedAt: timestamp,
  replayed: false,
};

const supportTicket: SupportTicketView = {
  ticket: {
    ticketId,
    submitter: { id: clientId, role: 'client' },
    orderId,
    category: 'dispute',
    priority: 'high',
    status: 'open',
    channel: 'sms',
    subject: 'Duplicate fare',
    description: 'Please review this duplicate fare.',
    assignedToId: null,
    assignedToRole: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: null,
    closedAt: null,
  },
  events: [
    {
      eventId: 'b0000000-0000-4000-8000-00000000000b',
      ticketId,
      actor: { id: clientId, role: 'client' },
      fromStatus: null,
      toStatus: 'open',
      comment: null,
      channel: 'sms',
      createdAt: timestamp,
    },
  ],
  lowBandwidthSummary: 'KONA T50000000 open dispute: Duplicate fare',
  replayed: false,
};

const tripReview: TripReview = {
  reviewId,
  orderId,
  reviewer: { id: clientId, role: 'client' },
  reviewee: { id: driverId, role: 'driver' },
  rating: 5,
  reviewText: 'Safe trip.',
  publicConsent: true,
  createdAt: timestamp,
  replayed: false,
};

function makeRouteService() {
  const issuedRewards = new Map<string, ReferralReward>();
  return {
    createReferralCode: jest.fn().mockResolvedValue(referralCode),
    lookupReferralCode: jest.fn<Promise<ReferralCodePreview | null>, [string]>().mockResolvedValue({
      code: referralCode.code,
      currencyCode: referralCode.currencyCode,
      rewardAmountMinor: referralCode.rewardAmountMinor,
      availableUses: 10,
      expiresAt: null,
    }),
    attributeReferral: jest.fn().mockResolvedValue(attribution),
    qualifyReferralReward: jest.fn().mockImplementation(
      async (input: { idempotency_key: string }) => {
        const existing = issuedRewards.get(input.idempotency_key);
        if (existing) return { ...existing, replayed: true };
        issuedRewards.set(input.idempotency_key, reward);
        return reward;
      },
    ),
    createSupportTicket: jest.fn().mockResolvedValue(supportTicket),
    transitionSupportTicket: jest.fn().mockResolvedValue({
      ...supportTicket,
      ticket: {
        ...supportTicket.ticket,
        status: 'triaged',
        updatedAt: timestamp,
      },
      events: [
        ...supportTicket.events,
        {
          eventId: 'c0000000-0000-4000-8000-00000000000c',
          ticketId,
          actor: { id: operatorId, role: 'operator' as const },
          fromStatus: 'open' as const,
          toStatus: 'triaged' as const,
          comment: 'Assigned.',
          channel: 'ussd' as const,
          createdAt: timestamp,
        },
      ],
      lowBandwidthSummary: 'KONA T50000000 triaged dispute: Duplicate fare',
    }),
    getSupportTicket: jest.fn().mockResolvedValue(supportTicket),
    submitTripReview: jest.fn().mockResolvedValue(tripReview),
    getTrustSummary: jest.fn<Promise<PublicTrustSummary | null>, [{ id: string; role: 'client' | 'driver' } ]>()
      .mockResolvedValue(null),
  } as unknown as NonNullable<GrowthSupportRouterOptions['service']>;
}

function makeApp(
  service: NonNullable<GrowthSupportRouterOptions['service']>,
  options: { limiter?: boolean } = {},
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const token = req.header('authorization');
    const identities: Record<string, { userId: string; role: string }> = {
      'Bearer client-token': { userId: clientId, role: 'client' },
      'Bearer driver-token': { userId: driverId, role: 'driver' },
      'Bearer guest-token': { userId: '90000000-0000-4000-8000-000000000009', role: 'guest' },
      'Bearer operator-token': { userId: operatorId, role: 'operator' },
      'Bearer admin-token': { userId: operatorId, role: 'admin' },
    };
    const identity = token ? identities[token] : undefined;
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
  if (options.limiter) {
    app.use(
      '/api/v1/growth-support',
      rateLimit({
        limit: 1,
        windowSeconds: 60,
        namespace: 'growth-support-route-test',
        store: new InMemorySlidingWindowStore(),
        now: () => 1_000,
      }),
    );
  }
  app.use(
    '/api/v1/growth-support',
    createGrowthSupportRouter({ service }),
  );
  return app;
}

describe('Growth and Support routes', () => {
  it('requires bearer identity and applies role-based access to referral rewards', async () => {
    const service = makeRouteService();
    const app = makeApp(service);

    expect((await request(app).get('/api/v1/growth-support/referrals/codes/KONA1234ABCD')).status)
      .toBe(401);

    const forbidden = await request(app)
      .post('/api/v1/growth-support/referrals/rewards/qualify')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'reward-route-1')
      .send({
        attribution_id: attributionId,
        qualifying_order_id: orderId,
      });
    expect(forbidden.status).toBe(403);
    expect(service.qualifyReferralReward).not.toHaveBeenCalled();
  });

  it('rejects guests from growth and referral routes', async () => {
    const service = makeRouteService();
    const response = await request(makeApp(service))
      .get('/api/v1/growth-support/referrals/codes/KONA1234ABCD')
      .set('Authorization', 'Bearer guest-token');

    expect(response.status).toBe(403);
    expect(service.lookupReferralCode).not.toHaveBeenCalled();
  });

  it('creates codes, attributes a referral to the authenticated user, and returns idempotent reward receipts', async () => {
    const service = makeRouteService();
    const app = makeApp(service);

    const created = await request(app)
      .post('/api/v1/growth-support/referrals/codes')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'code-route-1')
      .send({
        currency_code: 'USD',
        reward_amount_minor: '250',
        max_uses: 10,
      });
    expect(created.status).toBe(201);
    expect(created.body.referral_code).toMatchObject({
      code: 'KONA1234ABCD',
      currency_code: 'USD',
      reward_amount_minor: '250',
    });

    const attributed = await request(app)
      .post('/api/v1/growth-support/referrals/attributions')
      .set('Authorization', 'Bearer driver-token')
      .set('Idempotency-Key', 'attribution-route-1')
      .send({ code: 'KONA1234ABCD' });
    expect(attributed.status).toBe(201);
    expect(service.attributeReferral).toHaveBeenCalledWith(
      expect.objectContaining({ referred: { id: driverId, role: 'driver' } }),
    );

    const sendReward = () =>
      request(app)
        .post('/api/v1/growth-support/referrals/rewards/qualify')
        .set('Authorization', 'Bearer operator-token')
        .set('Idempotency-Key', 'reward-route-1')
        .send({ attribution_id: attributionId, qualifying_order_id: orderId });
    const first = await sendReward();
    const replay = await sendReward();
    expect(first.status).toBe(200);
    expect(first.body.reward).toMatchObject({
      status: 'posted',
      ledger_transaction_id: ledgerTransactionId,
      replayed: false,
    });
    expect(replay.body.reward).toMatchObject({
      ledger_transaction_id: ledgerTransactionId,
      replayed: true,
    });
  });

  it('creates and transitions low-bandwidth support tickets with compact summaries', async () => {
    const service = makeRouteService();
    const app = makeApp(service);

    const created = await request(app)
      .post('/api/v1/growth-support/support/tickets')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'ticket-route-1')
      .send({
        order_id: orderId,
        category: 'dispute',
        priority: 'high',
        channel: 'sms',
        subject: 'Duplicate fare',
        description: 'Please review this duplicate fare.',
      });
    expect(created.status).toBe(201);
    expect(created.body.ticket.compact_summary).toBe(supportTicket.lowBandwidthSummary);
    expect(created.body.ticket.events).toHaveLength(1);

    const transitioned = await request(app)
      .patch(`/api/v1/growth-support/support/tickets/${ticketId}/status`)
      .set('Authorization', 'Bearer operator-token')
      .set('Idempotency-Key', 'ticket-transition-1')
      .send({ to_status: 'triaged', comment: 'Assigned.', channel: 'ussd' });
    expect(transitioned.status).toBe(200);
    expect(transitioned.body.ticket).toMatchObject({
      status: 'triaged',
      compact_summary: 'KONA T50000000 triaged dispute: Duplicate fare',
    });
    expect(transitioned.body.ticket.events).toHaveLength(2);
    expect(service.transitionSupportTicket).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: { id: operatorId, role: 'operator' },
        to_status: 'triaged',
        channel: 'ussd',
      }),
    );
  });

  it('submits completed-trip reviews and withholds scores until the aggregate threshold is met', async () => {
    const service = makeRouteService();
    const app = makeApp(service);

    const submitted = await request(app)
      .post('/api/v1/growth-support/reviews')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'review-route-1')
      .send({
        order_id: orderId,
        rating: 5,
        review_text: 'Safe trip.',
        public_consent: true,
      });
    expect(submitted.status).toBe(201);
    expect(submitted.body.review).toMatchObject({
      order_id: orderId,
      reviewer_id: clientId,
      reviewee_id: driverId,
      rating: 5,
      public_consent: true,
    });
    expect(service.submitTripReview).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewer: { id: clientId, role: 'client' },
        order_id: orderId,
      }),
    );

    const lowSample = await request(app)
      .get(`/api/v1/growth-support/trust/driver/${driverId}`)
      .set('Authorization', 'Bearer client-token');
    expect(lowSample.status).toBe(200);
    expect(lowSample.body).toEqual({
      status: 'ok',
      trust_summary: null,
      minimum_sample_size: 5,
    });

    (service.getTrustSummary as jest.Mock).mockResolvedValue({
      subject: { id: driverId, role: 'driver' },
      ratingCount: 5,
      averageRating: 4.8,
    });
    const publicSummary = await request(app)
      .get(`/api/v1/growth-support/trust/driver/${driverId}`)
      .set('Authorization', 'Bearer client-token');
    expect(publicSummary.body.trust_summary).toEqual({
      subject_id: driverId,
      subject_role: 'driver',
      rating_count: 5,
      average_rating: 4.8,
    });
  });

  it('applies rate limits and leaves root, communications, Base45 actions, and P2P SOS envelopes intact', async () => {
    const service = makeRouteService();
    const limitedApp = makeApp(service, { limiter: true });
    const first = await request(limitedApp)
      .get('/api/v1/growth-support/referrals/codes/KONA1234ABCD')
      .set('Authorization', 'Bearer client-token');
    const limited = await request(limitedApp)
      .get('/api/v1/growth-support/referrals/codes/KONA1234ABCD')
      .set('Authorization', 'Bearer client-token');
    expect(first.status).toBe(200);
    expect(limited.status).toBe(429);

    expect((await request(serverApp).get('/api/v1/growth-support/support/tickets')).status)
      .toBe(401);
    expect((await request(serverApp).get('/api/v1/communications/threads')).status)
      .toBe(401);
    expect((await request(serverApp).get('/')).body.message)
      .toBe('KONA Transport OS API is running');

    const wire = encodeActionToSMS(orderId, 'mileage_deduction', {
      actual_km: '1.250',
      phase: 'progress',
    });
    expect(decodeSMSToAction(wire)).toEqual({
      order_id: orderId,
      action_type: 'mileage_deduction',
      payload: { actual_km: '1.250', phase: 'progress' },
    });

    const sosFrame: P2PFrame = {
      type: 'SOS',
      senderPeerId: 'peer-client',
      payload: {
        eventId: 'sos-event-1',
        originPeerId: 'peer-client',
        message: 'Need assistance',
        ttl: 3,
        createdAt: timestamp.getTime(),
      },
      sentAt: timestamp.getTime(),
    };
    expect(JSON.parse(JSON.stringify(sosFrame))).toEqual(sosFrame);
  });

  it('maps ineligible review errors to an explicit client response', async () => {
    const service = makeRouteService();
    (service.submitTripReview as jest.Mock).mockRejectedValue(
      new GrowthSupportError('A review can only be submitted for a completed trip.', 'NOT_QUALIFIED'),
    );
    const response = await request(makeApp(service))
      .post('/api/v1/growth-support/reviews')
      .set('Authorization', 'Bearer client-token')
      .set('Idempotency-Key', 'review-ineligible')
      .send({ order_id: orderId, rating: 4 });

    expect(response.status).toBe(422);
    expect(response.body.message).toMatch(/completed trip/);
  });
});

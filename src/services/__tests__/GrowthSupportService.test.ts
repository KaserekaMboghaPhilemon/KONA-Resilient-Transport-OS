import {
  formatSupportTicketSummary,
  GrowthSupportError,
  GrowthSupportService,
  type PublicTrustSummary,
  type GrowthSupportStore,
  type ReferralAttribution,
  type ReferralCode,
  type ReferralReward,
  type SupportTicket,
  type SupportTicketEvent,
  type SupportTicketView,
  type TripReview,
} from '../GrowthSupportService';

jest.mock('../../database/knex', () => ({ knex: {} }));

const NOW = new Date('2026-11-30T12:00:00.000Z');

class MemoryGrowthSupportStore implements GrowthSupportStore {
  readonly referralCodes = new Map<string, ReferralCode>();
  readonly attributions = new Map<string, ReferralAttribution>();
  readonly rewards = new Map<string, { hash: string; reward: ReferralReward }>();
  readonly tickets = new Map<string, SupportTicketView>();
  readonly reviews = new Map<string, { hash: string; review: TripReview }>();
  readonly reviewedTripActors = new Set<string>();
  readonly trustSummaries = new Map<string, PublicTrustSummary>();
  rewardGrantCount = 0;
  lastReferralCodeWrite: Parameters<GrowthSupportStore['createReferralCode']>[0] | null = null;
  lastTicketWrite: Parameters<GrowthSupportStore['createSupportTicket']>[0] | null = null;
  private rewardQueue: Promise<void> = Promise.resolve();

  async createReferralCode(
    input: Parameters<GrowthSupportStore['createReferralCode']>[0],
  ): Promise<ReferralCode> {
    this.lastReferralCodeWrite = input;
    const existing = this.referralCodes.get(input.idempotencyKey);
    if (existing) return { ...existing, replayed: true };
    const code: ReferralCode = {
      referralCodeId: 'ref-code-id',
      code: 'KONA1234ABCD',
      owner: input.owner,
      currencyCode: input.currencyCode,
      rewardAmountMinor: input.rewardAmountMinor,
      maxUses: input.maxUses,
      usesCount: 0,
      isActive: true,
      expiresAt: input.expiresAt,
      createdAt: input.now,
      replayed: false,
    };
    this.referralCodes.set(input.idempotencyKey, code);
    return code;
  }

  async lookupReferralCode(code: string): Promise<{
    code: string;
    currencyCode: string;
    rewardAmountMinor: string;
    availableUses: number | null;
    expiresAt: Date | null;
  } | null> {
    const found = [...this.referralCodes.values()].find((item) => item.code === code);
    return found
      ? {
          code: found.code,
          currencyCode: found.currencyCode,
          rewardAmountMinor: found.rewardAmountMinor,
          availableUses: found.maxUses,
          expiresAt: found.expiresAt,
        }
      : null;
  }

  async attributeReferral(
    input: Parameters<GrowthSupportStore['attributeReferral']>[0],
  ): Promise<ReferralAttribution> {
    const prior = this.attributions.get(input.idempotencyKey);
    if (prior) return { ...prior, replayed: true };
    const attribution: ReferralAttribution = {
      attributionId: 'attribution-id',
      referralCodeId: 'ref-code-id',
      referrer: { id: 'referrer-id', role: 'client' },
      referred: input.referred,
      currencyCode: 'USD',
      rewardAmountMinor: '250',
      status: 'pending',
      qualifyingOrderId: null,
      attributedAt: input.now,
      qualifiedAt: null,
      replayed: false,
    };
    this.attributions.set(input.idempotencyKey, attribution);
    return attribution;
  }

  async qualifyReferralReward(
    input: Parameters<GrowthSupportStore['qualifyReferralReward']>[0],
  ): Promise<ReferralReward> {
    let unlock!: () => void;
    const previous = this.rewardQueue;
    this.rewardQueue = new Promise<void>((resolve) => {
      unlock = resolve;
    });
    await previous;
    try {
      const prior = this.rewards.get(input.idempotencyKey);
      if (prior) {
        if (prior.hash !== input.payloadSha256) {
          throw new GrowthSupportError('Idempotency payload conflict.', 'IDEMPOTENCY_CONFLICT');
        }
        return { ...prior.reward, replayed: true };
      }
      this.rewardGrantCount += 1;
      const reward: ReferralReward = {
        rewardId: 'reward-id',
        attributionId: input.attributionId,
        rewardee: { id: 'referrer-id', role: 'client' },
        currencyCode: 'USD',
        amountMinor: '250',
        ledgerTransactionId: 'ledger-transaction-id',
        status: 'posted',
        createdAt: input.now,
        postedAt: input.now,
        replayed: false,
      };
      this.rewards.set(input.idempotencyKey, { hash: input.payloadSha256, reward });
      return reward;
    } finally {
      unlock();
    }
  }

  async createSupportTicket(
    input: Parameters<GrowthSupportStore['createSupportTicket']>[0],
  ): Promise<SupportTicketView> {
    this.lastTicketWrite = input;
    const key = `${input.submitter.id}:${input.idempotencyKey}`;
    const prior = this.tickets.get(key);
    if (prior) return { ...prior, replayed: true };
    const ticket: SupportTicket = {
      ticketId: '12345678-0000-0000-0000-000000000000',
      submitter: input.submitter,
      orderId: input.orderId,
      category: input.category,
      priority: input.priority,
      status: 'open',
      channel: input.channel,
      subject: input.subject,
      description: input.description,
      assignedToId: null,
      assignedToRole: null,
      createdAt: input.now,
      updatedAt: input.now,
      resolvedAt: null,
      closedAt: null,
    };
    const event: SupportTicketEvent = {
      eventId: 'event-open',
      ticketId: ticket.ticketId,
      actor: input.submitter,
      fromStatus: null,
      toStatus: 'open',
      comment: null,
      channel: input.channel,
      createdAt: input.now,
    };
    const view = this.ticketView(ticket, [event], false);
    this.tickets.set(key, view);
    return view;
  }

  async transitionSupportTicket(
    input: Parameters<GrowthSupportStore['transitionSupportTicket']>[0],
  ): Promise<SupportTicketView> {
    const entry = [...this.tickets.entries()].find(
      ([, view]) => view.ticket.ticketId === input.ticketId,
    );
    if (!entry) throw new GrowthSupportError('Ticket not found.', 'NOT_FOUND');
    const [key, current] = entry;
    const priorEvent = current.events.find(
      (event) => event.actor.id === input.actor.id && event.toStatus === input.toStatus,
    );
    if (priorEvent && current.replayed) return { ...current, replayed: true };
    const ticket = {
      ...current.ticket,
      status: input.toStatus,
      updatedAt: input.now,
      resolvedAt: input.toStatus === 'resolved' ? input.now : null,
      closedAt: input.toStatus === 'closed' ? input.now : null,
    };
    const event: SupportTicketEvent = {
      eventId: `event-${current.events.length}`,
      ticketId: input.ticketId,
      actor: input.actor,
      fromStatus: current.ticket.status,
      toStatus: input.toStatus,
      comment: input.comment,
      channel: input.channel,
      createdAt: input.now,
    };
    const view = this.ticketView(ticket, [...current.events, event], false);
    this.tickets.set(key, view);
    return view;
  }

  async getSupportTicket(
    ticketId: string,
    actor: { id: string; role: 'client' | 'driver' | 'admin' | 'operator' },
  ): Promise<SupportTicketView | null> {
    const view = [...this.tickets.values()].find((item) => item.ticket.ticketId === ticketId);
    if (!view) return null;
    if (actor.role === 'admin' || actor.role === 'operator') return view;
    return view.ticket.submitter.id === actor.id ? view : null;
  }

  async submitTripReview(
    input: Parameters<GrowthSupportStore['submitTripReview']>[0],
  ): Promise<TripReview> {
    const key = `${input.reviewer.id}:${input.idempotencyKey}`;
    const existing = this.reviews.get(key);
    if (existing) {
      if (existing.hash !== input.payloadSha256) {
        throw new GrowthSupportError('Idempotency payload conflict.', 'IDEMPOTENCY_CONFLICT');
      }
      return { ...existing.review, replayed: true };
    }
    const reviewerTrip = `${input.orderId}:${input.reviewer.id}:${input.reviewer.role}`;
    if (this.reviewedTripActors.has(reviewerTrip)) {
      throw new GrowthSupportError('Already reviewed.', 'ALREADY_REVIEWED');
    }
    const review: TripReview = {
      reviewId: `review-${this.reviews.size + 1}`,
      orderId: input.orderId,
      reviewer: input.reviewer,
      reviewee: {
        id: input.reviewer.role === 'client' ? 'trip-driver' : 'trip-client',
        role: input.reviewer.role === 'client' ? 'driver' : 'client',
      },
      rating: input.rating,
      reviewText: input.reviewText,
      publicConsent: input.publicConsent,
      createdAt: input.now,
      replayed: false,
    };
    this.reviews.set(key, { hash: input.payloadSha256, review });
    this.reviewedTripActors.add(reviewerTrip);
    return review;
  }

  async getTrustSummary(subject: {
    id: string;
    role: 'client' | 'driver';
  }): Promise<PublicTrustSummary | null> {
    const summary = this.trustSummaries.get(`${subject.role}:${subject.id}`);
    return summary && summary.ratingCount >= 5 ? summary : null;
  }

  private ticketView(
    ticket: SupportTicket,
    events: SupportTicketEvent[],
    replayed: boolean,
  ): SupportTicketView {
    return {
      ticket,
      events,
      lowBandwidthSummary: formatSupportTicketSummary(ticket),
      replayed,
    };
  }
}

describe('GrowthSupportService', () => {
  const store = new MemoryGrowthSupportStore();
  const service = new GrowthSupportService({ store, clock: () => new Date(NOW) });

  beforeEach(() => {
    store.referralCodes.clear();
    store.attributions.clear();
    store.rewards.clear();
    store.tickets.clear();
    store.reviews.clear();
    store.reviewedTripActors.clear();
    store.trustSummaries.clear();
    store.rewardGrantCount = 0;
    store.lastReferralCodeWrite = null;
    store.lastTicketWrite = null;
  });

  it('creates a normalized referral code with bounded reward and expiry metadata', async () => {
    const referral = await service.createReferralCode({
      owner: { id: 'client-owner', role: 'client' },
      currency_code: 'usd',
      reward_amount_minor: 250,
      max_uses: 4,
      expires_at: '2026-12-01T12:00:00.000Z',
      idempotency_key: 'code-create-1',
    });

    expect(referral).toMatchObject({
      owner: { id: 'client-owner', role: 'client' },
      currencyCode: 'USD',
      rewardAmountMinor: '250',
      maxUses: 4,
      replayed: false,
    });
    expect(store.lastReferralCodeWrite?.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(await service.lookupReferralCode('kona1234abcd')).toMatchObject({
      code: 'KONA1234ABCD',
      currencyCode: 'USD',
      rewardAmountMinor: '250',
    });
  });

  it('rejects invalid referral values before persistence', async () => {
    await expect(
      service.createReferralCode({
        owner: { id: 'owner', role: 'client' },
        currency_code: 'US',
        reward_amount_minor: 0,
        idempotency_key: 'invalid-code',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(store.lastReferralCodeWrite).toBeNull();
  });

  it('records referral attribution idempotently for a referred account', async () => {
    const input = {
      code: 'kona1234abcd',
      referred: { id: 'new-client', role: 'client' as const },
      idempotency_key: 'attribution-1',
    };
    const first = await service.attributeReferral(input);
    const replay = await service.attributeReferral(input);

    expect(first).toMatchObject({
      referred: input.referred,
      status: 'pending',
      replayed: false,
    });
    expect(replay).toMatchObject({ attributionId: first.attributionId, replayed: true });
  });

  it('grants a concurrent referral reward once and replays the posted ledger reference', async () => {
    const input = {
      attribution_id: 'attribution-id',
      qualifying_order_id: 'completed-order',
      idempotency_key: 'reward-1',
    };
    const [first, concurrentReplay] = await Promise.all([
      service.qualifyReferralReward(input),
      service.qualifyReferralReward(input),
    ]);

    expect(store.rewardGrantCount).toBe(1);
    expect(first).toMatchObject({
      amountMinor: '250',
      status: 'posted',
      replayed: false,
      ledgerTransactionId: 'ledger-transaction-id',
    });
    expect(concurrentReplay).toMatchObject({
      rewardId: first.rewardId,
      ledgerTransactionId: first.ledgerTransactionId,
      replayed: true,
    });
    await expect(
      service.qualifyReferralReward({ ...input, qualifying_order_id: 'different-order' }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect(store.rewardGrantCount).toBe(1);
  });

  it('creates a low-bandwidth support ticket and persists dispute/SMS metadata', async () => {
    const ticket = await service.createSupportTicket({
      submitter: { id: 'client-1', role: 'client' },
      order_id: 'order-1',
      category: 'dispute',
      priority: 'high',
      channel: 'sms',
      subject: 'Fare was charged twice',
      description: 'Please review the duplicate charge.',
      idempotency_key: 'ticket-create-1',
    });

    expect(ticket.ticket).toMatchObject({
      category: 'dispute',
      priority: 'high',
      status: 'open',
      channel: 'sms',
    });
    expect(ticket.events).toHaveLength(1);
    expect(ticket.lowBandwidthSummary).toContain('KONA T');
    expect(ticket.lowBandwidthSummary).toContain('dispute: Fare was charged twice');
    expect(store.lastTicketWrite?.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('records staff status transitions and preserves the event trail', async () => {
    const created = await service.createSupportTicket({
      submitter: { id: 'driver-1', role: 'driver' },
      category: 'trip',
      subject: 'Trip support',
      description: 'Need help with this trip.',
      idempotency_key: 'ticket-create-2',
    });
    const updated = await service.transitionSupportTicket({
      ticket_id: created.ticket.ticketId,
      actor: { id: 'operator-1', role: 'operator' },
      to_status: 'triaged',
      comment: 'Assigned for review.',
      channel: 'ussd',
      idempotency_key: 'ticket-event-1',
    });

    expect(updated.ticket.status).toBe('triaged');
    expect(updated.events).toHaveLength(2);
    expect(updated.events[1]).toMatchObject({
      fromStatus: 'open',
      toStatus: 'triaged',
      actor: { id: 'operator-1', role: 'operator' },
      channel: 'ussd',
    });
  });

  it('keeps low-bandwidth summaries compact, ASCII-safe, and free of private descriptions', () => {
    const summary = formatSupportTicketSummary({
      ticketId: '12345678-0000-0000-0000-000000000000',
      status: 'waiting_customer',
      category: 'pickup',
      subject: 'Café pickup',
    });

    expect(summary).toBe('KONA T12345678 waiting customer pickup: Cafe pickup');
    expect(summary.length).toBeLessThanOrEqual(160);
    expect(summary).not.toContain('description');
  });

  it('submits one review per reviewer/trip and replays the same idempotency key', async () => {
    const input = {
      order_id: 'completed-order',
      reviewer: { id: 'client-reviewer', role: 'client' as const },
      rating: 5,
      review_text: 'Arrived safely.',
      public_consent: true,
      idempotency_key: 'review-1',
    };
    const first = await service.submitTripReview(input);
    const replay = await service.submitTripReview(input);

    expect(first).toMatchObject({
      orderId: input.order_id,
      reviewer: input.reviewer,
      reviewee: { role: 'driver' },
      rating: 5,
      publicConsent: true,
      replayed: false,
    });
    expect(replay).toMatchObject({ reviewId: first.reviewId, replayed: true });
    await expect(
      service.submitTripReview({ ...input, idempotency_key: 'review-duplicate' }),
    ).rejects.toMatchObject({ code: 'ALREADY_REVIEWED' });
  });

  it('does not expose trust scores below five consenting reviews', async () => {
    const subject = { id: 'driver-reviewee', role: 'driver' as const };
    store.trustSummaries.set('driver:driver-reviewee', {
      subject,
      ratingCount: 4,
      averageRating: 4.8,
    });
    expect(await service.getTrustSummary(subject)).toBeNull();

    store.trustSummaries.set('driver:driver-reviewee', {
      subject,
      ratingCount: 5,
      averageRating: 4.8,
    });
    expect(await service.getTrustSummary(subject)).toEqual({
      subject,
      ratingCount: 5,
      averageRating: 4.8,
    });
  });
});

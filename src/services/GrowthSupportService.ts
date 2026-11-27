import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex as defaultKnex } from '../database/knex';

export type GrowthParticipantRole = 'client' | 'driver';
export type SupportActorRole = GrowthParticipantRole | 'admin' | 'operator';
export type SupportChannel = 'app' | 'sms' | 'ussd';
export type SupportCategory =
  | 'trip'
  | 'payment'
  | 'safety'
  | 'pickup'
  | 'driver'
  | 'app'
  | 'dispute'
  | 'other';
export type SupportPriority = 'low' | 'normal' | 'high' | 'urgent';
export type SupportTicketStatus =
  | 'open'
  | 'triaged'
  | 'in_progress'
  | 'waiting_customer'
  | 'resolved'
  | 'closed';

export interface GrowthActor {
  id: string;
  role: GrowthParticipantRole;
}

export interface ReferralCode {
  referralCodeId: string;
  code: string;
  owner: GrowthActor;
  currencyCode: string;
  rewardAmountMinor: string;
  maxUses: number | null;
  usesCount: number;
  isActive: boolean;
  expiresAt: Date | null;
  createdAt: Date;
  replayed: boolean;
}

export interface ReferralCodePreview {
  code: string;
  currencyCode: string;
  rewardAmountMinor: string;
  availableUses: number | null;
  expiresAt: Date | null;
}

export interface ReferralAttribution {
  attributionId: string;
  referralCodeId: string;
  referrer: GrowthActor;
  referred: GrowthActor;
  currencyCode: string;
  rewardAmountMinor: string;
  status: 'pending' | 'rewarded' | 'rejected';
  qualifyingOrderId: string | null;
  attributedAt: Date;
  qualifiedAt: Date | null;
  replayed: boolean;
}

export interface ReferralReward {
  rewardId: string;
  attributionId: string;
  rewardee: GrowthActor;
  currencyCode: string;
  amountMinor: string;
  ledgerTransactionId: string;
  status: 'posted';
  createdAt: Date;
  postedAt: Date;
  replayed: boolean;
}

export interface SupportTicket {
  ticketId: string;
  submitter: GrowthActor;
  orderId: string | null;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportTicketStatus;
  channel: SupportChannel;
  subject: string;
  description: string;
  assignedToId: string | null;
  assignedToRole: 'admin' | 'operator' | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  closedAt: Date | null;
}

export interface SupportTicketEvent {
  eventId: string;
  ticketId: string;
  actor: { id: string; role: SupportActorRole };
  fromStatus: SupportTicketStatus | null;
  toStatus: SupportTicketStatus;
  comment: string | null;
  channel: SupportChannel;
  createdAt: Date;
}

export interface SupportTicketView {
  ticket: SupportTicket;
  events: SupportTicketEvent[];
  lowBandwidthSummary: string;
  replayed: boolean;
}

export interface TripReview {
  reviewId: string;
  orderId: string;
  reviewer: GrowthActor;
  reviewee: GrowthActor;
  rating: number;
  reviewText: string | null;
  publicConsent: boolean;
  createdAt: Date;
  replayed: boolean;
}

export interface PublicTrustSummary {
  subject: GrowthActor;
  ratingCount: number;
  averageRating: number;
}

export interface CreateReferralCodeInput {
  owner: GrowthActor;
  currency_code: string;
  reward_amount_minor: string | number;
  max_uses?: number | null;
  expires_at?: Date | string | null;
  idempotency_key: string;
}

export interface AttributeReferralInput {
  code: string;
  referred: GrowthActor;
  idempotency_key: string;
}

export interface QualifyReferralInput {
  attribution_id: string;
  qualifying_order_id: string;
  idempotency_key: string;
}

export interface CreateSupportTicketInput {
  submitter: GrowthActor;
  order_id?: string | null;
  category: SupportCategory;
  priority?: SupportPriority;
  channel?: SupportChannel;
  subject: string;
  description: string;
  idempotency_key: string;
}

export interface TransitionSupportTicketInput {
  ticket_id: string;
  actor: { id: string; role: SupportActorRole };
  to_status: SupportTicketStatus;
  comment?: string | null;
  channel?: SupportChannel;
  idempotency_key: string;
}

export interface SubmitTripReviewInput {
  order_id: string;
  reviewer: GrowthActor;
  rating: number;
  review_text?: string | null;
  public_consent?: boolean;
  idempotency_key: string;
}

interface ReferralCodeWrite {
  owner: GrowthActor;
  currencyCode: string;
  rewardAmountMinor: string;
  maxUses: number | null;
  expiresAt: Date | null;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

interface AttributionWrite {
  code: string;
  referred: GrowthActor;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

interface RewardWrite {
  attributionId: string;
  qualifyingOrderId: string;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

interface SupportTicketWrite {
  submitter: GrowthActor;
  orderId: string | null;
  category: SupportCategory;
  priority: SupportPriority;
  channel: SupportChannel;
  subject: string;
  description: string;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

interface SupportTransitionWrite {
  ticketId: string;
  actor: { id: string; role: SupportActorRole };
  toStatus: SupportTicketStatus;
  comment: string | null;
  channel: SupportChannel;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

interface TripReviewWrite {
  orderId: string;
  reviewer: GrowthActor;
  rating: number;
  reviewText: string | null;
  publicConsent: boolean;
  idempotencyKey: string;
  payloadSha256: string;
  now: Date;
}

export interface GrowthSupportStore {
  createReferralCode(input: ReferralCodeWrite): Promise<ReferralCode>;
  lookupReferralCode(code: string, now: Date): Promise<ReferralCodePreview | null>;
  attributeReferral(input: AttributionWrite): Promise<ReferralAttribution>;
  qualifyReferralReward(input: RewardWrite): Promise<ReferralReward>;
  createSupportTicket(input: SupportTicketWrite): Promise<SupportTicketView>;
  transitionSupportTicket(input: SupportTransitionWrite): Promise<SupportTicketView>;
  getSupportTicket(
    ticketId: string,
    actor: { id: string; role: SupportActorRole },
  ): Promise<SupportTicketView | null>;
  submitTripReview(input: TripReviewWrite): Promise<TripReview>;
  getTrustSummary(subject: GrowthActor): Promise<PublicTrustSummary | null>;
}

export class GrowthSupportError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_INPUT'
      | 'NOT_FOUND'
      | 'CODE_INACTIVE'
      | 'ALREADY_ATTRIBUTED'
      | 'NOT_QUALIFIED'
      | 'ALREADY_REWARDED'
      | 'INSUFFICIENT_TREASURY'
      | 'NOT_AUTHORIZED'
      | 'INVALID_TRANSITION'
      | 'NOT_PARTICIPANT'
      | 'ALREADY_REVIEWED'
      | 'IDEMPOTENCY_CONFLICT',
  ) {
    super(message);
    this.name = 'GrowthSupportError';
  }
}

interface ReferralCodeRow {
  referral_code_id: string;
  code: string;
  owner_id: string;
  owner_role: GrowthParticipantRole;
  currency_code: string;
  reward_amount_minor: string | number;
  max_uses: number | null;
  uses_count: number;
  is_active: boolean;
  expires_at: Date | null;
  idempotency_key: string;
  payload_sha256: string;
  created_at: Date;
}

interface AttributionRow {
  attribution_id: string;
  referral_code_id: string;
  referrer_id: string;
  referrer_role: GrowthParticipantRole;
  referred_id: string;
  referred_role: GrowthParticipantRole;
  currency_code: string;
  reward_amount_minor: string | number;
  status: ReferralAttribution['status'];
  qualifying_order_id: string | null;
  attributed_at: Date;
  qualified_at: Date | null;
  idempotency_key: string;
  payload_sha256: string;
}

interface RewardRow {
  reward_id: string;
  attribution_id: string;
  rewardee_id: string;
  rewardee_role: GrowthParticipantRole;
  currency_code: string;
  amount_minor: string | number;
  ledger_transaction_id: string | null;
  status: 'pending' | 'posted';
  idempotency_key: string;
  payload_sha256: string;
  created_at: Date;
  posted_at: Date | null;
}

interface TicketRow {
  ticket_id: string;
  submitter_id: string;
  submitter_role: GrowthParticipantRole;
  order_id: string | null;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportTicketStatus;
  channel: SupportChannel;
  subject: string;
  description: string;
  assigned_to_id: string | null;
  assigned_to_role: 'admin' | 'operator' | null;
  idempotency_key: string;
  payload_sha256: string;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  closed_at: Date | null;
}

interface TicketEventRow {
  event_id: string;
  ticket_id: string;
  actor_id: string;
  actor_role: SupportActorRole;
  from_status: SupportTicketStatus | null;
  to_status: SupportTicketStatus;
  comment: string | null;
  channel: SupportChannel;
  created_at: Date;
}

interface LedgerAccountRow {
  ledger_account_id: string;
  account_type: string;
  currency_code: string;
  client_id: string | null;
  driver_id: string | null;
  current_balance_minor: number | string;
  is_active: boolean;
}

interface QualifyingOrderRow {
  order_id: string;
  client_id: string;
  active_driver_id: string | null;
  status: string;
}

interface TripReviewRow {
  review_id: string;
  order_id: string;
  reviewer_id: string;
  reviewer_role: GrowthParticipantRole;
  reviewee_id: string;
  reviewee_role: GrowthParticipantRole;
  rating: number;
  review_text: string | null;
  public_consent: boolean;
  idempotency_key: string;
  payload_sha256: string;
  created_at: Date;
}

interface PublicTrustSummaryRow {
  reviewee_id: string;
  reviewee_role: GrowthParticipantRole;
  rating_count: number;
  average_rating: string | number;
}

function hashPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}

function validateId(value: unknown, name: string, maxLength = 128): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength) {
    throw new GrowthSupportError(`${name} is invalid.`, 'INVALID_INPUT');
  }
  return value.trim();
}

function normalizeActor(actor: GrowthActor, name: string): GrowthActor {
  if (!actor || (actor.role !== 'client' && actor.role !== 'driver')) {
    throw new GrowthSupportError(`${name} role must be client or driver.`, 'INVALID_INPUT');
  }
  return {
    id: validateId(actor.id, `${name} id`),
    role: actor.role,
  };
}

function normalizeActorWithStaff(
  actor: { id: string; role: SupportActorRole },
  name: string,
): { id: string; role: SupportActorRole } {
  if (
    !actor ||
    !['client', 'driver', 'admin', 'operator'].includes(actor.role)
  ) {
    throw new GrowthSupportError(`${name} role is invalid.`, 'INVALID_INPUT');
  }
  return {
    id: validateId(actor.id, `${name} id`),
    role: actor.role,
  };
}

function normalizeIdempotencyKey(value: string): string {
  return validateId(value, 'Idempotency key');
}

function normalizeCurrencyCode(value: string): string {
  const currencyCode = validateId(value, 'Currency code', 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw new GrowthSupportError('Currency code must be a three-letter ISO code.', 'INVALID_INPUT');
  }
  return currencyCode;
}

function normalizeMinorAmount(value: string | number): string {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new GrowthSupportError(
      'Numeric reward amounts must be safe integers; use a string for larger values.',
      'INVALID_INPUT',
    );
  }
  const stringValue = String(value);
  if (!/^[1-9]\d*$/.test(stringValue)) {
    throw new GrowthSupportError('Reward amount must be a positive integer in minor units.', 'INVALID_INPUT');
  }
  const amount = BigInt(stringValue);
  if (amount > 9_223_372_036_854_775_807n) {
    throw new GrowthSupportError('Reward amount exceeds the supported range.', 'INVALID_INPUT');
  }
  return amount.toString();
}

function normalizeExpiration(
  value: Date | string | null | undefined,
  now: Date,
): Date | null {
  if (value == null) return null;
  const expiresAt = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (!Number.isFinite(expiresAt.getTime())) {
    throw new GrowthSupportError('Referral expiry must be a valid timestamp.', 'INVALID_INPUT');
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw new GrowthSupportError('Referral expiry must be in the future.', 'INVALID_INPUT');
  }
  return expiresAt;
}

function normalizeReferralCode(value: string): string {
  const code = validateId(value, 'Referral code', 24).toUpperCase();
  if (!/^[A-Z0-9-]{4,24}$/.test(code)) {
    throw new GrowthSupportError('Referral code format is invalid.', 'INVALID_INPUT');
  }
  return code;
}

function normalizeText(value: string, name: string, maximum: number): string {
  const text = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length === 0 || text.length > maximum) {
    throw new GrowthSupportError(`${name} must contain 1 to ${maximum} characters.`, 'INVALID_INPUT');
  }
  return text;
}

function toDate(value: Date | string | null): Date | null {
  return value === null ? null : new Date(value);
}

function mapReferralCode(row: ReferralCodeRow, replayed: boolean): ReferralCode {
  return {
    referralCodeId: row.referral_code_id,
    code: row.code,
    owner: { id: row.owner_id, role: row.owner_role },
    currencyCode: row.currency_code,
    rewardAmountMinor: String(row.reward_amount_minor),
    maxUses: row.max_uses,
    usesCount: Number(row.uses_count),
    isActive: row.is_active,
    expiresAt: toDate(row.expires_at),
    createdAt: new Date(row.created_at),
    replayed,
  };
}

function mapAttribution(row: AttributionRow, replayed: boolean): ReferralAttribution {
  return {
    attributionId: row.attribution_id,
    referralCodeId: row.referral_code_id,
    referrer: { id: row.referrer_id, role: row.referrer_role },
    referred: { id: row.referred_id, role: row.referred_role },
    currencyCode: row.currency_code,
    rewardAmountMinor: String(row.reward_amount_minor),
    status: row.status,
    qualifyingOrderId: row.qualifying_order_id,
    attributedAt: new Date(row.attributed_at),
    qualifiedAt: toDate(row.qualified_at),
    replayed,
  };
}

function mapReward(row: RewardRow, replayed: boolean): ReferralReward {
  if (row.status !== 'posted' || !row.ledger_transaction_id || !row.posted_at) {
    throw new GrowthSupportError('Referral reward is not fully posted.', 'NOT_QUALIFIED');
  }
  return {
    rewardId: row.reward_id,
    attributionId: row.attribution_id,
    rewardee: { id: row.rewardee_id, role: row.rewardee_role },
    currencyCode: row.currency_code,
    amountMinor: String(row.amount_minor),
    ledgerTransactionId: row.ledger_transaction_id,
    status: 'posted',
    createdAt: new Date(row.created_at),
    postedAt: new Date(row.posted_at),
    replayed,
  };
}

function mapTicket(row: TicketRow): SupportTicket {
  return {
    ticketId: row.ticket_id,
    submitter: { id: row.submitter_id, role: row.submitter_role },
    orderId: row.order_id,
    category: row.category,
    priority: row.priority,
    status: row.status,
    channel: row.channel,
    subject: row.subject,
    description: row.description,
    assignedToId: row.assigned_to_id,
    assignedToRole: row.assigned_to_role,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    resolvedAt: toDate(row.resolved_at),
    closedAt: toDate(row.closed_at),
  };
}

function mapTicketEvent(row: TicketEventRow): SupportTicketEvent {
  return {
    eventId: row.event_id,
    ticketId: row.ticket_id,
    actor: { id: row.actor_id, role: row.actor_role },
    fromStatus: row.from_status,
    toStatus: row.to_status,
    comment: row.comment,
    channel: row.channel,
    createdAt: new Date(row.created_at),
  };
}

function mapTripReview(row: TripReviewRow, replayed: boolean): TripReview {
  return {
    reviewId: row.review_id,
    orderId: row.order_id,
    reviewer: { id: row.reviewer_id, role: row.reviewer_role },
    reviewee: { id: row.reviewee_id, role: row.reviewee_role },
    rating: Number(row.rating),
    reviewText: row.review_text,
    publicConsent: row.public_consent,
    createdAt: new Date(row.created_at),
    replayed,
  };
}

function asciiCompact(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/[^A-Za-z0-9 .,!?':-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatSupportTicketSummary(ticket: Pick<
  SupportTicket,
  'ticketId' | 'status' | 'category' | 'subject'
>): string {
  const summary = asciiCompact(
    `KONA T${ticket.ticketId.slice(0, 8).toUpperCase()} ${ticket.status} ${ticket.category}: ${ticket.subject}`,
  );
  return summary.length <= 160 ? summary : summary.slice(0, 160).trimEnd();
}

function assertSupportTransition(
  ticket: TicketRow,
  actor: { id: string; role: SupportActorRole },
  toStatus: SupportTicketStatus,
): void {
  const staff = actor.role === 'admin' || actor.role === 'operator';
  const isSubmitter =
    ticket.submitter_id === actor.id && ticket.submitter_role === actor.role;
  if (!staff && !isSubmitter) {
    throw new GrowthSupportError('Actor is not authorized for this support ticket.', 'NOT_AUTHORIZED');
  }

  const allowed: Record<SupportTicketStatus, readonly SupportTicketStatus[]> = {
    open: ['triaged', 'closed'],
    triaged: ['in_progress', 'waiting_customer', 'resolved', 'closed'],
    in_progress: ['waiting_customer', 'resolved', 'closed'],
    waiting_customer: ['in_progress', 'resolved', 'closed'],
    resolved: ['open', 'in_progress', 'closed'],
    closed: [],
  };
  if (!allowed[ticket.status].includes(toStatus)) {
    throw new GrowthSupportError(
      `Transition from ${ticket.status} to ${toStatus} is not allowed.`,
      'INVALID_TRANSITION',
    );
  }
  if (!staff && !(ticket.status === 'resolved' && toStatus === 'open')) {
    throw new GrowthSupportError(
      'Only support staff may change ticket status; submitters may reopen resolved tickets.',
      'NOT_AUTHORIZED',
    );
  }
}

class KnexGrowthSupportStore implements GrowthSupportStore {
  constructor(private readonly db: Knex) {}

  async createReferralCode(input: ReferralCodeWrite): Promise<ReferralCode> {
    return this.db.transaction(async (trx) => {
      const ownerExists = await this.userExists(trx, input.owner);
      if (!ownerExists) throw new GrowthSupportError('Referral code owner was not found.', 'NOT_FOUND');

      const prior = await trx('referral_codes')
        .where({ idempotency_key: input.idempotencyKey })
        .forUpdate()
        .first<ReferralCodeRow>();
      if (prior) {
        this.assertSamePayload(prior.payload_sha256, input.payloadSha256);
        return mapReferralCode(prior, true);
      }

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = `K${randomBytes(6).toString('hex').toUpperCase()}`;
        const inserted = (await trx('referral_codes')
          .insert({
            code,
            owner_id: input.owner.id,
            owner_role: input.owner.role,
            currency_code: input.currencyCode,
            reward_amount_minor: input.rewardAmountMinor,
            max_uses: input.maxUses,
            uses_count: 0,
            is_active: true,
            expires_at: input.expiresAt,
            idempotency_key: input.idempotencyKey,
            payload_sha256: input.payloadSha256,
            created_at: input.now,
          })
          .onConflict()
          .ignore()
          .returning('*')) as ReferralCodeRow[];
        if (inserted[0]) return mapReferralCode(inserted[0], false);

        const replay = await trx('referral_codes')
          .where({ idempotency_key: input.idempotencyKey })
          .forUpdate()
          .first<ReferralCodeRow>();
        if (replay) {
          this.assertSamePayload(replay.payload_sha256, input.payloadSha256);
          return mapReferralCode(replay, true);
        }
      }
      throw new Error('[GrowthSupportService] Referral code collision retry limit reached.');
    });
  }

  async lookupReferralCode(code: string, now: Date): Promise<ReferralCodePreview | null> {
    const row = await this.db('referral_codes')
      .where({ code, is_active: true })
      .andWhere((query) => query.whereNull('expires_at').orWhere('expires_at', '>', now))
      .andWhere((query) => query.whereNull('max_uses').orWhereRaw('uses_count < max_uses'))
      .first<ReferralCodeRow>();
    if (!row) return null;
    return {
      code: row.code,
      currencyCode: row.currency_code,
      rewardAmountMinor: String(row.reward_amount_minor),
      availableUses: row.max_uses === null ? null : row.max_uses - Number(row.uses_count),
      expiresAt: toDate(row.expires_at),
    };
  }

  async attributeReferral(input: AttributionWrite): Promise<ReferralAttribution> {
    return this.db.transaction(async (trx) => {
      const prior = await trx('referral_attributions')
        .where({ idempotency_key: input.idempotencyKey })
        .forUpdate()
        .first<AttributionRow>();
      if (prior) {
        this.assertSamePayload(prior.payload_sha256, input.payloadSha256);
        return mapAttribution(prior, true);
      }

      const code = await trx('referral_codes')
        .where({ code: input.code })
        .forUpdate()
        .first<ReferralCodeRow>();
      if (
        !code ||
        !code.is_active ||
        (code.expires_at !== null && new Date(code.expires_at).getTime() <= input.now.getTime()) ||
        (code.max_uses !== null && Number(code.uses_count) >= code.max_uses)
      ) {
        throw new GrowthSupportError('Referral code is inactive or unavailable.', 'CODE_INACTIVE');
      }
      if (
        code.owner_id === input.referred.id &&
        code.owner_role === input.referred.role
      ) {
        throw new GrowthSupportError('A referral code owner cannot refer themselves.', 'INVALID_INPUT');
      }
      if (!(await this.userExists(trx, input.referred))) {
        throw new GrowthSupportError('Referred account was not found.', 'NOT_FOUND');
      }

      const inserted = (await trx('referral_attributions')
        .insert({
          referral_code_id: code.referral_code_id,
          referrer_id: code.owner_id,
          referrer_role: code.owner_role,
          referred_id: input.referred.id,
          referred_role: input.referred.role,
          currency_code: code.currency_code,
          reward_amount_minor: String(code.reward_amount_minor),
          status: 'pending',
          qualifying_order_id: null,
          attributed_at: input.now,
          qualified_at: null,
          idempotency_key: input.idempotencyKey,
          payload_sha256: input.payloadSha256,
        })
        .onConflict()
        .ignore()
        .returning('*')) as AttributionRow[];
      if (!inserted[0]) {
        const idemReplay = await trx('referral_attributions')
          .where({ idempotency_key: input.idempotencyKey })
          .forUpdate()
          .first<AttributionRow>();
        if (idemReplay) {
          this.assertSamePayload(idemReplay.payload_sha256, input.payloadSha256);
          return mapAttribution(idemReplay, true);
        }
        throw new GrowthSupportError(
          'This account has already been attributed to a referral.',
          'ALREADY_ATTRIBUTED',
        );
      }

      await trx('referral_codes')
        .where({ referral_code_id: code.referral_code_id })
        .update({ uses_count: Number(code.uses_count) + 1 });
      return mapAttribution(inserted[0], false);
    });
  }

  async qualifyReferralReward(input: RewardWrite): Promise<ReferralReward> {
    return this.db.transaction(async (trx) => {
      const priorReward = await trx('referral_rewards')
        .where({ idempotency_key: input.idempotencyKey })
        .forUpdate()
        .first<RewardRow>();
      if (priorReward) {
        this.assertSamePayload(priorReward.payload_sha256, input.payloadSha256);
        return mapReward(priorReward, true);
      }

      const attribution = await trx('referral_attributions')
        .where({ attribution_id: input.attributionId })
        .forUpdate()
        .first<AttributionRow>();
      if (!attribution) throw new GrowthSupportError('Referral attribution was not found.', 'NOT_FOUND');
      if (attribution.status !== 'pending') {
        throw new GrowthSupportError('Referral attribution is not pending qualification.', 'ALREADY_REWARDED');
      }

      const order = await trx('ride_orders')
        .where({ order_id: input.qualifyingOrderId })
        .forUpdate()
        .first<QualifyingOrderRow>();
      if (
        !order ||
        !['completed', 'settled'].includes(order.status) ||
        (attribution.referred_role === 'client' && order.client_id !== attribution.referred_id) ||
        (attribution.referred_role === 'driver' && order.active_driver_id !== attribution.referred_id)
      ) {
        throw new GrowthSupportError(
          'Referral reward requires a completed trip by the referred account.',
          'NOT_QUALIFIED',
        );
      }

      const pendingReward = (await trx('referral_rewards')
        .insert({
          attribution_id: attribution.attribution_id,
          rewardee_id: attribution.referrer_id,
          rewardee_role: attribution.referrer_role,
          currency_code: attribution.currency_code,
          amount_minor: String(attribution.reward_amount_minor),
          ledger_transaction_id: null,
          status: 'pending',
          idempotency_key: input.idempotencyKey,
          payload_sha256: input.payloadSha256,
          created_at: input.now,
          posted_at: null,
        })
        .onConflict()
        .ignore()
        .returning('*')) as RewardRow[];
      if (!pendingReward[0]) {
        const idemReplay = await trx('referral_rewards')
          .where({ idempotency_key: input.idempotencyKey })
          .forUpdate()
          .first<RewardRow>();
        if (idemReplay) {
          this.assertSamePayload(idemReplay.payload_sha256, input.payloadSha256);
          return mapReward(idemReplay, true);
        }
        throw new GrowthSupportError('Referral reward was already issued.', 'ALREADY_REWARDED');
      }

      const rewardAmount = BigInt(String(attribution.reward_amount_minor));
      const rewardAccount = await this.ensureRewardAccount(trx, {
        rewardee: { id: attribution.referrer_id, role: attribution.referrer_role },
        currencyCode: attribution.currency_code,
      });
      const treasury = await trx('ledger_accounts')
        .where({
          account_type: 'platform_treasury',
          currency_code: attribution.currency_code,
          is_active: true,
        })
        .forUpdate()
        .first<LedgerAccountRow>();
      if (!treasury || BigInt(String(treasury.current_balance_minor)) < rewardAmount) {
        throw new GrowthSupportError(
          'Platform treasury has insufficient funds for this referral reward.',
          'INSUFFICIENT_TREASURY',
        );
      }

      const ledgerTransactionId = randomUUID();
      await trx('ledger_transactions').insert({
        ledger_transaction_id: ledgerTransactionId,
        order_id: order.order_id,
        escrow_id: null,
        transaction_type: 'referral_reward',
        status: 'posted',
        currency_code: attribution.currency_code,
        external_reference: `referral-reward:${input.idempotencyKey}`,
        description: `Referral reward ${pendingReward[0].reward_id}`,
        created_at: input.now,
        posted_at: input.now,
      });
      await trx('ledger_entries').insert([
        {
          ledger_transaction_id: ledgerTransactionId,
          ledger_account_id: treasury.ledger_account_id,
          entry_side: 'debit',
          amount_minor: rewardAmount.toString(),
          created_at: input.now,
        },
        {
          ledger_transaction_id: ledgerTransactionId,
          ledger_account_id: rewardAccount.ledger_account_id,
          entry_side: 'credit',
          amount_minor: rewardAmount.toString(),
          created_at: input.now,
        },
      ]);

      await trx('referral_rewards')
        .where({ reward_id: pendingReward[0].reward_id })
        .update({
          ledger_transaction_id: ledgerTransactionId,
          status: 'posted',
          posted_at: input.now,
        });
      await trx('referral_attributions')
        .where({ attribution_id: attribution.attribution_id })
        .update({
          status: 'rewarded',
          qualifying_order_id: order.order_id,
          qualified_at: input.now,
        });
      if (attribution.referrer_role === 'driver') {
        await trx('driver_states')
          .where({ driver_id: attribution.referrer_id })
          .update({
            driver_split_ledger_balance_minor: trx.raw(
              '(SELECT COALESCE(SUM(current_balance_minor), 0) FROM ledger_accounts WHERE driver_id = ? AND account_type = ?)',
              [attribution.referrer_id, 'driver_cashout'],
            ),
            updated_at: input.now,
          });
      }

      const posted = {
        ...pendingReward[0],
        ledger_transaction_id: ledgerTransactionId,
        status: 'posted' as const,
        posted_at: input.now,
      };
      return mapReward(posted, false);
    });
  }

  async createSupportTicket(input: SupportTicketWrite): Promise<SupportTicketView> {
    return this.db.transaction(async (trx) => {
      if (!(await this.userExists(trx, input.submitter))) {
        throw new GrowthSupportError('Support ticket submitter was not found.', 'NOT_FOUND');
      }
      const prior = await trx('support_tickets')
        .where({
          submitter_id: input.submitter.id,
          idempotency_key: input.idempotencyKey,
        })
        .forUpdate()
        .first<TicketRow>();
      if (prior) {
        this.assertSamePayload(prior.payload_sha256, input.payloadSha256);
        return this.loadTicketView(trx, prior, true);
      }

      const inserted = (await trx('support_tickets')
        .insert({
          submitter_id: input.submitter.id,
          submitter_role: input.submitter.role,
          order_id: input.orderId,
          category: input.category,
          priority: input.priority,
          status: 'open',
          channel: input.channel,
          subject: input.subject,
          description: input.description,
          assigned_to_id: null,
          assigned_to_role: null,
          idempotency_key: input.idempotencyKey,
          payload_sha256: input.payloadSha256,
          created_at: input.now,
          updated_at: input.now,
          resolved_at: null,
          closed_at: null,
        })
        .onConflict()
        .ignore()
        .returning('*')) as TicketRow[];
      if (!inserted[0]) {
        const replay = await trx('support_tickets')
          .where({
            submitter_id: input.submitter.id,
            idempotency_key: input.idempotencyKey,
          })
          .forUpdate()
          .first<TicketRow>();
        if (!replay) {
          throw new GrowthSupportError('Support ticket idempotency conflict.', 'IDEMPOTENCY_CONFLICT');
        }
        this.assertSamePayload(replay.payload_sha256, input.payloadSha256);
        return this.loadTicketView(trx, replay, true);
      }

      await trx('support_ticket_events').insert({
        ticket_id: inserted[0].ticket_id,
        actor_id: input.submitter.id,
        actor_role: input.submitter.role,
        from_status: null,
        to_status: 'open',
        comment: null,
        channel: input.channel,
        idempotency_key: input.idempotencyKey,
        payload_sha256: input.payloadSha256,
        created_at: input.now,
      });
      return this.loadTicketView(trx, inserted[0], false);
    });
  }

  async transitionSupportTicket(input: SupportTransitionWrite): Promise<SupportTicketView> {
    return this.db.transaction(async (trx) => {
      const ticket = await trx('support_tickets')
        .where({ ticket_id: input.ticketId })
        .forUpdate()
        .first<TicketRow>();
      if (!ticket) throw new GrowthSupportError('Support ticket was not found.', 'NOT_FOUND');

      const priorEvent = await trx('support_ticket_events')
        .where({ ticket_id: input.ticketId, idempotency_key: input.idempotencyKey })
        .forUpdate()
        .first<TicketEventRow & { payload_sha256: string }>();
      if (priorEvent) {
        this.assertSamePayload(priorEvent.payload_sha256, input.payloadSha256);
        return this.loadTicketView(trx, ticket, true);
      }

      assertSupportTransition(ticket, input.actor, input.toStatus);
      await trx('support_ticket_events').insert({
        ticket_id: ticket.ticket_id,
        actor_id: input.actor.id,
        actor_role: input.actor.role,
        from_status: ticket.status,
        to_status: input.toStatus,
        comment: input.comment,
        channel: input.channel,
        idempotency_key: input.idempotencyKey,
        payload_sha256: input.payloadSha256,
        created_at: input.now,
      });
      await trx('support_tickets')
        .where({ ticket_id: ticket.ticket_id })
        .update({
          status: input.toStatus,
          updated_at: input.now,
          resolved_at:
            input.toStatus === 'resolved'
              ? input.now
              : ticket.status === 'resolved' && input.toStatus === 'open'
                ? null
                : ticket.resolved_at,
          closed_at:
            input.toStatus === 'closed'
              ? input.now
              : ticket.status === 'resolved' && input.toStatus === 'open'
                ? null
                : ticket.closed_at,
        });
      const updated = {
        ...ticket,
        status: input.toStatus,
        updated_at: input.now,
        resolved_at:
          input.toStatus === 'resolved'
            ? input.now
            : ticket.status === 'resolved' && input.toStatus === 'open'
              ? null
              : ticket.resolved_at,
        closed_at:
          input.toStatus === 'closed'
            ? input.now
            : ticket.status === 'resolved' && input.toStatus === 'open'
              ? null
              : ticket.closed_at,
      };
      return this.loadTicketView(trx, updated, false);
    });
  }

  async getSupportTicket(
    ticketId: string,
    actor: { id: string; role: SupportActorRole },
  ): Promise<SupportTicketView | null> {
    const ticket = await this.db('support_tickets')
      .where({ ticket_id: ticketId })
      .first<TicketRow>();
    if (!ticket) return null;
    const staff = actor.role === 'admin' || actor.role === 'operator';
    if (
      !staff &&
      (ticket.submitter_id !== actor.id || ticket.submitter_role !== actor.role)
    ) {
      return null;
    }
    return this.loadTicketView(this.db, ticket, false);
  }

  async submitTripReview(input: TripReviewWrite): Promise<TripReview> {
    return this.db.transaction(async (trx) => {
      const prior = await trx('trip_reviews')
        .where({
          reviewer_id: input.reviewer.id,
          idempotency_key: input.idempotencyKey,
        })
        .forUpdate()
        .first<TripReviewRow>();
      if (prior) {
        this.assertSamePayload(prior.payload_sha256, input.payloadSha256);
        return mapTripReview(prior, true);
      }

      const order = await trx('ride_orders')
        .where({ order_id: input.orderId })
        .forUpdate()
        .first<QualifyingOrderRow>();
      if (!order || !['completed', 'settled'].includes(order.status)) {
        throw new GrowthSupportError(
          'A review can only be submitted for a completed trip.',
          'NOT_QUALIFIED',
        );
      }

      let reviewee: GrowthActor;
      if (input.reviewer.role === 'client') {
        if (order.client_id !== input.reviewer.id || !order.active_driver_id) {
          throw new GrowthSupportError(
            'Reviewer was not a participant in this completed trip.',
            'NOT_PARTICIPANT',
          );
        }
        reviewee = { id: order.active_driver_id, role: 'driver' };
      } else {
        if (order.active_driver_id !== input.reviewer.id) {
          throw new GrowthSupportError(
            'Reviewer was not a participant in this completed trip.',
            'NOT_PARTICIPANT',
          );
        }
        reviewee = { id: order.client_id, role: 'client' };
      }

      const inserted = (await trx('trip_reviews')
        .insert({
          order_id: input.orderId,
          reviewer_id: input.reviewer.id,
          reviewer_role: input.reviewer.role,
          reviewee_id: reviewee.id,
          reviewee_role: reviewee.role,
          rating: input.rating,
          review_text: input.reviewText,
          public_consent: input.publicConsent,
          idempotency_key: input.idempotencyKey,
          payload_sha256: input.payloadSha256,
          created_at: input.now,
        })
        .onConflict()
        .ignore()
        .returning('*')) as TripReviewRow[];
      if (inserted[0]) return mapTripReview(inserted[0], false);

      const idemReplay = await trx('trip_reviews')
        .where({
          reviewer_id: input.reviewer.id,
          idempotency_key: input.idempotencyKey,
        })
        .forUpdate()
        .first<TripReviewRow>();
      if (idemReplay) {
        this.assertSamePayload(idemReplay.payload_sha256, input.payloadSha256);
        return mapTripReview(idemReplay, true);
      }

      const existingTripReview = await trx('trip_reviews')
        .where({
          order_id: input.orderId,
          reviewer_id: input.reviewer.id,
          reviewer_role: input.reviewer.role,
        })
        .forUpdate()
        .first<TripReviewRow>();
      if (existingTripReview) {
        throw new GrowthSupportError(
          'This participant has already reviewed the completed trip.',
          'ALREADY_REVIEWED',
        );
      }
      throw new GrowthSupportError(
        'Review idempotency key conflicts with an existing review.',
        'IDEMPOTENCY_CONFLICT',
      );
    });
  }

  async getTrustSummary(subject: GrowthActor): Promise<PublicTrustSummary | null> {
    const row = await this.db('public_trust_signal_summaries')
      .where({
        reviewee_id: subject.id,
        reviewee_role: subject.role,
      })
      .first<PublicTrustSummaryRow>();
    if (!row) return null;
    return {
      subject: { id: row.reviewee_id, role: row.reviewee_role },
      ratingCount: Number(row.rating_count),
      averageRating: Number(row.average_rating),
    };
  }

  private async userExists(
    db: Knex | Knex.Transaction,
    actor: GrowthActor,
  ): Promise<boolean> {
    const table = actor.role === 'client' ? 'clients' : 'drivers';
    const key = actor.role === 'client' ? 'client_id' : 'driver_id';
    const query = db(table).where({ [key]: actor.id });
    if (actor.role === 'driver') query.andWhere({ is_active: true });
    return Boolean(await query.first(key));
  }

  private async ensureRewardAccount(
    trx: Knex.Transaction,
    input: { rewardee: GrowthActor; currencyCode: string },
  ): Promise<LedgerAccountRow> {
    const clientReward = input.rewardee.role === 'client';
    const accountType = clientReward ? 'client_payment_node' : 'driver_cashout';
    const ownerFilter = clientReward
      ? { client_id: input.rewardee.id, driver_id: null }
      : { driver_id: input.rewardee.id, client_id: null };
    await trx('ledger_accounts')
      .insert({
        ...ownerFilter,
        account_type: accountType,
        currency_code: input.currencyCode,
        account_name: `${clientReward ? 'Client payment node' : 'Driver cashout'} (${input.rewardee.id})`,
        current_balance_minor: 0,
        is_active: true,
      })
      .onConflict()
      .ignore();
    const account = await trx('ledger_accounts')
      .where({
        ...ownerFilter,
        account_type: accountType,
        currency_code: input.currencyCode,
        is_active: true,
      })
      .forUpdate()
      .first<LedgerAccountRow>();
    if (
      !account ||
      account.account_type !== accountType ||
      account.currency_code !== input.currencyCode
    ) {
      throw new Error('[GrowthSupportService] Reward recipient account could not be loaded.');
    }
    return account;
  }

  private async loadTicketView(
    db: Knex | Knex.Transaction,
    ticket: TicketRow,
    replayed: boolean,
  ): Promise<SupportTicketView> {
    const events = (await db('support_ticket_events')
      .where({ ticket_id: ticket.ticket_id })
      .orderBy('created_at', 'asc')
      .orderBy('event_id', 'asc')
      .select('*')) as TicketEventRow[];
    const mappedTicket = mapTicket(ticket);
    return {
      ticket: mappedTicket,
      events: events.map(mapTicketEvent),
      lowBandwidthSummary: formatSupportTicketSummary(mappedTicket),
      replayed,
    };
  }

  private assertSamePayload(existing: string, incoming: string): void {
    if (existing !== incoming) {
      throw new GrowthSupportError(
        'Idempotency key was already used with different data.',
        'IDEMPOTENCY_CONFLICT',
      );
    }
  }
}

export interface GrowthSupportServiceOptions {
  store?: GrowthSupportStore;
  db?: Knex;
  clock?: () => Date;
}

export class GrowthSupportService {
  private readonly store: GrowthSupportStore;
  private readonly clock: () => Date;

  constructor(options: GrowthSupportServiceOptions = {}) {
    this.store = options.store ?? new KnexGrowthSupportStore(options.db ?? defaultKnex);
    this.clock = options.clock ?? (() => new Date());
  }

  async createReferralCode(input: CreateReferralCodeInput): Promise<ReferralCode> {
    const owner = normalizeActor(input.owner, 'Referral owner');
    const currencyCode = normalizeCurrencyCode(input.currency_code);
    const rewardAmountMinor = normalizeMinorAmount(input.reward_amount_minor);
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const maxUses =
      input.max_uses == null ? null : input.max_uses;
    if (
      maxUses !== null &&
      (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 2_147_483_647)
    ) {
      throw new GrowthSupportError('max_uses must be a positive integer or null.', 'INVALID_INPUT');
    }
    const now = this.clock();
    const expiresAt = normalizeExpiration(input.expires_at, now);
    const payloadSha256 = hashPayload({
      owner,
      currencyCode,
      rewardAmountMinor,
      maxUses,
      expiresAt: expiresAt?.toISOString() ?? null,
    });
    return this.store.createReferralCode({
      owner,
      currencyCode,
      rewardAmountMinor,
      maxUses,
      expiresAt,
      idempotencyKey,
      payloadSha256,
      now,
    });
  }

  async lookupReferralCode(code: string): Promise<ReferralCodePreview | null> {
    return this.store.lookupReferralCode(normalizeReferralCode(code), this.clock());
  }

  async attributeReferral(input: AttributeReferralInput): Promise<ReferralAttribution> {
    const code = normalizeReferralCode(input.code);
    const referred = normalizeActor(input.referred, 'Referred account');
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const payloadSha256 = hashPayload({ code, referred });
    return this.store.attributeReferral({
      code,
      referred,
      idempotencyKey,
      payloadSha256,
      now: this.clock(),
    });
  }

  async qualifyReferralReward(input: QualifyReferralInput): Promise<ReferralReward> {
    const attributionId = validateId(input.attribution_id, 'Attribution id');
    const qualifyingOrderId = validateId(input.qualifying_order_id, 'Qualifying order id');
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const payloadSha256 = hashPayload({ attributionId, qualifyingOrderId });
    return this.store.qualifyReferralReward({
      attributionId,
      qualifyingOrderId,
      idempotencyKey,
      payloadSha256,
      now: this.clock(),
    });
  }

  async createSupportTicket(input: CreateSupportTicketInput): Promise<SupportTicketView> {
    const submitter = normalizeActor(input.submitter, 'Ticket submitter');
    const category = input.category;
    if (
      !['trip', 'payment', 'safety', 'pickup', 'driver', 'app', 'dispute', 'other'].includes(category)
    ) {
      throw new GrowthSupportError('Support ticket category is invalid.', 'INVALID_INPUT');
    }
    const priority = input.priority ?? 'normal';
    if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
      throw new GrowthSupportError('Support ticket priority is invalid.', 'INVALID_INPUT');
    }
    const channel = input.channel ?? 'app';
    if (!['app', 'sms', 'ussd'].includes(channel)) {
      throw new GrowthSupportError('Support ticket channel is invalid.', 'INVALID_INPUT');
    }
    const orderId = input.order_id == null ? null : validateId(input.order_id, 'Order id');
    const subject = normalizeText(input.subject, 'Subject', 120);
    const description = normalizeText(input.description, 'Description', 2_000);
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const payloadSha256 = hashPayload({
      submitter,
      orderId,
      category,
      priority,
      channel,
      subject,
      description,
    });
    return this.store.createSupportTicket({
      submitter,
      orderId,
      category,
      priority,
      channel,
      subject,
      description,
      idempotencyKey,
      payloadSha256,
      now: this.clock(),
    });
  }

  async transitionSupportTicket(
    input: TransitionSupportTicketInput,
  ): Promise<SupportTicketView> {
    const ticketId = validateId(input.ticket_id, 'Ticket id');
    const actor = normalizeActorWithStaff(input.actor, 'Ticket actor');
    if (
      !['open', 'triaged', 'in_progress', 'waiting_customer', 'resolved', 'closed'].includes(
        input.to_status,
      )
    ) {
      throw new GrowthSupportError('Support ticket status is invalid.', 'INVALID_INPUT');
    }
    const channel = input.channel ?? 'app';
    if (!['app', 'sms', 'ussd'].includes(channel)) {
      throw new GrowthSupportError('Support ticket channel is invalid.', 'INVALID_INPUT');
    }
    const comment =
      input.comment == null ? null : normalizeText(input.comment, 'Event comment', 500);
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const payloadSha256 = hashPayload({ ticketId, actor, toStatus: input.to_status, comment, channel });
    return this.store.transitionSupportTicket({
      ticketId,
      actor,
      toStatus: input.to_status,
      comment,
      channel,
      idempotencyKey,
      payloadSha256,
      now: this.clock(),
    });
  }

  async getSupportTicket(
    ticketId: string,
    actor: { id: string; role: SupportActorRole },
  ): Promise<SupportTicketView | null> {
    return this.store.getSupportTicket(
      validateId(ticketId, 'Ticket id'),
      normalizeActorWithStaff(actor, 'Ticket viewer'),
    );
  }

  async submitTripReview(input: SubmitTripReviewInput): Promise<TripReview> {
    const orderId = validateId(input.order_id, 'Order id');
    const reviewer = normalizeActor(input.reviewer, 'Review author');
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new GrowthSupportError('Rating must be an integer from 1 to 5.', 'INVALID_INPUT');
    }
    if (input.public_consent !== undefined && typeof input.public_consent !== 'boolean') {
      throw new GrowthSupportError('public_consent must be a boolean.', 'INVALID_INPUT');
    }
    const reviewText =
      input.review_text == null || input.review_text.trim().length === 0
        ? null
        : normalizeText(input.review_text, 'Review text', 1_000);
    const publicConsent = input.public_consent ?? false;
    const idempotencyKey = normalizeIdempotencyKey(input.idempotency_key);
    const payloadSha256 = hashPayload({
      orderId,
      reviewer,
      rating: input.rating,
      reviewText,
      publicConsent,
    });
    return this.store.submitTripReview({
      orderId,
      reviewer,
      rating: input.rating,
      reviewText,
      publicConsent,
      idempotencyKey,
      payloadSha256,
      now: this.clock(),
    });
  }

  async getTrustSummary(subject: GrowthActor): Promise<PublicTrustSummary | null> {
    return this.store.getTrustSummary(normalizeActor(subject, 'Trust summary subject'));
  }
}

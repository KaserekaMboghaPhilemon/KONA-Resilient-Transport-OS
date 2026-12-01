import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { knex } from '../database/knex';
import {
  HttpValidationError,
  requireEnum,
  requireNonEmptyString,
  requireUuid,
} from '../middleware/errorHandler';

export type HelplineRole = 'client' | 'driver' | 'guest' | 'admin' | 'operator';
export type HelplineChannelType =
  | 'voice_toll_free'
  | 'sms_shortcode'
  | 'ussd'
  | 'whatsapp'
  | 'in_app_sos';
export type HelplineUrgency = 'standard' | 'urgent' | 'sos';
export type HelplineSessionStatus = 'initiated' | 'connected' | 'closed';
export type ComplaintAgainstRole = 'client' | 'driver' | 'organization' | 'platform';
export type ComplaintCategory =
  | 'safety'
  | 'fare_dispute'
  | 'misconduct'
  | 'vehicle_condition'
  | 'accessibility'
  | 'contract_dispute'
  | 'other';
export type ComplaintSeverity = 'low' | 'medium' | 'high' | 'critical';
export type ComplaintStatus =
  | 'submitted'
  | 'under_review'
  | 'escalated'
  | 'resolved'
  | 'dismissed';

export interface HelplineChannel {
  helpline_id: string;
  region_code: string;
  label: string;
  channel_type: HelplineChannelType;
  contact_value: string;
  supported_locales: string[];
  priority_order: number;
  is_24_7: boolean;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface HelplineSession {
  session_id: string;
  caller_id: string;
  caller_role: HelplineRole;
  helpline_id: string | null;
  order_id: string | null;
  locale: string;
  urgency: HelplineUrgency;
  status: HelplineSessionStatus;
  created_at: Date;
  updated_at: Date;
}

export interface PlatformComplaint {
  complaint_id: string;
  complainant_id: string;
  complainant_role: HelplineRole;
  against_id: string | null;
  against_role: ComplaintAgainstRole | null;
  order_id: string | null;
  category: ComplaintCategory;
  severity: ComplaintSeverity;
  description: string;
  source_locale: string;
  evidence_refs: unknown[];
  status: ComplaintStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface ListHelplineChannelsInput {
  region_code?: string;
  locale?: string;
}

export interface InitiateHelplineSessionInput {
  caller_id: string;
  caller_role: HelplineRole;
  helpline_id?: string | null;
  order_id?: string | null;
  locale?: string;
  urgency?: HelplineUrgency;
}

export interface SubmitComplaintInput {
  complainant_id: string;
  complainant_role: HelplineRole;
  against_id?: string | null;
  against_role?: ComplaintAgainstRole | null;
  order_id?: string | null;
  category: ComplaintCategory;
  severity?: ComplaintSeverity;
  description: string;
  source_locale?: string;
  evidence_refs?: unknown[];
}

export interface UpdateComplaintStatusInput {
  complaint_id: string;
  to_status: ComplaintStatus;
  resolution_note?: string | null;
  actor_id: string;
  actor_role: HelplineRole;
}

export interface HelplineComplaintStore {
  listHelplineChannels(regionCode: string): Promise<HelplineChannel[]>;
  getHelplineChannel(helplineId: string): Promise<HelplineChannel | null>;
  createHelplineSession(session: HelplineSession): Promise<HelplineSession>;
  createComplaint(complaint: PlatformComplaint): Promise<PlatformComplaint>;
  getComplaint(complaintId: string): Promise<PlatformComplaint | null>;
  updateComplaint(
    complaintId: string,
    status: ComplaintStatus,
    resolutionNote: string | null,
    resolvedBy: string,
    now: Date,
  ): Promise<PlatformComplaint | null>;
}

export interface HelplineComplaintServiceOptions {
  store?: HelplineComplaintStore;
  clock?: () => Date;
}

const ROLES = ['client', 'driver', 'guest', 'admin', 'operator'] as const;
const CHANNEL_TYPES = [
  'voice_toll_free',
  'sms_shortcode',
  'ussd',
  'whatsapp',
  'in_app_sos',
] as const;
const URGENCIES = ['standard', 'urgent', 'sos'] as const;
const AGAINST_ROLES = ['client', 'driver', 'organization', 'platform'] as const;
const CATEGORIES = [
  'safety',
  'fare_dispute',
  'misconduct',
  'vehicle_condition',
  'accessibility',
  'contract_dispute',
  'other',
] as const;
const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
const COMPLAINT_STATUSES = [
  'submitted',
  'under_review',
  'escalated',
  'resolved',
  'dismissed',
] as const;

function error(status: number, code: string, message: string): HttpValidationError {
  return new HttpValidationError(status, code, message);
}

function cloneChannel(row: HelplineChannel): HelplineChannel {
  return {
    ...row,
    supported_locales: Array.isArray(row.supported_locales)
      ? [...row.supported_locales]
      : [],
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneSession(row: HelplineSession): HelplineSession {
  return {
    ...row,
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

function cloneComplaint(row: PlatformComplaint): PlatformComplaint {
  return {
    ...row,
    evidence_refs: Array.isArray(row.evidence_refs) ? [...row.evidence_refs] : [],
    created_at: new Date(row.created_at),
    updated_at: new Date(row.updated_at),
  };
}

export class InMemoryHelplineComplaintStore implements HelplineComplaintStore {
  private readonly channels = new Map<string, HelplineChannel>();
  private readonly sessions = new Map<string, HelplineSession>();
  private readonly complaints = new Map<string, PlatformComplaint>();

  async listHelplineChannels(regionCode: string): Promise<HelplineChannel[]> {
    return [...this.channels.values()]
      .filter((channel) =>
        channel.is_active &&
        channel.region_code.toUpperCase() === regionCode.toUpperCase(),
      )
      .map(cloneChannel);
  }

  async getHelplineChannel(helplineId: string): Promise<HelplineChannel | null> {
    const channel = this.channels.get(helplineId);
    return channel ? cloneChannel(channel) : null;
  }

  async createHelplineSession(session: HelplineSession): Promise<HelplineSession> {
    this.sessions.set(session.session_id, cloneSession(session));
    return cloneSession(session);
  }

  async createComplaint(complaint: PlatformComplaint): Promise<PlatformComplaint> {
    this.complaints.set(complaint.complaint_id, cloneComplaint(complaint));
    return cloneComplaint(complaint);
  }

  async getComplaint(complaintId: string): Promise<PlatformComplaint | null> {
    const complaint = this.complaints.get(complaintId);
    return complaint ? cloneComplaint(complaint) : null;
  }

  async updateComplaint(
    complaintId: string,
    status: ComplaintStatus,
    resolutionNote: string | null,
    resolvedBy: string,
    now: Date,
  ): Promise<PlatformComplaint | null> {
    const complaint = this.complaints.get(complaintId);
    if (!complaint) return null;
    complaint.status = status;
    complaint.resolution_note = resolutionNote;
    complaint.resolved_by = resolvedBy;
    complaint.updated_at = new Date(now);
    return cloneComplaint(complaint);
  }
}

class KnexHelplineComplaintStore implements HelplineComplaintStore {
  constructor(private readonly db: Knex) {}

  async listHelplineChannels(regionCode: string): Promise<HelplineChannel[]> {
    const rows = await this.db('helpline_channels')
      .where({ region_code: regionCode, is_active: true })
      .orderBy('priority_order', 'asc')
      .select('*') as HelplineChannel[];
    return rows.map(cloneChannel);
  }

  async getHelplineChannel(helplineId: string): Promise<HelplineChannel | null> {
    const row = await this.db('helpline_channels')
      .where({ helpline_id: helplineId, is_active: true })
      .first<HelplineChannel>();
    return row ? cloneChannel(row) : null;
  }

  async createHelplineSession(session: HelplineSession): Promise<HelplineSession> {
    const [row] = await this.db('helpline_sessions')
      .insert(session)
      .returning('*') as HelplineSession[];
    return cloneSession(row);
  }

  async createComplaint(complaint: PlatformComplaint): Promise<PlatformComplaint> {
    const [row] = await this.db('platform_complaints')
      .insert(complaint)
      .returning('*') as PlatformComplaint[];
    return cloneComplaint(row);
  }

  async getComplaint(complaintId: string): Promise<PlatformComplaint | null> {
    const row = await this.db('platform_complaints')
      .where({ complaint_id: complaintId })
      .first<PlatformComplaint>();
    return row ? cloneComplaint(row) : null;
  }

  async updateComplaint(
    complaintId: string,
    status: ComplaintStatus,
    resolutionNote: string | null,
    resolvedBy: string,
    now: Date,
  ): Promise<PlatformComplaint | null> {
    const [row] = await this.db('platform_complaints')
      .where({ complaint_id: complaintId })
      .update({
        status,
        resolution_note: resolutionNote,
        resolved_by: resolvedBy,
        updated_at: now,
      })
      .returning('*') as PlatformComplaint[];
    return row ? cloneComplaint(row) : null;
  }
}

export class HelplineComplaintService {
  private readonly store: HelplineComplaintStore;
  private readonly clock: () => Date;

  constructor(options: HelplineComplaintServiceOptions = {}) {
    this.store = options.store ?? new KnexHelplineComplaintStore(knex);
    this.clock = options.clock ?? (() => new Date());
  }

  async listHelplineChannels(input: ListHelplineChannelsInput = {}): Promise<HelplineChannel[]> {
    const regionCode = input.region_code === undefined
      ? 'KE'
      : requireNonEmptyString(input.region_code, 'region_code').toUpperCase();
    const locale = input.locale === undefined
      ? 'en'
      : requireNonEmptyString(input.locale, 'locale');
    let channels = await this.store.listHelplineChannels(regionCode);
    if (channels.length === 0) {
      channels = this.defaultEastAfricaChannels(regionCode);
    }

    return [...channels].sort((left, right) => {
      const leftLocale = left.supported_locales.some((value) =>
        value.toLowerCase() === locale.toLowerCase(),
      ) ? 0 : 1;
      const rightLocale = right.supported_locales.some((value) =>
        value.toLowerCase() === locale.toLowerCase(),
      ) ? 0 : 1;
      if (leftLocale !== rightLocale) return leftLocale - rightLocale;
      return left.priority_order - right.priority_order;
    });
  }

  async initiateHelplineSession(
    input: InitiateHelplineSessionInput,
  ): Promise<HelplineSession> {
    const callerId = requireUuid(input?.caller_id, 'caller_id');
    const callerRole = requireEnum(input?.caller_role, 'caller_role', ROLES);
    const helplineId = input.helpline_id == null
      ? null
      : requireUuid(input.helpline_id, 'helpline_id');
    if (helplineId) {
      const channel = await this.store.getHelplineChannel(helplineId);
      if (!channel && helplineId !== '00000000-0000-4000-8000-000000000001' &&
          helplineId !== '00000000-0000-4000-8000-000000000002') {
        throw error(404, 'HELPLINE_NOT_FOUND', 'Helpline channel not found or inactive.');
      }
    }
    const now = this.clock();
    return this.store.createHelplineSession({
      session_id: randomUUID(),
      caller_id: callerId,
      caller_role: callerRole,
      helpline_id: helplineId,
      order_id: input.order_id == null
        ? null
        : requireUuid(input.order_id, 'order_id'),
      locale: input.locale === undefined
        ? 'en'
        : requireNonEmptyString(input.locale, 'locale'),
      urgency: input.urgency === undefined
        ? 'standard'
        : requireEnum(input.urgency, 'urgency', URGENCIES),
      status: 'initiated',
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async submitComplaint(input: SubmitComplaintInput): Promise<PlatformComplaint> {
    const now = this.clock();
    return this.store.createComplaint({
      complaint_id: randomUUID(),
      complainant_id: requireUuid(input?.complainant_id, 'complainant_id'),
      complainant_role: requireEnum(input?.complainant_role, 'complainant_role', ROLES),
      against_id: input.against_id == null
        ? null
        : requireUuid(input.against_id, 'against_id'),
      against_role: input.against_role == null
        ? null
        : requireEnum(input.against_role, 'against_role', AGAINST_ROLES),
      order_id: input.order_id == null
        ? null
        : requireUuid(input.order_id, 'order_id'),
      category: requireEnum(input?.category, 'category', CATEGORIES),
      severity: input.severity === undefined
        ? 'medium'
        : requireEnum(input.severity, 'severity', SEVERITIES),
      description: requireNonEmptyString(input?.description, 'description'),
      source_locale: input.source_locale === undefined
        ? 'en'
        : requireNonEmptyString(input.source_locale, 'source_locale'),
      evidence_refs: input.evidence_refs === undefined
        ? []
        : this.requireEvidenceRefs(input.evidence_refs),
      status: 'submitted',
      resolution_note: null,
      resolved_by: null,
      created_at: new Date(now),
      updated_at: new Date(now),
    });
  }

  async getComplaint(
    complaintId: string,
    actorId: string,
    actorRole: HelplineRole,
  ): Promise<PlatformComplaint> {
    const id = requireUuid(complaintId, 'complaintId');
    const actor = requireUuid(actorId, 'actorId');
    const role = requireEnum(actorRole, 'actorRole', ROLES);
    const complaint = await this.store.getComplaint(id);
    if (
      !complaint ||
      (complaint.complainant_id !== actor && role !== 'admin' && role !== 'operator')
    ) {
      throw error(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
    }
    return cloneComplaint(complaint);
  }

  async updateComplaintStatus(
    input: UpdateComplaintStatusInput,
  ): Promise<PlatformComplaint> {
    const role = requireEnum(input?.actor_role, 'actor_role', ROLES);
    if (role !== 'admin' && role !== 'operator') {
      throw error(403, 'COMPLAINT_UPDATE_FORBIDDEN', 'Only admin or operator can update complaints.');
    }
    const complaintId = requireUuid(input?.complaint_id, 'complaint_id');
    const actorId = requireUuid(input?.actor_id, 'actor_id');
    const toStatus = requireEnum(input?.to_status, 'to_status', COMPLAINT_STATUSES);
    const complaint = await this.store.getComplaint(complaintId);
    if (!complaint) {
      throw error(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
    }
    if (!this.validTransition(complaint.status, toStatus)) {
      throw error(
        409,
        'INVALID_COMPLAINT_TRANSITION',
        `Cannot transition complaint from ${complaint.status} to ${toStatus}.`,
      );
    }
    const resolutionNote = input.resolution_note == null
      ? null
      : requireNonEmptyString(input.resolution_note, 'resolution_note');
    const updated = await this.store.updateComplaint(
      complaintId,
      toStatus,
      resolutionNote,
      actorId,
      this.clock(),
    );
    if (!updated) {
      throw error(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
    }
    return cloneComplaint(updated);
  }

  private requireEvidenceRefs(value: unknown[]): unknown[] {
    if (!Array.isArray(value)) {
      throw new HttpValidationError(
        400,
        'VALIDATION_ERROR',
        'evidence_refs must be an array.',
        { field: 'evidence_refs' },
      );
    }
    return [...value];
  }

  private validTransition(from: ComplaintStatus, to: ComplaintStatus): boolean {
    const allowed: Record<ComplaintStatus, readonly ComplaintStatus[]> = {
      submitted: ['under_review', 'escalated', 'dismissed'],
      under_review: ['escalated', 'resolved', 'dismissed'],
      escalated: ['resolved', 'dismissed'],
      resolved: [],
      dismissed: [],
    };
    return allowed[from].includes(to);
  }

  private defaultEastAfricaChannels(regionCode: string): HelplineChannel[] {
    const now = this.clock();
    const defaults: Array<Omit<HelplineChannel, 'helpline_id' | 'created_at' | 'updated_at'>> =
      [
        {
          region_code: regionCode,
          label: 'KONA Kenya SOS',
          channel_type: 'in_app_sos',
          contact_value: 'KONA-SOS',
          supported_locales: ['en', 'sw'],
          priority_order: 1,
          is_24_7: true,
          is_active: true,
        },
        {
          region_code: regionCode,
          label: 'Kenya Emergency Services',
          channel_type: 'voice_toll_free',
          contact_value: '999',
          supported_locales: ['en', 'sw'],
          priority_order: 2,
          is_24_7: true,
          is_active: true,
        },
      ];
    return defaults.map((channel) => ({
      ...channel,
      helpline_id: channel.channel_type === 'in_app_sos'
        ? '00000000-0000-4000-8000-000000000001'
        : '00000000-0000-4000-8000-000000000002',
      created_at: new Date(now),
      updated_at: new Date(now),
    }));
  }
}

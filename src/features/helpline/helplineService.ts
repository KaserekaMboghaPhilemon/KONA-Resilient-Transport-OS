import { ApiClient, ApiClientError } from '../../client/apiClient';
import { endpoints } from '../../client/endpoints';
import { derivePayloadIdempotencyKey, validateIdempotencyKey } from '../../client/idempotency';
import type { OfflineStore } from '../../client/offlineStore';
import type {
  HelplineChannel,
  HelplineSession,
  HelplineUrgency,
  PlatformComplaint,
  ComplaintCategory,
  ComplaintSeverity,
} from '../../client/types';

export interface HelplineServiceOptions {
  apiClient: ApiClient;
  offlineStore?: OfflineStore;
}

export interface ComplaintInput {
  category: ComplaintCategory;
  severity: ComplaintSeverity;
  description: string;
  sourceLocale?: string;
  orderId?: string;
  evidenceRefs?: unknown[];
}

export class HelplineService {
  constructor(private readonly options: HelplineServiceOptions) {}

  async listChannels(
    regionCode?: string,
    locale?: string,
  ): Promise<HelplineChannel[]> {
    const query: string[] = [];
    if (regionCode) {
      query.push(`region_code=${encodeURIComponent(regionCode)}`);
    }
    if (locale) {
      query.push(`locale=${encodeURIComponent(locale)}`);
    }
    const suffix = query.length > 0 ? `?${query.join('&')}` : '';
    const response = await this.options.apiClient.get<{
      status: 'ok';
      channels: HelplineChannel[];
    }>(`${endpoints.helpline.channels}${suffix}`);
    return response.channels;
  }

  async initiateSession(
    urgency: HelplineUrgency,
    helplineId?: string,
    orderId?: string,
    locale?: string,
  ): Promise<HelplineSession> {
    const payload = {
      urgency,
      ...(helplineId ? { helpline_id: helplineId } : {}),
      ...(orderId ? { order_id: orderId } : {}),
      ...(locale ? { locale } : {}),
    };
    const response = await this.options.apiClient.post<{
      status: 'ok';
      session: HelplineSession;
    }>(endpoints.helpline.sessions, payload);
    return response.session;
  }

  async enqueueSession(
    urgency: HelplineUrgency,
    helplineId?: string,
    orderId?: string,
    locale?: string,
  ): Promise<string> {
    if (!this.options.offlineStore) {
      throw new Error('Offline helpline queue is unavailable.');
    }
    const payload = {
      urgency,
      ...(helplineId ? { helpline_id: helplineId } : {}),
      ...(orderId ? { order_id: orderId } : {}),
      ...(locale ? { locale } : {}),
    };
    const key = validateIdempotencyKey(
      await derivePayloadIdempotencyKey(
        'kona:helpline-session',
        `POST:${urgency}`,
        payload,
      ),
    );
    await this.options.offlineStore.enqueue({
      method: 'POST',
      url: endpoints.helpline.sessions,
      body: payload,
      idempotencyKey: key,
    });
    return key;
  }

  async submitComplaint(
    input: ComplaintInput,
  ): Promise<PlatformComplaint> {
    const payload = {
      category: input.category,
      severity: input.severity,
      description: input.description,
      ...(input.sourceLocale ? { source_locale: input.sourceLocale } : {}),
      ...(input.orderId ? { order_id: input.orderId } : {}),
      ...(input.evidenceRefs ? { evidence_refs: input.evidenceRefs } : {}),
    };
    const response = await this.options.apiClient.post<{
      status: 'ok';
      complaint: PlatformComplaint;
    }>(endpoints.helpline.complaints, payload);
    return response.complaint;
  }

  apiError(caught: unknown): string {
    if (caught instanceof ApiClientError) return caught.normalized.error.message;
    return caught instanceof Error ? caught.message : 'Helpline action failed.';
  }
}

import { ApiClient, ApiClientError } from '../../client/apiClient';
import { endpoints } from '../../client/endpoints';
import { derivePayloadIdempotencyKey, validateIdempotencyKey } from '../../client/idempotency';
import type { OfflineStore } from '../../client/offlineStore';
import type {
  CommunityComment,
  CommentTargetType,
  SubscriptionChannel,
  SubscriptionTopic,
} from '../../client/types';

export interface CommunityServiceOptions {
  apiClient: ApiClient;
  offlineStore?: OfflineStore;
}

export interface CreateCommunityCommentInput {
  targetType: CommentTargetType;
  targetId: string;
  body: string;
  parentCommentId?: string;
  sourceLocale?: string;
}

export class CommunityService {
  constructor(private readonly options: CommunityServiceOptions) {}

  async listComments(
    targetType: CommentTargetType,
    targetId: string,
  ): Promise<CommunityComment[]> {
    const response = await this.options.apiClient.get<{
      status: 'ok';
      comments: CommunityComment[];
    }>(
      `${endpoints.community.comments}?target_type=${encodeURIComponent(targetType)}&target_id=${encodeURIComponent(targetId)}`,
    );
    return response.comments;
  }

  async createComment(
    input: CreateCommunityCommentInput,
  ): Promise<CommunityComment> {
    const payload = {
      target_type: input.targetType,
      target_id: input.targetId,
      body: input.body,
      ...(input.parentCommentId ? { parent_comment_id: input.parentCommentId } : {}),
      ...(input.sourceLocale ? { source_locale: input.sourceLocale } : {}),
    };
    const response = await this.options.apiClient.post<{
      status: 'ok';
      comment: CommunityComment;
    }>(endpoints.community.comments, payload);
    return response.comment;
  }

  async enqueueComment(input: CreateCommunityCommentInput): Promise<string> {
    if (!this.options.offlineStore) {
      throw new Error('Offline community queue is unavailable.');
    }
    const payload = {
      target_type: input.targetType,
      target_id: input.targetId,
      body: input.body,
      ...(input.parentCommentId ? { parent_comment_id: input.parentCommentId } : {}),
      ...(input.sourceLocale ? { source_locale: input.sourceLocale } : {}),
    };
    const key = validateIdempotencyKey(
      await derivePayloadIdempotencyKey(
        'kona:community-comment',
        'POST',
        payload,
      ),
    );
    await this.options.offlineStore.enqueue({
      method: 'POST',
      url: endpoints.community.comments,
      body: payload,
      idempotencyKey: key,
    });
    return key;
  }

  async subscribe(
    topic: SubscriptionTopic,
    channel: SubscriptionChannel,
  ): Promise<unknown> {
    const response = await this.options.apiClient.post<unknown>(
      endpoints.community.subscriptions,
      { topic, channel },
    );
    return response;
  }

  protectedApiError(caught: unknown): string {
    if (caught instanceof ApiClientError) return caught.normalized.error.message;
    return caught instanceof Error ? caught.message : 'Community action failed.';
  }
}

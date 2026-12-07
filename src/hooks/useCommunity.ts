import { useCallback, useState } from 'react';
import type { CommunityComment, CommentTargetType } from '../client/types';
import { CommunityService, type CreateCommunityCommentInput } from '../features/community/communityService';

export type FeatureState = 'loading' | 'empty' | 'offline' | 'error' | 'success';

export interface UseCommunityOptions {
  service: CommunityService;
  targetType: CommentTargetType;
  targetId: string;
  offline?: boolean;
}

export function useCommunity(options: UseCommunityOptions) {
  const [state, setState] = useState<FeatureState>('loading');
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState('loading');
    setError(null);
    if (options.offline) {
      setState('offline');
      return;
    }
    try {
      const next = await options.service.listComments(
        options.targetType,
        options.targetId,
      );
      setComments(next);
      setState(next.length === 0 ? 'empty' : 'success');
    } catch (caught) {
      setState('error');
      setError(options.service.protectedApiError(caught));
    }
  }, [options.service, options.offline, options.targetType, options.targetId]);

  const postComment = useCallback(async (input: CreateCommunityCommentInput) => {
    if (options.offline) {
      const key = await options.service.enqueueComment(input);
      setState('offline');
      return key;
    }
    try {
      const comment = await options.service.createComment(input);
      setComments((current) => [comment, ...current]);
      setState('success');
      setError(null);
      return comment.comment_id;
    } catch (caught) {
      setState('error');
      setError(options.service.protectedApiError(caught));
      return null;
    }
  }, [options.service, options.offline]);

  return { state, comments, error, refresh, postComment };
}

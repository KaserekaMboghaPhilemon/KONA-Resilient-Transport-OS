import { useCallback, useState } from 'react';
import type {
  HelplineChannel,
  HelplineSession,
  HelplineUrgency,
  PlatformComplaint,
} from '../client/types';
import {
  HelplineService,
  type ComplaintInput,
} from '../features/helpline/helplineService';

export type HelplineFeatureState = 'loading' | 'empty' | 'offline' | 'error' | 'success';

export interface UseHelplineOptions {
  service: HelplineService;
  offline?: boolean;
  regionCode?: string;
  locale?: string;
}

export function useHelpline(options: UseHelplineOptions) {
  const [state, setState] = useState<HelplineFeatureState>('loading');
  const [channels, setChannels] = useState<HelplineChannel[]>([]);
  const [session, setSession] = useState<HelplineSession | null>(null);
  const [complaint, setComplaint] = useState<PlatformComplaint | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setState('loading');
    setError(null);
    if (options.offline) {
      setState('offline');
      return;
    }
    try {
      const next = await options.service.listChannels(
        options.regionCode,
        options.locale,
      );
      setChannels(next);
      setState(next.length === 0 ? 'empty' : 'success');
    } catch (caught) {
      setState('error');
      setError(options.service.apiError(caught));
    }
  }, [options.service, options.offline, options.regionCode, options.locale]);

  const initiateSession = useCallback(async (
    urgency: HelplineUrgency,
    helplineId?: string,
  ): Promise<string | HelplineSession> => {
    if (options.offline) {
      const key = await options.service.enqueueSession(
        urgency,
        helplineId,
        undefined,
        options.locale,
      );
      setState('offline');
      return key;
    }
    try {
      const next = await options.service.initiateSession(
        urgency,
        helplineId,
        undefined,
        options.locale,
      );
      setSession(next);
      setState('success');
      return next;
    } catch (caught) {
      setState('error');
      setError(options.service.apiError(caught));
      throw caught;
    }
  }, [options.service, options.offline, options.locale]);

  const submitComplaint = useCallback(async (input: ComplaintInput) => {
    try {
      const next = await options.service.submitComplaint(input);
      setComplaint(next);
      setState('success');
      return next;
    } catch (caught) {
      setState('error');
      setError(options.service.apiError(caught));
      return null;
    }
  }, [options.service]);

  return {
    state,
    channels,
    session,
    complaint,
    error,
    refresh,
    initiateSession,
    submitComplaint,
  };
}

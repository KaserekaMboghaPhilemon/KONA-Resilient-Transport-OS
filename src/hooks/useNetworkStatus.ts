import { useEffect, useRef, useState } from 'react';

export type NetworkReachability = 'online' | 'offline';

export interface ConnectivityProbe {
  getState: () => Promise<NetworkReachability> | NetworkReachability;
}

export interface NetworkStatus {
  status: NetworkReachability;
  isOnline: boolean;
  isOffline: boolean;
  refresh: () => Promise<void>;
}

export interface UseNetworkStatusOptions {
  probe?: ConnectivityProbe;
  pollIntervalMs?: number;
  initialStatus?: NetworkReachability;
}

export function useNetworkStatus(
  options: UseNetworkStatusOptions = {},
): NetworkStatus {
  const [status, setStatus] = useState<NetworkReachability>(
    options.initialStatus ?? 'online',
  );
  const probeRef = useRef(options.probe);
  probeRef.current = options.probe;

  const refresh = async (): Promise<void> => {
    if (!probeRef.current) return;
    try {
      const next = await probeRef.current.getState();
      setStatus(next === 'offline' ? 'offline' : 'online');
    } catch {
      setStatus('offline');
    }
  };

  useEffect(() => {
    let cancelled = false;
    const refreshSafely = async () => {
      if (!probeRef.current) return;
      try {
        const next = await probeRef.current.getState();
        if (!cancelled) setStatus(next === 'offline' ? 'offline' : 'online');
      } catch {
        if (!cancelled) setStatus('offline');
      }
    };
    void refreshSafely();
    if (!options.pollIntervalMs || !probeRef.current) {
      return () => {
        cancelled = true;
      };
    }
    const interval = setInterval(refreshSafely, options.pollIntervalMs);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [options.pollIntervalMs]);

  return {
    status,
    isOnline: status === 'online',
    isOffline: status === 'offline',
    refresh,
  };
}

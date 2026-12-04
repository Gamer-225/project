import {useCallback, useEffect, useState} from 'react';
import type {BackendHealthState} from '../types/stealth.ts';
import {resolveApiUrl} from '../utils/apiConfig.ts';

export function useBackendHealth() {
  const [health, setHealth] = useState<BackendHealthState>({status: 'checking'});

  const refresh = useCallback(async () => {
    setHealth((prev) => ({...prev, status: 'checking'}));
    try {
      const response = await fetch(resolveApiUrl('/api/health'), {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        setHealth({status: 'unreachable'});
        return;
      }
      const data = (await response.json()) as {
        status?: string;
        service?: string;
        phase?: number;
        storage?: string;
        environment?: string;
        timestamp?: string;
      };
      if (data.status === 'ok') {
        setHealth({
          status: 'connected',
          service: data.service,
          phase: data.phase,
          storage: data.storage,
          environment: data.environment,
          timestamp: data.timestamp,
        });
      } else {
        setHealth({status: 'unreachable'});
      }
    } catch {
      setHealth({status: 'unreachable'});
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {health, refresh};
}

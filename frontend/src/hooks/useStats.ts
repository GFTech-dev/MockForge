import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { POLL_INTERVAL_MS } from '../constants';
import type { Stats } from '../types';
import { usePageVisible } from './usePageVisible';

const EMPTY: Stats = { totalEndpoints: 0, totalRequests: 0, simulatedErrors: 0, avgDelayMs: 0 };

/** Estatísticas do workspace, atualizadas a cada poucos segundos. */
export function useStats(workspaceId: string | undefined) {
  const [stats, setStats] = useState<Stats>(EMPTY);
  const visible = usePageVisible();

  const refresh = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const res = await apiFetch(`/_admin/stats?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (res.ok) setStats(await res.json());
    } catch (err) {
      console.error('Erro ao carregar estatísticas:', err);
    }
  }, [workspaceId]);

  useEffect(() => {
    setStats(EMPTY);
  }, [workspaceId]);

  // Com a aba do navegador oculta não consulta o servidor; ao voltar, atualiza na hora e retoma o intervalo.
  useEffect(() => {
    if (!workspaceId || !visible) return;
    refresh();
    const interval = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [workspaceId, refresh, visible]);

  return { stats, refresh };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import type { Endpoint } from '../types';

const NO_ENDPOINTS: Endpoint[] = [];

/**
 * Lista de mocks do workspace ativo. `loaded` só fica verdadeiro quando a lista pertence ao workspace atual,
 * para não mostrar o estado vazio (nem abrir um mock do workspace anterior) durante a troca.
 */
export function useEndpoints(workspaceId: string | undefined) {
  const [data, setData] = useState<{ workspaceId: string; endpoints: Endpoint[] } | null>(null);
  const requestRef = useRef(0);

  const refresh = useCallback(async (): Promise<Endpoint[]> => {
    if (!workspaceId) return [];
    const requestId = ++requestRef.current;
    try {
      const res = await apiFetch(`/_admin/endpoints?workspaceId=${encodeURIComponent(workspaceId)}`);
      if (!res.ok || requestId !== requestRef.current) return [];
      const body = await res.json();
      const list: Endpoint[] = Array.isArray(body) ? body : [];
      setData({ workspaceId, endpoints: list });
      return list;
    } catch (err) {
      console.error('Erro ao carregar endpoints:', err);
      return [];
    }
  }, [workspaceId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const loaded = Boolean(workspaceId) && data?.workspaceId === workspaceId;
  return { endpoints: loaded ? data!.endpoints : NO_ENDPOINTS, loaded, refresh };
}

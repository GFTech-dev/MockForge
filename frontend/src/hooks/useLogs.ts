import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { LOGS_PAGE_SIZE, POLL_INTERVAL_MS } from '../constants';
import type { Log } from '../types';
import { usePageVisible } from './usePageVisible';

interface Options {
  workspaceId?: string;
  /** Filtra os logs de um mock; vazio = todos os mocks do workspace. */
  endpointId?: string;
  /** Busca e atualiza automaticamente só enquanto a aba de logs está aberta. */
  active: boolean;
}

/**
 * Logs paginados (#23): a primeira página se atualiza sozinha a cada poucos segundos.
 * Depois de "Carregar mais", a atualização automática pausa para não descartar as páginas extras;
 * trocar o filtro ou clicar em "Atualizar" volta para a primeira página e retoma a atualização.
 */
export function useLogs({ workspaceId, endpointId, active }: Options) {
  const [logs, setLogs] = useState<Log[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isPaged, setIsPaged] = useState(false);
  const requestRef = useRef(0);
  const pagedRef = useRef(false);

  const query = endpointId
    ? `endpointId=${encodeURIComponent(endpointId)}`
    : workspaceId
      ? `workspaceId=${encodeURIComponent(workspaceId)}`
      : '';

  const fetchPage = useCallback(
    async (offset: number) => {
      const res = await apiFetch(`/_admin/logs?${query}&limit=${LOGS_PAGE_SIZE}&offset=${offset}`);
      if (!res.ok) return null;
      const items: Log[] = await res.json();
      const headerTotal = Number(res.headers.get('X-Total-Count'));
      return { items: Array.isArray(items) ? items : [], total: Number.isFinite(headerTotal) ? headerTotal : items.length };
    },
    [query]
  );

  const reload = useCallback(async () => {
    if (!query) return;
    const requestId = ++requestRef.current;
    pagedRef.current = false;
    setIsPaged(false);
    try {
      const page = await fetchPage(0);
      if (!page || requestId !== requestRef.current) return;
      setLogs(page.items);
      setTotal(page.total);
    } catch (err) {
      console.error('Erro ao carregar logs:', err);
    }
  }, [query, fetchPage]);

  const loadMore = useCallback(async () => {
    const requestId = ++requestRef.current;
    setIsLoadingMore(true);
    try {
      const page = await fetchPage(logs.length);
      if (!page || requestId !== requestRef.current) return;
      pagedRef.current = true;
      setIsPaged(true);
      // Logs novos que chegaram entre uma página e outra deslocam o offset; evita linhas repetidas.
      setLogs((prev) => {
        const seen = new Set(prev.map((log) => log.id));
        return [...prev, ...page.items.filter((log) => !seen.has(log.id))];
      });
      setTotal(page.total);
    } catch (err) {
      console.error('Erro ao carregar mais logs:', err);
    } finally {
      setIsLoadingMore(false);
    }
  }, [fetchPage, logs.length]);

  // Filtro novo: volta para a primeira página.
  useEffect(() => {
    setLogs([]);
    setTotal(0);
    if (active) reload();
  }, [reload, active]);

  // Atualização automática só com a aba de logs aberta e a aba do navegador visível; ao voltar, atualiza na hora.
  const visible = usePageVisible();
  const wasVisible = useRef(visible);
  useEffect(() => {
    const cameBack = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (!active || !visible) return;
    if (cameBack && !pagedRef.current) reload();
    const interval = setInterval(() => {
      if (!pagedRef.current) reload();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [reload, active, visible]);

  return { logs, total, hasMore: logs.length < total, isLoadingMore, isPaged, reload, loadMore };
}

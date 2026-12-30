import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setUnauthorizedHandler } from '../api';
import { LOGIN_HASH } from '../lib/landing';
import type { User, Workspace } from '../types';

export type AuthState = 'checking' | 'out' | 'in';

interface SessionPayload {
  user: User;
  workspaces?: Workspace[];
}

/** Sessão do usuário (cookie httpOnly) e workspaces de que ele participa. */
export function useSession() {
  const [authState, setAuthState] = useState<AuthState>('checking');
  const [user, setUser] = useState<User | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);

  const applySession = useCallback((data: SessionPayload) => {
    const list = data.workspaces ?? [];
    setUser(data.user);
    setWorkspaces(list);
    // Mantém o workspace ativo (com os dados atualizados, ex.: nova chave de API) se ele ainda existir.
    setActiveWorkspace((prev) => (prev && list.find((w) => w.id === prev.id)) || list[0] || null);
    setAuthState('in');
  }, []);

  const clearSession = useCallback(() => {
    setAuthState('out');
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspace(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearSession);
  }, [clearSession]);

  const refresh = useCallback(async () => {
    try {
      const res = await apiFetch('/_admin/auth/me');
      if (res.ok) applySession(await res.json());
      else setAuthState('out');
    } catch {
      setAuthState('out');
    }
  }, [applySession]);

  // Ao abrir o painel, descobre se já existe uma sessão válida.
  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await fetch('/_admin/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro no login');
      applySession(data);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await fetch('/_admin/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // mesmo sem resposta, a sessão local é encerrada
    }
    clearSession();
    // Volta à tela de entrar com o aviso de que saiu (contrato ?saiu=1); a recarga descarta o que o painel tinha na memória.
    window.location.assign(`/?saiu=1${LOGIN_HASH}`);
  }, [clearSession]);

  return { authState, user, workspaces, activeWorkspace, setActiveWorkspace, login, logout, refresh };
}

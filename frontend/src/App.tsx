import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { apiFetch, apiSend, errorMessage } from './api';
import { AppHeader } from './components/AppHeader';
import { EditorToolbar } from './components/EditorToolbar';
import { EmptyState } from './components/EmptyState';
import { FeedbackProvider, useFeedback } from './components/Feedback';
import { ImportDialog } from './components/ImportDialog';
import { LoadingScreen, LoginScreen } from './components/LoginScreen';
import { Sidebar } from './components/Sidebar';
import { ConfigTab } from './components/tabs/ConfigTab';
import { LogsTab } from './components/tabs/LogsTab';
import { OverridesTab } from './components/tabs/OverridesTab';
import { PlaygroundTab } from './components/tabs/PlaygroundTab';
import { SchemaTab } from './components/tabs/SchemaTab';
import { VersionsTab } from './components/tabs/VersionsTab';
import { useEndpointEditor } from './hooks/useEndpointEditor';
import { useEndpoints } from './hooks/useEndpoints';
import { useSession } from './hooks/useSession';
import { useStats } from './hooks/useStats';
import { downloadBlob } from './lib/clipboard';
import { useShowLanding } from './lib/landing';
import { rowsToHeaders } from './lib/endpointForm';
import { Settings, type SettingsTab } from './Settings';
import type { EditorTab, Endpoint, Workspace } from './types';

/** Motivos com que o vínculo com o SSO volta sem ter vinculado (/?sso_vinculo=...). */
const SSO_LINK_ERRORS: Record<string, string> = {
  sso: 'Não foi possível vincular a conta ao SSO. Tente de novo.',
  'sem-permissao': 'Sua conta do SSO não tem acesso ao MockForge.',
  email: 'O SSO não confirmou o seu e-mail. Verifique o e-mail na sua conta do SSO e tente de novo.',
  sessao: 'A sessão mudou no meio do caminho. Comece o vínculo de novo.',
  'ja-vinculado': 'Esta conta do SSO já está vinculada a outro usuário do MockForge.',
  'outra-conta': 'Este usuário do MockForge já está vinculado a outra conta do SSO.'
};

// Página de apresentação (só com LANDING_PAGE=true no backend): carregada à parte, fora do pacote do painel.
const Landing = lazy(() => import('./landing/Landing'));

export function App() {
  return (
    <FeedbackProvider>
      <Root />
    </FeedbackProvider>
  );
}

function Root() {
  const session = useSession();
  const showLanding = useShowLanding();
  if (session.authState === 'checking') return <LoadingScreen />;
  if (session.authState === 'out' || !session.user) {
    if (showLanding) {
      return (
        <Suspense fallback={<LoadingScreen />}>
          <Landing />
        </Suspense>
      );
    }
    return <LoginScreen onLogin={session.login} />;
  }
  return <Dashboard session={session} />;
}

type Session = ReturnType<typeof useSession>;

function Dashboard({ session }: { session: Session }) {
  const { user, workspaces, activeWorkspace, setActiveWorkspace } = session;
  const workspaceId = activeWorkspace?.id;
  // Chave de API digitada no Playground, por workspace. Só na memória: o servidor não a devolve e o painel não a guarda.
  const [playgroundKeys, setPlaygroundKeys] = useState<Record<string, string>>({});
  const { notify, confirm } = useFeedback();

  const { endpoints, loaded: endpointsLoaded, refresh: refreshEndpoints } = useEndpoints(workspaceId);
  const { stats, refresh: refreshStats } = useStats(workspaceId);
  const editor = useEndpointEditor(workspaceId);

  const [activeTab, setActiveTab] = useState<EditorTab>('config');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [showImport, setShowImport] = useState(false);

  // Volta do vínculo com o SSO (/?sso_vinculo=...): avisa o resultado, tira o parâmetro e atualiza a conta.
  const refreshSession = session.refresh;
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('sso_vinculo');
    if (!result) return;
    params.delete('sso_vinculo');
    const rest = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    if (result === 'ok') {
      notify('Conta vinculada ao SSO. Agora você entra pelos dois caminhos.', 'success');
      refreshSession();
    } else {
      notify(SSO_LINK_ERRORS[result] ?? SSO_LINK_ERRORS.sso, 'error');
    }
    setSettingsTab('profile');
  }, [notify, refreshSession]);

  // Sem mock aberto: abre o primeiro da lista (se houver).
  useEffect(() => {
    if (endpointsLoaded && !editor.isOpen && endpoints.length > 0) editor.load(endpoints[0]);
  }, [endpointsLoaded, endpoints, editor.isOpen, editor.load]);

  /** Executa a ação; se houver alterações não salvas, pergunta antes de descartá-las (#22). */
  const guardUnsaved = useCallback(
    (action: () => void) => {
      if (!editor.isDirty) return action();
      confirm({
        title: 'Alterações não salvas',
        msg: `Há alterações não salvas em "${editor.form.name || 'novo mock'}". Deseja descartá-las?`,
        confirmLabel: 'Descartar alterações',
        onConfirm: action
      });
    },
    [editor.isDirty, editor.form.name, confirm]
  );

  const selectEndpoint = (ep: Endpoint) => {
    if (ep.id === editor.selected?.id) return;
    guardUnsaved(() => editor.load(ep));
  };

  const createNew = () =>
    guardUnsaved(() => {
      editor.startNew();
      setActiveTab('config');
    });

  const switchWorkspace = (ws: Workspace) =>
    guardUnsaved(() => {
      editor.clear();
      setActiveTab('config');
      setActiveWorkspace(ws);
    });

  const handleSave = async () => {
    const { form } = editor;
    if (!form.name?.trim() || !form.path?.trim() || !form.schema?.trim()) {
      notify('Preencha nome, caminho e modelo JSON!', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const savedId = editor.selected?.id;
      const payload = {
        ...form,
        workspaceId: form.workspaceId || workspaceId,
        fieldOverrides: JSON.stringify(editor.overrides),
        responseHeaders: rowsToHeaders(editor.headerRows)
      };
      const res = savedId ? await apiSend(`/_admin/endpoints/${savedId}`, 'PUT', payload) : await apiSend('/_admin/endpoints', 'POST', payload);
      if (!res.ok) throw new Error(await errorMessage(res, 'Erro ao salvar endpoint'));
      const saved: Endpoint = await res.json();

      notify(savedId ? 'Mock atualizado com sucesso! ⚡' : 'Novo Mock criado com sucesso! 🚀', 'success');
      await refreshEndpoints();
      if (saved.workspaceId && saved.workspaceId !== workspaceId) {
        // Mock movido para outro workspace: sai da lista atual.
        editor.clear();
      } else {
        editor.load(saved);
      }
      refreshStats();
    } catch (err) {
      notify(`Erro: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = () => {
    const target = editor.selected;
    if (!target) return;
    confirm({
      msg: `Deseja realmente apagar o mock "${target.name}"?`,
      confirmLabel: 'Apagar',
      onConfirm: async () => {
        const res = await apiFetch(`/_admin/endpoints/${target.id}`, { method: 'DELETE' });
        if (!res.ok) {
          notify(`Erro ao apagar: ${await errorMessage(res, 'falha na requisição')}`, 'error');
          return;
        }
        notify('Mock removido!', 'success');
        // Atualiza a lista antes de fechar o editor, senão o mock apagado seria reaberto automaticamente.
        await refreshEndpoints();
        editor.clear();
        setActiveTab('config');
        refreshStats();
      }
    });
  };

  const handleResetState = async () => {
    if (!editor.selected) return;
    const res = await apiFetch(`/_admin/endpoints/${editor.selected.id}/reset-state`, { method: 'POST' });
    if (res.ok) notify('Massa de dados do SQLite resetada com sucesso! 🔄', 'success');
    else notify(`Erro ao resetar: ${await errorMessage(res, 'falha na requisição')}`, 'error');
  };

  const handleExport = async () => {
    if (!activeWorkspace) return;
    try {
      const res = await apiFetch(`/_admin/workspaces/${activeWorkspace.id}/export`);
      if (!res.ok) throw new Error(await errorMessage(res, 'Erro ao exportar'));
      const fileName = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'mockforge-workspace.json';
      const data = await res.json();
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), fileName);
      notify(`${data.endpoints.length} mock(s) exportado(s) em ${fileName}`, 'success');
    } catch (err) {
      notify(`Erro: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  const handleImported = async ({ created, replaced, skipped }: { created: number; replaced: number; skipped: number }) => {
    setShowImport(false);
    const parts = [`${created} criado(s)`];
    if (replaced) parts.push(`${replaced} substituído(s)`);
    if (skipped) parts.push(`${skipped} ignorado(s) por já existirem`);
    notify(`Importação concluída: ${parts.join(', ')}.`, 'success');
    const list = await refreshEndpoints();
    // Se o mock aberto foi substituído, recarrega a versão nova (sem alterações locais pendentes).
    const current = editor.selected && list.find((ep) => ep.id === editor.selected!.id);
    if (current && replaced && !editor.isDirty) editor.load(current);
    refreshStats();
  };

  const handleRestored = (restored: Endpoint) => {
    editor.load(restored);
    refreshEndpoints();
  };

  const showEmptyState = endpointsLoaded && endpoints.length === 0 && !editor.isNew;
  const selected = editor.selected;

  return (
    <div className="app-container">
      <AppHeader stats={stats} isSidebarCollapsed={isSidebarCollapsed} onToggleSidebar={() => setIsSidebarCollapsed(!isSidebarCollapsed)} />

      <div className="main-layout">
        <Sidebar
          collapsed={isSidebarCollapsed}
          workspaces={workspaces}
          activeWorkspace={activeWorkspace}
          onSelectWorkspace={switchWorkspace}
          onManageWorkspaces={() => setSettingsTab('workspaces')}
          endpoints={endpoints}
          selectedId={selected?.id}
          onSelectEndpoint={selectEndpoint}
          onCreate={createNew}
          onImport={() => setShowImport(true)}
          onExport={handleExport}
          onOpenSettings={() => setSettingsTab('profile')}
          onLogout={() => guardUnsaved(session.logout)}
        />

        <main className="editor-section">
          {showEmptyState ? (
            <EmptyState workspaceName={activeWorkspace?.name} onCreate={createNew} onImport={() => setShowImport(true)} />
          ) : editor.isOpen ? (
            <>
              <EditorToolbar
                activeTab={activeTab}
                onTabChange={setActiveTab}
                isSaved={Boolean(selected)}
                isStateful={selected?.mode === 'stateful'}
                isDirty={editor.isDirty}
                isSaving={isSaving}
                onSave={handleSave}
                onDelete={handleDelete}
                onResetState={handleResetState}
              />

              <div className="editor-content">
                {activeTab === 'config' && (
                  <ConfigTab
                    form={editor.form}
                    onChange={editor.updateForm}
                    workspaces={workspaces}
                    activeWorkspaceId={workspaceId}
                    basePath={activeWorkspace?.mockBasePath ?? ''}
                    headerRows={editor.headerRows}
                    onHeaderRowsChange={editor.setHeaderRows}
                  />
                )}
                {activeTab === 'schema' && (
                  <SchemaTab
                    schema={editor.form.schema ?? ''}
                    onSchemaChange={editor.setSchema}
                    previewData={editor.previewData}
                    previewCount={editor.previewCount}
                    onPreviewCountChange={editor.setPreviewCount}
                    onRefreshPreview={editor.refreshPreview}
                  />
                )}
                {activeTab === 'overrides' && (
                  <OverridesTab
                    fields={editor.extractedFields}
                    overrides={editor.overrides}
                    onOverrideChange={editor.setOverride}
                    onReextract={editor.reextractFields}
                  />
                )}
                {activeTab === 'playground' && (
                  <PlaygroundTab
                    key={selected?.id ?? 'new'}
                    basePath={activeWorkspace?.mockBasePath ?? ''}
                    path={editor.form.path ?? ''}
                    defaultMethod={editor.form.method ?? 'GET'}
                    requiresApiKey={Boolean(activeWorkspace?.hasApiKey)}
                    apiKey={workspaceId ? playgroundKeys[workspaceId] ?? '' : ''}
                    onApiKeyChange={(key) => workspaceId && setPlaygroundKeys((keys) => ({ ...keys, [workspaceId]: key }))}
                    onRequestDone={refreshStats}
                  />
                )}
                {activeTab === 'logs' && activeWorkspace && (
                  <LogsTab key={selected?.id ?? 'all'} workspace={activeWorkspace} endpoints={endpoints} initialEndpointId={selected?.id} onLogsCleared={refreshStats} />
                )}
                {activeTab === 'versions' && selected && <VersionsTab endpoint={selected} hasUnsavedChanges={editor.isDirty} onRestored={handleRestored} />}
              </div>
            </>
          ) : null}
        </main>
      </div>

      {settingsTab && user && (
        <Settings
          user={user}
          initialTab={settingsTab}
          onClose={() => setSettingsTab(null)}
          apiFetch={apiFetch}
          showNotification={notify}
          setConfirmDialog={confirm}
          onWorkspacesChange={session.refresh}
        />
      )}

      {showImport && activeWorkspace && <ImportDialog workspace={activeWorkspace} onClose={() => setShowImport(false)} onImported={handleImported} />}
    </div>
  );
}

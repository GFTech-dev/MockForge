import { useEffect, useRef, useState } from 'react';
import { Building, ChevronDown, Download, LogOut, Plus, Settings as SettingsIcon, Upload } from 'lucide-react';
import { MODE_LABELS } from '../constants';
import type { Endpoint, Workspace } from '../types';

interface Props {
  collapsed: boolean;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  onSelectWorkspace: (ws: Workspace) => void;
  onManageWorkspaces: () => void;
  endpoints: Endpoint[];
  selectedId?: string;
  onSelectEndpoint: (ep: Endpoint) => void;
  onCreate: () => void;
  onImport: () => void;
  onExport: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function Sidebar(props: Props) {
  const { collapsed, endpoints, selectedId, onSelectEndpoint } = props;
  const [searchTerm, setSearchTerm] = useState('');

  const term = searchTerm.trim().toLowerCase();
  const filtered = term
    ? endpoints.filter((ep) => ep.name.toLowerCase().includes(term) || ep.path.toLowerCase().includes(term))
    : endpoints;

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-hidden={collapsed}>
      <div className="sidebar-header">
        {props.activeWorkspace && props.workspaces.length > 0 && (
          <WorkspaceSwitcher
            workspaces={props.workspaces}
            active={props.activeWorkspace}
            onSelect={props.onSelectWorkspace}
            onManage={props.onManageWorkspaces}
          />
        )}

        <input
          type="search"
          placeholder="Buscar rota ou nome..."
          aria-label="Buscar mock por rota ou nome"
          className="search-input"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />

        <div className="sidebar-actions">
          <button className="btn-primary sidebar-new" onClick={props.onCreate}>
            <Plus size={16} />
            <span>Novo Mock</span>
          </button>
          <button className="btn-icon" onClick={props.onImport} title="Importar mocks de um arquivo JSON" aria-label="Importar mocks de um arquivo JSON">
            <Upload size={15} />
          </button>
          <button
            className="btn-icon"
            onClick={props.onExport}
            disabled={endpoints.length === 0}
            title="Exportar os mocks deste workspace (JSON)"
            aria-label="Exportar os mocks deste workspace"
          >
            <Download size={15} />
          </button>
        </div>
      </div>

      <div className="endpoint-list">
        {filtered.length === 0 ? (
          <div className="endpoint-list-empty">{endpoints.length === 0 ? 'Nenhum mock neste workspace.' : 'Nenhum endpoint encontrado.'}</div>
        ) : (
          filtered.map((ep) => (
            <button
              type="button"
              key={ep.id}
              className={`endpoint-card ${selectedId === ep.id ? 'active' : ''}`}
              aria-current={selectedId === ep.id ? 'true' : undefined}
              onClick={() => onSelectEndpoint(ep)}
            >
              <div className="endpoint-card-header">
                <span className="endpoint-title">{ep.name}</span>
                <span className={`method-badge ${ep.method.toLowerCase()}`}>{ep.method}</span>
              </div>
              <span className="endpoint-path">{ep.path}</span>
              <div className="endpoint-card-footer">
                <span className="mode-badge">{MODE_LABELS[ep.mode] ?? ep.mode}</span>
                {ep.delayMs > 0 && <span className="endpoint-delay">⏱️ {ep.delayMs}ms</span>}
              </div>
            </button>
          ))
        )}
      </div>

      <div className="sidebar-footer">
        <button className="btn-secondary" onClick={props.onOpenSettings}>
          <SettingsIcon size={14} /> Ajustes & Conta
        </button>
        <button className="btn-secondary btn-logout" onClick={props.onLogout}>
          <LogOut size={14} /> Sair
        </button>
      </div>
    </aside>
  );
}

interface SwitcherProps {
  workspaces: Workspace[];
  active: Workspace;
  onSelect: (ws: Workspace) => void;
  onManage: () => void;
}

function WorkspaceSwitcher({ workspaces, active, onSelect, onManage }: SwitcherProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="ws-switcher" ref={ref}>
      <div className="ws-switcher-main">
        <button type="button" className="ws-switcher-toggle" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
          <span className="ws-switcher-name">
            <Building size={16} aria-hidden="true" />
            <span>{active.name}</span>
          </span>
          <ChevronDown size={16} className={`ws-switcher-chevron ${open ? 'open' : ''}`} aria-hidden="true" />
        </button>

        {open && (
          <div className="ws-menu">
            <div className="ws-menu-title">Meus Workspaces</div>
            <div className="ws-menu-list" role="listbox" aria-label="Workspaces">
              {workspaces.map((ws) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={ws.id === active.id}
                  key={ws.id}
                  className={`ws-menu-item ${ws.id === active.id ? 'active' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    if (ws.id !== active.id) onSelect(ws);
                  }}
                >
                  {ws.name}
                </button>
              ))}
            </div>
            <div className="ws-menu-footer">
              <button
                type="button"
                className="ws-menu-manage"
                onClick={() => {
                  setOpen(false);
                  onManage();
                }}
              >
                <SettingsIcon size={14} /> Gerenciar Workspaces
              </button>
            </div>
          </div>
        )}
      </div>

      <button type="button" className="ws-switcher-add" onClick={onManage} title="Novo Workspace" aria-label="Novo Workspace">
        <Plus size={16} />
      </button>
    </div>
  );
}

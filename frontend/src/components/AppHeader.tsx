import { Activity, AlertTriangle, Clock, Layers, PanelLeft, PanelLeftClose, Zap } from 'lucide-react';
import type { Stats } from '../types';

interface Props {
  stats: Stats;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

export function AppHeader({ stats, isSidebarCollapsed, onToggleSidebar }: Props) {
  const toggleLabel = isSidebarCollapsed ? 'Expandir lista de mocks' : 'Colapsar lista de mocks';
  return (
    <header className="header">
      <div className="logo-area">
        <button className="btn-icon" onClick={onToggleSidebar} title={toggleLabel} aria-label={toggleLabel} aria-expanded={!isSidebarCollapsed}>
          {isSidebarCollapsed ? <PanelLeft size={17} /> : <PanelLeftClose size={17} />}
        </button>
        <div className="logo-icon">
          <Zap size={20} />
        </div>
        <span className="logo-title">MockForge Engine</span>
      </div>

      <div className="stats-bar">
        <div className="stat-pill">
          <Layers size={14} />
          <span>
            Mocks: <strong>{stats.totalEndpoints}</strong>
          </span>
        </div>
        <div className="stat-pill">
          <Activity size={14} />
          <span>
            Requisições: <strong>{stats.totalRequests}</strong>
          </span>
        </div>
        <div className="stat-pill">
          <Clock size={14} />
          <span>
            Latência Média: <strong>{stats.avgDelayMs}ms</strong>
          </span>
        </div>
        <div className="stat-pill">
          <AlertTriangle size={14} className={stats.simulatedErrors > 0 ? 'text-danger' : undefined} />
          <span>
            Erros Simulados: <strong>{stats.simulatedErrors}</strong>
          </span>
        </div>
      </div>
    </header>
  );
}

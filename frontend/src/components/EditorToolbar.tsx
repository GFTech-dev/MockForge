import { useRef } from 'react';
import { ChevronLeft, ChevronRight, Clock, Code2, Play, RotateCcw, Save, Server, SlidersHorizontal, Terminal, Trash2 } from 'lucide-react';
import { useHasOverflow } from '../hooks/useHasOverflow';
import type { EditorTab } from '../types';

interface Props {
  activeTab: EditorTab;
  onTabChange: (tab: EditorTab) => void;
  isSaved: boolean;
  isStateful: boolean;
  isDirty: boolean;
  isSaving: boolean;
  onSave: () => void;
  onDelete: () => void;
  onResetState: () => void;
}

const TABS: { id: EditorTab; label: string; icon: typeof Server; savedOnly?: boolean }[] = [
  { id: 'config', label: 'Configurações', icon: Server },
  { id: 'schema', label: 'Modelo JSON & Schema', icon: Code2 },
  { id: 'overrides', label: 'Tipagem & Overrides de Campos', icon: SlidersHorizontal },
  { id: 'playground', label: 'Testador (Playground)', icon: Play },
  { id: 'logs', label: 'Telemetria & Logs', icon: Terminal },
  { id: 'versions', label: 'Histórico de Versões', icon: Clock, savedOnly: true }
];

export function EditorToolbar({ activeTab, onTabChange, isSaved, isStateful, isDirty, isSaving, onSave, onDelete, onResetState }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // As setas só aparecem quando as abas não cabem na largura disponível (#20).
  const hasOverflow = useHasOverflow(scrollRef);

  const scrollTabs = (direction: 'left' | 'right') => {
    scrollRef.current?.scrollBy({ left: direction === 'left' ? -180 : 180, behavior: 'smooth' });
  };

  return (
    <div className="tabs-container">
      {hasOverflow && (
        <button className="tab-nav-arrow" onClick={() => scrollTabs('left')} title="Rolar abas para esquerda" aria-label="Rolar abas para esquerda">
          <ChevronLeft size={16} />
        </button>
      )}

      <div className="tabs-scroll-area" ref={scrollRef} role="tablist" aria-label="Seções do mock">
        {TABS.filter((tab) => !tab.savedOnly || isSaved).map(({ id, label, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={activeTab === id} className={`tab-btn ${activeTab === id ? 'active' : ''}`} onClick={() => onTabChange(id)}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {hasOverflow && (
        <button className="tab-nav-arrow" onClick={() => scrollTabs('right')} title="Rolar abas para direita" aria-label="Rolar abas para direita">
          <ChevronRight size={16} />
        </button>
      )}

      <div className="toolbar-actions">
        {isSaved && isStateful && (
          <button className="btn-secondary btn-sm" onClick={onResetState} title="Limpa a tabela SQLite deste endpoint">
            <RotateCcw size={13} /> Resetar Dados
          </button>
        )}
        {isSaved && (
          <button className="btn-secondary btn-sm btn-text-danger" onClick={onDelete}>
            <Trash2 size={13} /> Apagar
          </button>
        )}
        <button
          className="btn-primary btn-sm btn-save"
          onClick={onSave}
          disabled={isSaving}
          aria-busy={isSaving}
          title={isDirty ? 'Há alterações não salvas' : undefined}
        >
          <Save size={13} /> {isSaving ? 'Salvando...' : 'Salvar Mock'}
          {isDirty && (
            <>
              <span className="dirty-dot" aria-hidden="true" />
              <span className="visually-hidden"> (alterações não salvas)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

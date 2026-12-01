import { Layers, Plus, Upload } from 'lucide-react';

/** Painel principal quando o workspace ainda não tem nenhum mock (#17). */
export function EmptyState({ workspaceName, onCreate, onImport }: { workspaceName?: string; onCreate: () => void; onImport: () => void }) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon" aria-hidden="true">
        <Layers size={30} />
      </div>
      <h2 className="empty-state-title">Nenhum mock criado ainda</h2>
      <p className="empty-state-text">
        {workspaceName ? <>O workspace <strong>{workspaceName}</strong> está vazio. </> : null}
        Crie um mock a partir de um modelo JSON e ele já responde em segundos, ou importe mocks exportados de outro MockForge.
      </p>
      <div className="empty-state-actions">
        <button className="btn-primary" onClick={onCreate}>
          <Plus size={16} /> Criar Meu Primeiro Mock
        </button>
        <button className="btn-secondary" onClick={onImport}>
          <Upload size={15} /> Importar arquivo
        </button>
      </div>
    </div>
  );
}

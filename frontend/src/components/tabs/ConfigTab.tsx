import { Plus, Server, Trash2 } from 'lucide-react';
import type { EndpointForm, HeaderRow, Workspace } from '../../types';

interface Props {
  form: EndpointForm;
  onChange: (patch: EndpointForm) => void;
  workspaces: Workspace[];
  activeWorkspaceId?: string;
  /** Prefixo do endereço dos mocks do workspace ('' ou '/w/<id>'). */
  basePath: string;
  headerRows: HeaderRow[];
  onHeaderRowsChange: (rows: HeaderRow[]) => void;
}

export function ConfigTab({ form, onChange, workspaces, activeWorkspaceId, basePath, headerRows, onHeaderRowsChange }: Props) {
  const updateRow = (idx: number, patch: Partial<HeaderRow>) =>
    onHeaderRowsChange(headerRows.map((row, i) => (i === idx ? { ...row, ...patch } : row)));

  return (
    <div className="card-panel">
      <h3 className="card-title">
        <Server size={17} /> Definições da Rota Mock
      </h3>

      <div className="form-grid">
        <div className="form-group">
          <label htmlFor="endpoint-name">Nome do Serviço / Recurso</label>
          <input
            id="endpoint-name"
            type="text"
            className="form-control"
            value={form.name || ''}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Ex: API de Clientes VIP"
          />
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-path">Caminho (Path URL)</label>
          <input
            id="endpoint-path"
            type="text"
            className="form-control font-mono"
            value={form.path || ''}
            onChange={(e) => onChange({ path: e.target.value })}
            placeholder="/api/v1/clientes/:id ou /api/v1/clientes?status=ativo"
          />
          <span className="field-hint">
            Use <code>:nome</code> para parâmetros e <code>?campo=valor</code> para exigir uma query.
          </span>
          {basePath && (
            <span className="field-hint">
              Os mocks deste workspace respondem em{' '}
              <code>
                {window.location.origin}
                {basePath}
                {form.path ? (form.path.startsWith('/') ? form.path : `/${form.path}`) : '/...'}
              </code>
              .
            </span>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-method">Método HTTP</label>
          <select id="endpoint-method" className="form-control" value={form.method || 'GET'} onChange={(e) => onChange({ method: e.target.value })}>
            <option value="GET">GET (Listar / Buscar)</option>
            <option value="POST">POST (Criar)</option>
            <option value="PUT">PUT (Atualizar)</option>
            <option value="PATCH">PATCH (Modificar)</option>
            <option value="DELETE">DELETE (Remover)</option>
            <option value="ALL">ANY (Todos Métodos)</option>
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-mode">Modo de Funcionamento</label>
          <select
            id="endpoint-mode"
            className="form-control"
            value={form.mode || 'dynamic'}
            onChange={(e) => onChange({ mode: e.target.value as EndpointForm['mode'] })}
          >
            <option value="dynamic">🎲 Dynamic Faker (Gera dados novos a cada GET)</option>
            <option value="stateful">💾 Stateful SQLite (POST salva, GET lista/busca salvos)</option>
            <option value="static">📌 Estático (Retorna JSON fixo configurado)</option>
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-status">Código Status HTTP</label>
          <select id="endpoint-status" className="form-control" value={form.statusCode || 200} onChange={(e) => onChange({ statusCode: Number(e.target.value) })}>
            <option value={200}>200 OK</option>
            <option value={201}>201 Created</option>
            <option value={204}>204 No Content</option>
            <option value={400}>400 Bad Request</option>
            <option value={401}>401 Unauthorized</option>
            <option value={404}>404 Not Found</option>
            <option value={500}>500 Internal Server Error</option>
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-workspace">Workspace do Mock</label>
          <select
            id="endpoint-workspace"
            className="form-control"
            value={form.workspaceId || activeWorkspaceId || ''}
            onChange={(e) => onChange({ workspaceId: e.target.value })}
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <hr className="divider" />

      <h4 className="card-subtitle">⚡ Simulação de Latência e Resiliência (Caos)</h4>

      <div className="form-grid">
        <div className="form-group">
          <label htmlFor="endpoint-delay">
            Latência / Delay Artificial: <strong>{form.delayMs || 0} ms</strong>
          </label>
          <input
            id="endpoint-delay"
            type="range"
            min="0"
            max="5000"
            step="50"
            className="range-slider"
            value={form.delayMs || 0}
            onChange={(e) => onChange({ delayMs: Number(e.target.value) })}
          />
        </div>

        <div className="form-group">
          <label htmlFor="endpoint-error-rate">
            Taxa de Falha / Instabilidade Simulada: <strong>{form.errorRate || 0}%</strong>
          </label>
          <input
            id="endpoint-error-rate"
            type="range"
            min="0"
            max="100"
            step="5"
            className="range-slider"
            value={form.errorRate || 0}
            onChange={(e) => onChange({ errorRate: Number(e.target.value) })}
          />
        </div>
      </div>

      <hr className="divider" />

      <div className="section-row">
        <h4 className="card-subtitle">Headers da Resposta</h4>
        <button type="button" className="btn-secondary btn-sm" onClick={() => onHeaderRowsChange([...headerRows, { name: '', value: '' }])}>
          <Plus size={13} /> Adicionar header
        </button>
      </div>
      {headerRows.length === 0 ? (
        <p className="field-hint">
          Nenhum header customizado. Ex.: <code>X-Total-Count</code>, <code>X-Rate-Limit-Remaining</code>.
        </p>
      ) : (
        <div className="header-rows">
          {headerRows.map((row, idx) => (
            <div key={idx} className="header-row">
              <input
                type="text"
                className="form-control font-mono"
                aria-label={`Nome do header ${idx + 1}`}
                placeholder="X-Total-Count"
                value={row.name}
                onChange={(e) => updateRow(idx, { name: e.target.value })}
              />
              <input
                type="text"
                className="form-control font-mono"
                aria-label={`Valor do header ${idx + 1}`}
                placeholder="42"
                value={row.value}
                onChange={(e) => updateRow(idx, { value: e.target.value })}
              />
              <button
                type="button"
                className="btn-icon"
                aria-label={`Remover header ${row.name || idx + 1}`}
                title="Remover header"
                onClick={() => onHeaderRowsChange(headerRows.filter((_, i) => i !== idx))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import { RotateCcw, Terminal, Trash2 } from 'lucide-react';
import { apiFetch, errorMessage } from '../../api';
import { useLogs } from '../../hooks/useLogs';
import { formatDbDateTime } from '../../lib/dates';
import type { Endpoint, Workspace } from '../../types';
import { useFeedback } from '../Feedback';

interface Props {
  workspace: Workspace;
  endpoints: Endpoint[];
  /** Mock aberto no editor: é o filtro inicial. */
  initialEndpointId?: string;
  onLogsCleared: () => void;
}

export function LogsTab({ workspace, endpoints, initialEndpointId, onLogsCleared }: Props) {
  const { notify, confirm } = useFeedback();
  const [endpointId, setEndpointId] = useState(initialEndpointId ?? '');
  const { logs, total, hasMore, isLoadingMore, isPaged, reload, loadMore } = useLogs({ workspaceId: workspace.id, endpointId, active: true });

  const filteredEndpoint = endpoints.find((ep) => ep.id === endpointId);

  const clearLogs = () => {
    confirm({
      msg: filteredEndpoint
        ? `Deseja realmente limpar os logs do mock "${filteredEndpoint.name}"?`
        : `Deseja realmente limpar TODOS os logs do workspace "${workspace.name}"?`,
      confirmLabel: 'Limpar logs',
      onConfirm: async () => {
        const query = filteredEndpoint ? `endpointId=${encodeURIComponent(filteredEndpoint.id)}` : `workspaceId=${encodeURIComponent(workspace.id)}`;
        const res = await apiFetch(`/_admin/logs?${query}`, { method: 'DELETE' });
        if (!res.ok) {
          notify(`Erro ao limpar logs: ${await errorMessage(res, 'falha na requisição')}`, 'error');
          return;
        }
        notify('Logs de telemetria limpos com sucesso! 🧹', 'success');
        reload();
        onLogsCleared();
      }
    });
  };

  return (
    <div className="card-panel">
      <div className="section-row section-row-wrap">
        <div>
          <h3 className="card-title">
            <Terminal size={17} /> Histórico de Chamadas e Telemetria
          </h3>
          <p className="field-hint">
            Acompanhe as requisições recebidas pelo Mock Server em tempo real.
            {isPaged && ' Atualização automática pausada enquanto há páginas extras carregadas.'}
          </p>
        </div>

        <div className="inline-field">
          <select
            className="form-control form-control-sm font-mono"
            aria-label="Filtrar logs por mock"
            value={endpointId}
            onChange={(e) => setEndpointId(e.target.value)}
          >
            <option value="">🌐 Todos os Mocks</option>
            {endpoints.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.method} {ep.path} ({ep.name})
              </option>
            ))}
          </select>
          <button className="btn-secondary btn-sm" onClick={reload}>
            <RotateCcw size={13} /> Atualizar Logs
          </button>
          <button className="btn-secondary btn-sm btn-text-danger" onClick={clearLogs} title="Limpar histórico de requisições">
            <Trash2 size={13} /> Limpar Logs
          </button>
        </div>
      </div>

      <div className="table-scroll">
        <table className="logs-table">
          <thead>
            <tr>
              <th>Horário</th>
              <th>Método</th>
              <th>Path</th>
              <th>Status</th>
              <th>Latência</th>
              <th>Observação</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="table-empty">
                  Nenhum log registrado para este filtro.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id}>
                  <td className="font-mono">{formatDbDateTime(log.timestamp)}</td>
                  <td>
                    <span className={`method-badge ${log.method.toLowerCase()}`}>{log.method}</span>
                  </td>
                  <td className="font-mono">{log.path}</td>
                  <td>
                    <strong className={log.statusCode < 300 ? 'text-success' : 'text-danger'}>{log.statusCode}</strong>
                  </td>
                  <td>{log.responseDelay}ms</td>
                  <td>
                    {log.isSimulatedError === 1 ? <span className="chaos-badge">⚠️ Simulated Chaos</span> : <span className="text-success small">Success</span>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {logs.length > 0 && (
        <div className="load-more">
          <span className="field-hint">
            Mostrando {logs.length} de {total} registro(s)
          </span>
          {hasMore && (
            <button className="btn-secondary btn-sm" onClick={loadMore} disabled={isLoadingMore} aria-busy={isLoadingMore}>
              {isLoadingMore ? 'Carregando...' : 'Carregar mais'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

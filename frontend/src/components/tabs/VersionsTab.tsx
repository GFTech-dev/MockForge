import { useCallback, useEffect, useState } from 'react';
import { Clock, RotateCcw } from 'lucide-react';
import { apiFetch, errorMessage } from '../../api';
import { formatDbDateTime } from '../../lib/dates';
import type { Endpoint, EndpointVersion } from '../../types';
import { useFeedback } from '../Feedback';

interface Props {
  endpoint: Endpoint;
  hasUnsavedChanges: boolean;
  onRestored: (restored: Endpoint) => void;
}

export function VersionsTab({ endpoint, hasUnsavedChanges, onRestored }: Props) {
  const { notify, confirm } = useFeedback();
  const [versions, setVersions] = useState<EndpointVersion[]>([]);

  const fetchVersions = useCallback(async () => {
    try {
      const res = await apiFetch(`/_admin/endpoints/${endpoint.id}/versions`);
      if (!res.ok) return;
      const data = await res.json();
      setVersions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro ao carregar histórico de versões:', err);
    }
  }, [endpoint.id]);

  useEffect(() => {
    fetchVersions();
  }, [fetchVersions, endpoint.updatedAt]);

  const restore = (version: EndpointVersion) => {
    confirm({
      msg:
        `Deseja restaurar o mock "${endpoint.name}" para a versão #${version.version}? O estado atual será salvo no histórico antes da restauração.` +
        (hasUnsavedChanges ? '\n\nAs alterações não salvas na tela serão descartadas.' : ''),
      confirmLabel: 'Restaurar',
      onConfirm: async () => {
        const res = await apiFetch(`/_admin/endpoints/${endpoint.id}/versions/${version.id}/restore`, { method: 'POST' });
        if (!res.ok) {
          notify(`Erro ao restaurar: ${await errorMessage(res, 'falha na requisição')}`, 'error');
          return;
        }
        notify(`Mock restaurado para a versão #${version.version}! ⏪`, 'success');
        onRestored(await res.json());
        fetchVersions();
      }
    });
  };

  return (
    <div className="card-panel">
      <div>
        <h3 className="card-title">
          <Clock size={17} /> Histórico de Versões
        </h3>
        <p className="field-hint">Cada edição salva no mock gera uma versão anterior aqui. Restaure para recuperar de um edit acidental.</p>
      </div>

      <div className="table-scroll">
        <table className="logs-table">
          <thead>
            <tr>
              <th>Versão</th>
              <th>Data</th>
              <th>Alterado por</th>
              <th>
                <span className="visually-hidden">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {versions.length === 0 ? (
              <tr>
                <td colSpan={4} className="table-empty">
                  Nenhuma versão anterior registrada para este mock ainda.
                </td>
              </tr>
            ) : (
              versions.map((v) => (
                <tr key={v.id}>
                  <td className="font-mono">#{v.version}</td>
                  <td className="font-mono">{formatDbDateTime(v.changedAt)}</td>
                  <td>{v.changedByName || '—'}</td>
                  <td className="cell-right">
                    <button className="btn-secondary btn-sm" onClick={() => restore(v)}>
                      <RotateCcw size={13} /> Restaurar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

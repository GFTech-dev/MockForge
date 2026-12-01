import { useEffect, useRef, useState, type DragEvent } from 'react';
import { FileJson, Upload, X } from 'lucide-react';
import { apiSend, errorMessage } from '../api';
import type { Workspace } from '../types';

const EXPORT_FORMAT = 'mockforge-workspace';
const MAX_FILE_BYTES = 20 * 1024 * 1024;

type Conflict = 'skip' | 'replace' | 'duplicate';

const CONFLICT_OPTIONS: { value: Conflict; label: string; hint: string }[] = [
  { value: 'skip', label: 'Manter os existentes', hint: 'Mocks com o mesmo método e caminho são ignorados.' },
  { value: 'replace', label: 'Substituir', hint: 'Sobrescreve os mocks iguais; a versão atual fica no histórico.' },
  { value: 'duplicate', label: 'Criar cópias', hint: 'Importa tudo, mesmo que já exista um mock igual.' }
];

interface ParsedFile {
  fileName: string;
  data: { format: string; version: number; endpoints: unknown[]; workspace?: { name?: string } };
}

interface Props {
  workspace: Workspace;
  onClose: () => void;
  onImported: (summary: { created: number; replaced: number; skipped: number }) => void;
}

/** Importa mocks de um arquivo exportado pelo MockForge para o workspace ativo (#27). */
export function ImportDialog({ workspace, onClose, onImported }: Props) {
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [error, setError] = useState('');
  const [onConflict, setOnConflict] = useState<Conflict>('skip');
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, isImporting]);

  const readFile = async (file: File | undefined) => {
    setError('');
    setParsed(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError('Arquivo grande demais (máximo de 20 MB).');
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      if (data?.format !== EXPORT_FORMAT || !Array.isArray(data.endpoints)) {
        setError('Arquivo não reconhecido: use um JSON exportado pelo MockForge (botão Exportar).');
        return;
      }
      if (data.endpoints.length === 0) {
        setError('O arquivo não contém mocks.');
        return;
      }
      setParsed({ fileName: file.name, data });
    } catch {
      setError('Não foi possível ler o arquivo: o conteúdo não é um JSON válido.');
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    readFile(e.dataTransfer.files?.[0]);
  };

  const handleImport = async () => {
    if (!parsed) return;
    setIsImporting(true);
    setError('');
    try {
      const res = await apiSend(`/_admin/workspaces/${workspace.id}/import`, 'POST', { ...parsed.data, onConflict });
      if (!res.ok) throw new Error(await errorMessage(res, 'Erro ao importar os mocks.'));
      onImported(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar os mocks.');
      setIsImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !isImporting && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <div className="modal-header">
          <h2 id="import-title" className="card-title">
            <Upload size={17} /> Importar mocks para “{workspace.name}”
          </h2>
          <button className="btn-icon" onClick={onClose} disabled={isImporting} aria-label="Fechar importação" title="Fechar">
            <X size={16} />
          </button>
        </div>

        <label
          className={`drop-zone ${isDragging ? 'dragging' : ''} ${parsed ? 'has-file' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={onDrop}
        >
          <input ref={inputRef} type="file" accept="application/json,.json" className="visually-hidden" onChange={(e) => readFile(e.target.files?.[0])} />
          <FileJson size={28} aria-hidden="true" />
          {parsed ? (
            <span>
              <strong>{parsed.fileName}</strong>
              <br />
              {parsed.data.endpoints.length} mock(s)
              {parsed.data.workspace?.name ? <> exportados de “{parsed.data.workspace.name}”</> : null}. Clique para trocar o arquivo.
            </span>
          ) : (
            <span>
              Arraste o arquivo <code>.json</code> exportado aqui ou <u>clique para escolher</u>.
            </span>
          )}
        </label>

        <fieldset className="conflict-options">
          <legend>Se já existir um mock com o mesmo método e caminho</legend>
          {CONFLICT_OPTIONS.map((opt) => (
            <label key={opt.value} className={`conflict-option ${onConflict === opt.value ? 'active' : ''}`}>
              <input type="radio" name="onConflict" value={opt.value} checked={onConflict === opt.value} onChange={() => setOnConflict(opt.value)} />
              <span>
                <strong>{opt.label}</strong>
                <small>{opt.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose} disabled={isImporting}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={handleImport} disabled={!parsed || isImporting} aria-busy={isImporting}>
            <Upload size={15} /> {isImporting ? 'Importando...' : 'Importar'}
          </button>
        </div>
      </div>
    </div>
  );
}

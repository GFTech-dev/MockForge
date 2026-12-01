import Editor from '@monaco-editor/react';
import { Code2, RotateCcw, Zap } from 'lucide-react';

interface Props {
  schema: string;
  onSchemaChange: (schema: string) => void;
  previewData: string;
  previewCount: number;
  onPreviewCountChange: (count: number) => void;
  onRefreshPreview: () => void;
}

const EDITOR_OPTIONS = { minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false };

export function SchemaTab({ schema, onSchemaChange, previewData, previewCount, onPreviewCountChange, onRefreshPreview }: Props) {
  return (
    <div className="schema-grid">
      <div className="card-panel card-panel-fill">
        <div className="section-row">
          <h3 className="card-title">
            <Code2 size={17} /> Modelo / Estrutura da Classe
          </h3>
          <button className="btn-secondary btn-sm" onClick={onRefreshPreview}>
            <RotateCcw size={13} /> Atualizar Preview
          </button>
        </div>
        <p className="field-hint">Cole o modelo da documentação. O MockForge infere os tipos automaticamente.</p>
        <div className="editor-frame editor-frame-tall">
          <Editor height="100%" defaultLanguage="json" theme="vs-dark" value={schema} onChange={(val) => onSchemaChange(val || '')} options={EDITOR_OPTIONS} />
        </div>
      </div>

      <div className="card-panel card-panel-fill">
        <div className="section-row">
          <h3 className="card-title">
            <Zap size={17} /> Visualização da Massa de Dados (Preview)
          </h3>
          <div className="inline-field">
            <label htmlFor="preview-count">Qtde:</label>
            <input
              id="preview-count"
              type="number"
              min={1}
              max={100}
              className="form-control form-control-xs"
              value={previewCount}
              onChange={(e) => onPreviewCountChange(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
            />
          </div>
        </div>
        <p className="field-hint">Massa de dados que será devolvida pelo servidor para a aplicação cliente.</p>
        <div className="editor-frame editor-frame-tall">
          <Editor height="100%" defaultLanguage="json" theme="vs-dark" value={previewData} options={{ ...EDITOR_OPTIONS, readOnly: true }} />
        </div>
      </div>
    </div>
  );
}

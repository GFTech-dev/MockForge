import { useState } from 'react';
import Editor from '../CodeEditor';
import { Copy, Play } from 'lucide-react';
import { copyText } from '../../lib/clipboard';
import { generateSnippet, SNIPPET_LANGUAGES, type SnippetLanguage } from '../../lib/snippets';
import { useFeedback } from '../Feedback';

interface Props {
  /** Prefixo do endereço dos mocks do workspace ('' ou '/w/<id>'). */
  basePath: string;
  path: string;
  defaultMethod: string;
  /** O workspace exige chave de API: o painel não a conhece (o servidor guarda só o hash), quem testa informa. */
  requiresApiKey: boolean;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  /** Chamado após cada requisição, para atualizar estatísticas e logs. */
  onRequestDone: () => void;
}

const BODY_METHODS = ['POST', 'PUT', 'PATCH'];
const API_KEY_PLACEHOLDER = 'SUA_CHAVE_DE_API';
const EDITOR_OPTIONS = { minimap: { enabled: false }, fontSize: 13 };

export function PlaygroundTab({ basePath, path: mockPath, defaultMethod, requiresApiKey, apiKey: typedApiKey, onApiKeyChange, onRequestDone }: Props) {
  const apiKey = requiresApiKey ? typedApiKey.trim() : '';
  // Endereço em que o mock responde de verdade: o do workspace mais o caminho cadastrado.
  const path = mockPath ? `${basePath}${mockPath.startsWith('/') ? '' : '/'}${mockPath}` : '';
  const { notify } = useFeedback();
  const [method, setMethod] = useState(defaultMethod === 'ALL' ? 'GET' : defaultMethod);
  const [body, setBody] = useState('{\n  "key": "value"\n}');
  const [response, setResponse] = useState('');
  const [status, setStatus] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [responseHeaders, setResponseHeaders] = useState<Record<string, string>>({});
  const [isSending, setIsSending] = useState(false);
  const [language, setLanguage] = useState<SnippetLanguage>('delphi');

  const hasBody = BODY_METHODS.includes(method);
  const snippet = generateSnippet(language, { url: `${window.location.origin}${path}`, method, body: hasBody ? body : '', apiKey: requiresApiKey ? apiKey || API_KEY_PLACEHOLDER : null });
  const monacoLanguage = SNIPPET_LANGUAGES.find((l) => l.value === language)?.monaco ?? 'javascript';

  const send = async () => {
    if (!path) return;
    setIsSending(true);
    const start = performance.now();
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers['X-Api-Key'] = apiKey;
      // fetch direto (não o apiFetch): um 401 simulado pelo mock não deve derrubar a sessão do painel.
      const res = await fetch(path, { method, headers, body: hasBody ? body : undefined });
      setElapsed(Math.round(performance.now() - start));
      setStatus(res.status);
      setResponseHeaders(Object.fromEntries(res.headers.entries()));
      const text = await res.text();
      try {
        setResponse(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setResponse(text || '// Resposta sem corpo');
      }
    } catch (err) {
      setStatus(0);
      setResponseHeaders({});
      setResponse(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2));
    } finally {
      setIsSending(false);
      onRequestDone();
    }
  };

  const copySnippet = async () => {
    const ok = await copyText(snippet);
    notify(ok ? 'Código copiado para a área de transferência!' : 'Erro ao copiar código', ok ? 'success' : 'error');
  };

  return (
    <div className="card-panel">
      <h3 className="card-title">
        <Play size={17} /> Testador de API (Playground estilo Postman)
      </h3>

      <div className="playground-bar">
        <select className="form-control playground-method" aria-label="Método da requisição" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="PATCH">PATCH</option>
          <option value="DELETE">DELETE</option>
        </select>
        <input type="text" className="form-control font-mono" aria-label="URL do mock" value={path} readOnly />
        <button className="btn-primary btn-sm" onClick={send} disabled={isSending} aria-busy={isSending}>
          {isSending ? 'Enviando...' : 'Disparar Request 🚀'}
        </button>
      </div>

      {requiresApiKey && (
        <div className="form-group">
          <label className="field-hint" htmlFor="playground-api-key">
            Chave de API do workspace (enviada em X-Api-Key). Por segurança ela não fica guardada no painel: cole a chave que você copiou ao gerá-la.
          </label>
          <input
            id="playground-api-key"
            type="password"
            className="form-control font-mono"
            autoComplete="off"
            spellCheck={false}
            placeholder="mf_wk_..."
            value={typedApiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
          />
        </div>
      )}

      {hasBody && (
        <div className="form-group">
          <span className="field-hint">Payload da Requisição (Request Body JSON)</span>
          <div className="editor-frame" style={{ height: 130 }}>
            <Editor height="100%" defaultLanguage="json" theme="vs-dark" value={body} onChange={(v) => setBody(v || '')} options={EDITOR_OPTIONS} />
          </div>
        </div>
      )}

      <hr className="divider" />

      <div className="section-row">
        <h4 className="card-subtitle">Resposta do Servidor (Response)</h4>
        {status !== null && (
          <div className="response-meta">
            <span>
              Status: <strong className={status > 0 && status < 300 ? 'text-success' : 'text-danger'}>{status || 'falha de rede'}</strong>
            </span>
            <span>
              Tempo: <strong>{elapsed} ms</strong>
            </span>
          </div>
        )}
      </div>

      {Object.keys(responseHeaders).length > 0 && (
        <div className="font-mono response-headers">
          {Object.entries(responseHeaders).map(([key, value]) => (
            <div key={key}>
              <strong>{key}:</strong> {value}
            </div>
          ))}
        </div>
      )}

      <div className="editor-frame" style={{ height: 240 }}>
        <Editor
          height="100%"
          defaultLanguage="json"
          theme="vs-dark"
          value={response || '// Clique em Disparar Request para testar o mock'}
          options={{ ...EDITOR_OPTIONS, readOnly: true }}
        />
      </div>

      <hr className="divider" />

      <div className="section-row">
        <h4 className="card-subtitle">Gerador de Código (Snippets)</h4>
        <div className="inline-field">
          <select
            className="form-control form-control-sm"
            aria-label="Linguagem do snippet"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SnippetLanguage)}
          >
            {SNIPPET_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
          <button className="btn-secondary btn-sm" onClick={copySnippet}>
            <Copy size={14} /> Copiar
          </button>
        </div>
      </div>

      <div className="editor-frame" style={{ height: 180 }}>
        <Editor height="100%" language={monacoLanguage} theme="vs-dark" value={snippet} options={{ ...EDITOR_OPTIONS, readOnly: true }} />
      </div>
    </div>
  );
}

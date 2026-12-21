import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Download,
  Layers,
  LogOut,
  PanelLeftClose,
  Play,
  Plus,
  RotateCcw,
  Save,
  Server,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Terminal,
  Trash2,
  Upload,
  Zap
} from 'lucide-react';
import { MODE_LABELS } from '../constants';
import { ERRO_CAOS, LOGS, MOCKS, PLAYGROUND, STATS } from './exemplos';
import { useRunOnView, vars } from './sequencia';
import { Tabs } from './Tabs';
import { Lines } from './Trechos';

type Tela = 'rota' | 'playground' | 'telemetria';

const TELAS: { id: Tela; label: string }[] = [
  { id: 'rota', label: 'Rota e caos' },
  { id: 'playground', label: 'Playground' },
  { id: 'telemetria', label: 'Telemetria' }
];

/** Mock aberto em cada tela e a aba do painel que ela mostra (as abas além da segunda aparecem com a barra rolada). */
const ABERTO: Record<Tela, { path: string; aba: string }> = {
  rota: { path: '/api/v1/pedidos', aba: 'config' },
  playground: { path: '/api/v1/clientes', aba: 'playground' },
  telemetria: { path: '/api/v1/pedidos', aba: 'logs' }
};

const ABAS_DO_PAINEL = [
  { id: 'config', label: 'Configurações', icon: Server },
  { id: 'schema', label: 'Modelo JSON & Schema', icon: Code2 },
  { id: 'overrides', label: 'Tipagem & Overrides de Campos', icon: SlidersHorizontal },
  { id: 'playground', label: 'Testador (Playground)', icon: Play },
  { id: 'logs', label: 'Telemetria & Logs', icon: Terminal },
  { id: 'versions', label: 'Histórico de Versões', icon: Clock }
];

/**
 * Recriação de três telas do painel com as classes reais do index.css e os dados gravados em exemplos.ts. A tela é
 * só imagem (inert): o que ela mostra está escrito na legenda.
 */
export function PanelTour() {
  const [tela, setTela] = useState<Tela>('rota');
  const aberto = ABERTO[tela];
  const mock = MOCKS.find((m) => m.path === aberto.path)!;
  // Liga uma vez, quando o painel entra na tela; depois, cada troca de aba monta a tela de novo e a sequência dela roda.
  const [ref, run] = useRunOnView<HTMLDivElement>();

  return (
    <div className="lp-tour">
      <Tabs tabs={TELAS} value={tela} onChange={setTela} label="Telas do painel" idPrefix="lp-tour" />
      <div id="lp-tour-panel" role="tabpanel" aria-labelledby={`lp-tour-tab-${tela}`} className="lp-tour-panel lp-seq" ref={ref} data-run={run}>
        <div className="lp-shot-scroll">
          <div className="lp-shot" key={tela} inert aria-hidden="true">
            <header className="header">
              <div className="logo-area">
                <span className="btn-icon">
                  <PanelLeftClose size={17} />
                </span>
                <div className="logo-icon">
                  <Zap size={20} />
                </div>
                <span className="logo-title">MockForge Engine</span>
              </div>
              <div className="stats-bar">
                <div className="stat-pill">
                  <Layers size={14} />
                  <span>
                    Mocks: <strong>{STATS.mocks}</strong>
                  </span>
                </div>
                <div className="stat-pill">
                  <Activity size={14} />
                  <span>
                    Requisições: <strong>{STATS.requisicoes}</strong>
                  </span>
                </div>
                <div className="stat-pill">
                  <Clock size={14} />
                  <span>
                    Latência Média: <strong>{STATS.latencia}ms</strong>
                  </span>
                </div>
                <div className="stat-pill">
                  <AlertTriangle size={14} className="text-danger" />
                  <span>
                    Erros Simulados: <strong>{STATS.erros}</strong>
                  </span>
                </div>
              </div>
            </header>

            <div className="main-layout">
              <aside className="sidebar">
                <div className="sidebar-header">
                  <div className="ws-switcher">
                    <div className="ws-switcher-main">
                      <span className="ws-switcher-toggle">
                        <span className="ws-switcher-name">
                          <Building size={16} />
                          <span>Workspace Principal</span>
                        </span>
                        <ChevronDown size={16} className="ws-switcher-chevron" />
                      </span>
                    </div>
                    <span className="ws-switcher-add">
                      <Plus size={16} />
                    </span>
                  </div>
                  <span className="search-input lp-shot-placeholder">Buscar rota ou nome...</span>
                  <div className="sidebar-actions">
                    <span className="btn-primary sidebar-new">
                      <Plus size={16} />
                      <span>Novo Mock</span>
                    </span>
                    <span className="btn-icon">
                      <Upload size={15} />
                    </span>
                    <span className="btn-icon">
                      <Download size={15} />
                    </span>
                  </div>
                </div>
                <div className="endpoint-list">
                  {MOCKS.map((m) => (
                    <div key={m.path} className={`endpoint-card ${m.path === mock.path ? 'active' : ''}`}>
                      <div className="endpoint-card-header">
                        <span className="endpoint-title">{m.name}</span>
                        <span className={`method-badge ${m.method.toLowerCase()}`}>{m.method}</span>
                      </div>
                      <span className="endpoint-path">{m.path}</span>
                      <div className="endpoint-card-footer">
                        <span className="mode-badge">{MODE_LABELS[m.mode]}</span>
                        {m.delayMs > 0 && <span className="endpoint-delay">⏱️ {m.delayMs}ms</span>}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="sidebar-footer">
                  <span className="btn-secondary">
                    <SettingsIcon size={14} /> Ajustes & Conta
                  </span>
                  <span className="btn-secondary btn-logout">
                    <LogOut size={14} /> Sair
                  </span>
                </div>
              </aside>

              <div className="editor-section">
                <div className="tabs-container">
                  <span className="tab-nav-arrow">
                    <ChevronLeft size={16} />
                  </span>
                  <div className="tabs-scroll-area">
                    {ABAS_DO_PAINEL.slice(aberto.aba === 'config' ? 0 : 2).map(({ id, label, icon: Icon }) => (
                      <span key={id} className={`tab-btn ${aberto.aba === id ? 'active' : ''}`}>
                        <Icon size={15} /> {label}
                      </span>
                    ))}
                  </div>
                  <span className="tab-nav-arrow">
                    <ChevronRight size={16} />
                  </span>
                  <div className="toolbar-actions">
                    <span className="btn-secondary btn-sm btn-text-danger">
                      <Trash2 size={13} /> Apagar
                    </span>
                    <span className="btn-primary btn-sm">
                      <Save size={13} /> Salvar Mock
                    </span>
                  </div>
                </div>
                <div className="editor-content">
                  {tela === 'rota' && <TelaRota />}
                  {tela === 'playground' && <TelaPlayground />}
                  {tela === 'telemetria' && <TelaTelemetria />}
                </div>
              </div>
            </div>
          </div>
        </div>
        <Legenda tela={tela} />
      </div>
    </div>
  );
}

function Legenda({ tela }: { tela: Tela }) {
  if (tela === 'rota') {
    return (
      <div className="lp-tour-cap" key="rota">
        <p>
          O mock de exemplo de pedidos responde com 800 ms de atraso e falha em 15% das chamadas. Latência vai de 0 a 5000 ms; a taxa de falha,
          de 0 a 100%. Quando a falha sai, o cliente recebe:
        </p>
        <pre className="lp-code-small">
          <code>
            <Lines text={ERRO_CAOS} />
          </code>
        </pre>
      </div>
    );
  }
  if (tela === 'playground') {
    return (
      <div className="lp-tour-cap" key="playground">
        <p>
          O Testador dispara a requisição e mostra status, tempo, headers e corpo. O mesmo painel gera o código da chamada em Delphi, cURL, Fetch, Axios,
          Python, Java, PHP e C#.
        </p>
      </div>
    );
  }
  return (
    <div className="lp-tour-cap" key="telemetria">
      <p>Cada chamada fica no histórico, com filtro por mock. A falha simulada aparece marcada, e o cabeçalho soma requisições, latência média e erros.</p>
    </div>
  );
}

function TelaRota() {
  return (
    <div className="card-panel">
      <h3 className="card-title">
        <Server size={17} /> Definições da Rota Mock
      </h3>
      <div className="form-grid">
        <Campo label="Nome do Serviço / Recurso" valor="Processar Pedido (Simulação de Chaos/Lentidão)" />
        <Campo label="Caminho (Path URL)" valor="/api/v1/pedidos" mono />
        <Campo label="Método HTTP" valor="POST (Criar)" select />
        <Campo label="Modo de Funcionamento" valor="🎲 Dynamic Faker (Gera dados novos a cada GET)" select />
        <Campo label="Código Status HTTP" valor="201 Created" select />
        <Campo label="Workspace do Mock" valor="Workspace Principal" select />
      </div>
      <hr className="divider" />
      <h4 className="card-subtitle">⚡ Simulação de Latência e Resiliência (Caos)</h4>
      <div className="form-grid">
        <div className="form-group">
          <label>
            Latência / Delay Artificial: <strong>800 ms</strong>
          </label>
          <input type="range" min="0" max="5000" step="50" className="range-slider" defaultValue={800} tabIndex={-1} />
        </div>
        <div className="form-group">
          <label>
            Taxa de Falha / Instabilidade Simulada: <strong>15%</strong>
          </label>
          <input type="range" min="0" max="100" step="5" className="range-slider" defaultValue={15} tabIndex={-1} />
        </div>
      </div>
      <hr className="divider" />
      <div className="section-row">
        <h4 className="card-subtitle">Headers da Resposta</h4>
        <span className="btn-secondary btn-sm">
          <Plus size={13} /> Adicionar header
        </span>
      </div>
      <p className="field-hint">
        Nenhum header customizado. Ex.: <code>X-Total-Count</code>, <code>X-Rate-Limit-Remaining</code>.
      </p>
    </div>
  );
}

function Campo({ label, valor, mono, select }: { label: string; valor: string; mono?: boolean; select?: boolean }) {
  return (
    <div className="form-group">
      <label>{label}</label>
      <span className={`form-control lp-shot-field ${mono ? 'font-mono' : ''} ${select ? 'lp-shot-select' : ''}`}>
        <span>{valor}</span>
        {select && <ChevronDown size={14} />}
      </span>
    </div>
  );
}

function TelaPlayground() {
  const linhas = JSON.stringify(PLAYGROUND.corpo, null, 2).split('\n');
  return (
    <div className="card-panel">
      <h3 className="card-title">
        <Play size={17} /> Testador de API (Playground estilo Postman)
      </h3>
      <div className="playground-bar">
        <span className="form-control playground-method lp-shot-field lp-shot-select">
          <span>GET</span>
          <ChevronDown size={14} />
        </span>
        <span className="form-control font-mono lp-shot-field">/api/v1/clientes</span>
        <span className="btn-primary btn-sm">Disparar Request 🚀</span>
      </div>
      <hr className="divider" />
      <div className="section-row">
        <h4 className="card-subtitle">Resposta do Servidor (Response)</h4>
        <div className="response-meta">
          <span>
            Status: <strong className="text-success">{PLAYGROUND.status}</strong>
          </span>
          <span>
            Tempo: <strong>{PLAYGROUND.tempoMs} ms</strong>
          </span>
        </div>
      </div>
      <div className="font-mono response-headers">
        {PLAYGROUND.headers.map(([k, v]) => (
          <div key={k}>
            <strong>{k}:</strong> {v}
          </div>
        ))}
      </div>
      <div className="editor-frame lp-monaco">
        {linhas.map((linha, i) => (
          <div key={i} className="lp-monaco-line lp-line" style={vars({ '--i': i })}>
            <span className="lp-monaco-n">{i + 1}</span>
            <span className="lp-monaco-t">{colorir(linha)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Cores do Monaco (vs-dark) numa linha de JSON formatado. */
function colorir(linha: string) {
  const m = /^(\s*)"([^"]+)": (.*?)(,?)$/.exec(linha);
  if (!m) return linha;
  const [, indent, chave, valor, virgula] = m;
  const cls = valor.startsWith('"') ? 'lp-j-str' : valor === 'true' || valor === 'false' ? 'lp-j-bool' : 'lp-j-num';
  return (
    <>
      {indent}
      <span className="lp-j-key">"{chave}"</span>: <span className={cls}>{valor}</span>
      {virgula}
    </>
  );
}

function TelaTelemetria() {
  return (
    <div className="card-panel">
      <div className="section-row section-row-wrap">
        <div>
          <h3 className="card-title">
            <Terminal size={17} /> Histórico de Chamadas e Telemetria
          </h3>
          <p className="field-hint">Acompanhe as requisições recebidas pelo Mock Server em tempo real.</p>
        </div>
        <div className="inline-field">
          <span className="form-control form-control-sm font-mono lp-shot-field lp-shot-select">
            <span>POST /api/v1/pedidos (Processar Pedido (Simulação de Chaos/Lentidão))</span>
            <ChevronDown size={14} />
          </span>
          <span className="btn-secondary btn-sm">
            <RotateCcw size={13} /> Atualizar Logs
          </span>
          <span className="btn-secondary btn-sm btn-text-danger">
            <Trash2 size={13} /> Limpar Logs
          </span>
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
            {LOGS.map((log, i) => (
              <tr key={i} className="lp-line" style={vars({ '--i': i })}>
                <td className="font-mono">{log.hora}</td>
                <td>
                  <span className={`method-badge ${log.method.toLowerCase()}`}>{log.method}</span>
                </td>
                <td className="font-mono">{log.path}</td>
                <td>
                  <strong className={log.status < 300 ? 'text-success' : 'text-danger'}>{log.status}</strong>
                </td>
                <td>{log.delay}ms</td>
                <td>{log.caos ? <span className="chaos-badge">⚠️ Simulated Chaos</span> : <span className="text-success small">Success</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

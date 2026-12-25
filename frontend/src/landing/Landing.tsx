import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink, LogIn, RotateCcw, Zap } from 'lucide-react';
import { copyText } from '../lib/clipboard';
import { LOGIN_HASH } from '../lib/landing';
import { DOCKER_COMPOSE, DOCKER_RUN, CLIENTES_PATH, MODELO, REGRAS, PRESETS, RESPOSTAS, REPO_URL, STATEFUL } from './exemplos';
import { PanelTour } from './PanelTour';
import { delay, useRunOnView, vars } from './sequencia';
import { Lines, Typed } from './Trechos';
import { usePressFeedback } from './usePressFeedback';
import './landing.css';

/**
 * Página de apresentação do MockForge (só com LANDING_PAGE=true; veja lib/landing.ts). Estática: não chama a API.
 * Os exemplos são saídas reais do produto (exemplos.ts) e as telas do painel são recriações com as classes do próprio
 * painel (PanelTour.tsx).
 */
export default function Landing() {
  const rootRef = useRef<HTMLDivElement>(null);
  usePressFeedback(rootRef);
  const [stepsRef, stepsRun] = useRunOnView<HTMLOListElement>();

  return (
    <div className="lp" ref={rootRef}>
      <a className="lp-skip lp-dim" href="#rodar">
        Pular para o comando de instalação
      </a>
      <header className="lp-nav">
        <div className="lp-container lp-nav-row">
          <a className="lp-brand lp-dim" href="#topo" aria-label="MockForge, início da página">
            <span className="logo-icon" aria-hidden="true">
              <Zap size={18} />
            </span>
            <span className="lp-brand-name">MockForge</span>
          </a>
          <nav className="lp-nav-links" aria-label="Principal">
            <a className="lp-btn lp-btn-primary lp-press lp-nav-docker" href="#rodar">
              Rodar com Docker
            </a>
            <a className="lp-btn lp-btn-ghost lp-press" href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub <span className="visually-hidden">(abre em nova aba)</span>
            </a>
            <a className="lp-btn lp-btn-ghost lp-press" href={LOGIN_HASH}>
              <LogIn size={16} aria-hidden="true" /> Entrar
            </a>
          </nav>
        </div>
      </header>

      <main id="topo">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <h1 id="lp-hero-title" className="lp-h1">
                Mocks de API a partir de um JSON
              </h1>
              <p className="lp-lead">Cole um exemplo do contrato e a rota responde com dados realistas, inclusive CPF e CNPJ válidos.</p>
              <CopyBlock text={DOCKER_RUN} label="o comando docker run" />
              <p className="lp-hero-note">
                Código aberto (MIT), roda na sua máquina ou servidor. O painel abre em <code>localhost:3001</code>.
              </p>
              <div className="lp-actions">
                <a className="lp-btn lp-btn-ghost lp-press" href={REPO_URL} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} aria-hidden="true" /> Código no GitHub <span className="visually-hidden">(abre em nova aba)</span>
                </a>
                <a className="lp-btn lp-btn-ghost lp-press" href={LOGIN_HASH}>
                  <LogIn size={16} aria-hidden="true" /> Entrar no painel
                </a>
              </div>
            </div>
            <HeroExample />
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-campos-title">
          <div className="lp-container lp-campos">
            <div className="lp-campos-head">
              <h2 id="lp-campos-title" className="lp-h2">
                Cada campo, pelo nome da chave
              </h2>
              <p className="lp-text">
                O gerador lê a chave e o tipo do valor de exemplo. A regra casa por palavra da chave, separada por camelCase, <code>_</code>{' '}
                ou <code>-</code> e sem acento: <code>dataNascimento</code> tem a palavra nascimento, <code>candidata</code> não tem a palavra data.
                Números continuam números. Quando a regra automática não serve, a aba{' '}
                <strong>Tipagem &amp; Overrides</strong> fixa o gerador do campo.
              </p>
              <h3 className="lp-h3">Geradores que dá para fixar</h3>
              <ul className="lp-presets">
                {PRESETS.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
            <div className="lp-table-wrap">
              <table className="lp-rules">
                <caption className="visually-hidden">Regras automáticas do gerador, com valores gerados pelo MockForge</caption>
                <thead>
                  <tr>
                    <th scope="col">Palavra da chave</th>
                    <th scope="col">Sai</th>
                    <th scope="col">Exemplo</th>
                  </tr>
                </thead>
                <tbody>
                  {REGRAS.map((r) => (
                    <tr key={r.chave}>
                      <th scope="row">
                        <code>{r.chave}</code>
                      </th>
                      <td>{r.regra}</td>
                      <td>
                        <code className="lp-val">{r.exemplo}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="lp-section lp-section-band" aria-labelledby="lp-modos-title">
          <div className="lp-container lp-modos">
            <div>
              <h2 id="lp-modos-title" className="lp-h2">
                Três modos por rota
              </h2>
              <dl className="lp-modes">
                <div>
                  <dt>Dynamic Faker</dt>
                  <dd>Dados novos a cada requisição, como nas respostas do topo.</dd>
                </div>
                <div>
                  <dt>Stateful SQLite</dt>
                  <dd>
                    <code>POST</code> grava, <code>GET</code> lista e busca, <code>PUT</code>, <code>PATCH</code> e <code>DELETE</code> mudam o
                    registro. Coleção vazia nasce com 5 itens gerados; rotas aninhadas guardam os registros separados por pai.
                  </dd>
                </div>
                <div>
                  <dt>Estático</dt>
                  <dd>Devolve o JSON fixo que você configurar.</dd>
                </div>
              </dl>
            </div>
            <Transcript />
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-painel-title">
          <div className="lp-container">
            <h2 id="lp-painel-title" className="lp-h2 lp-h2-narrow">
              Configure, teste e quebre a rota no painel
            </h2>
            <PanelTour />
          </div>
        </section>

        <section className="lp-section lp-section-tight" aria-labelledby="lp-mais-title">
          <div className="lp-container lp-mais">
            <h2 id="lp-mais-title" className="lp-h2">
              O que mais vem junto
            </h2>
            <dl className="lp-facts">
              <Fact title="Histórico de versões">Cada mock salvo guarda as versões anteriores, e dá para restaurar uma delas.</Fact>
              <Fact title="OpenAPI">
                Especificação OpenAPI 3.0.3 de cada workspace, gerada a partir dos mocks.
              </Fact>
              <Fact title="Exportar e importar">Os mocks de um workspace num arquivo JSON, para levar a outra instância ou time.</Fact>
              <Fact title="Workspaces com chave de API">
                Com chave, a rota exige <code>X-Api-Key</code> ou <code>Authorization: Bearer</code>.
              </Fact>
              <Fact title="Parâmetros e query">
                <code>/clientes/:id</code> e mocks diferentes por query, como <code>/clientes?status=ativo</code>.
              </Fact>
              <Fact title="Headers da resposta">
                Headers próprios por mock, como <code>X-Total-Count</code>.
              </Fact>
              <Fact title="Banco">
                SQLite embutido por padrão; Postgres com <code>DATABASE_URL</code>.
              </Fact>
              <Fact title="Acesso">Usuários com senha e, se quiser, login por SSO (OIDC).</Fact>
            </dl>
          </div>
        </section>

        <section id="rodar" className="lp-section lp-section-band lp-rodar" aria-labelledby="lp-rodar-title" tabIndex={-1}>
          <div className="lp-container lp-rodar-grid">
            <div>
              <h2 id="lp-rodar-title" className="lp-h2">
                Suba o seu com Docker
              </h2>
              <CopyBlock text={DOCKER_RUN} label="o comando docker run" />
              <details className="lp-details">
                <summary className="lp-press-dim">
                  <span className="lp-chevron" aria-hidden="true" /> Prefere Docker Compose?
                </summary>
                <CopyBlock text={DOCKER_COMPOSE} label="o docker-compose.yml" lines />
              </details>
            </div>
            <div className="lp-first">
              <h3 className="lp-h3">Primeiro acesso</h3>
              <ol className="lp-steps lp-seq lp-seq-steps" ref={stepsRef} data-run={stepsRun}>
                <li className="lp-line" style={vars({ '--i': 0 })}>
                  Abra <code>http://localhost:3001</code>.
                </li>
                <li className="lp-line" style={vars({ '--i': 1 })}>
                  Entre com o e-mail de <code>ADMIN_EMAIL</code> e a senha de <code>ADMIN_PASSWORD</code> (mínimo 8 caracteres).
                </li>
                <li className="lp-line" style={vars({ '--i': 2 })}>
                  Sem <code>ADMIN_PASSWORD</code>, o MockForge gera uma senha e a mostra uma única vez em <code>docker logs mockforge</code>.
                </li>
              </ol>
              <div className="lp-actions">
                <a className="lp-btn lp-btn-ghost lp-press" href={REPO_URL} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} aria-hidden="true" /> Código no GitHub <span className="visually-hidden">(abre em nova aba)</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container lp-footer-row">
          <span>MockForge, código aberto sob a licença MIT.</span>
          <span className="lp-footer-links">
            <a className="lp-link lp-press" href={`${REPO_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
              Licença
            </a>
            <a className="lp-link lp-press" href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a className="lp-link lp-press" href={LOGIN_HASH}>
              Entrar
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="lp-fact">
      <dt>{title}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Transcrição do mock stateful: cada comando se digita e a resposta dele aparece em seguida, um passo depois do outro. */
function Transcript() {
  const [ref, run] = useRunOnView<HTMLElement>();
  // Caracteres digitados antes de cada passo: é o que atrasa o passo seguinte.
  const antes = STATEFUL.map((_, k) => STATEFUL.slice(0, k).reduce((soma, s) => soma + s.comando.length + 2, 0));

  return (
    <figure className="lp-terminal lp-seq" ref={ref} data-run={run}>
      <figcaption className="lp-terminal-head">
        Mock stateful <code>/api/v1/usuarios</code>, chamadas em sequência
      </figcaption>
      <ol className="lp-transcript">
        {STATEFUL.map((step, k) => (
          <li
            key={step.comando}
            style={vars({
              '--lp-seq-start': delay({ chars: antes[k], pauses: k }),
              '--lp-out-start': delay({ chars: antes[k] + step.comando.length + 2, pauses: k, gaps: 1 })
            })}
          >
            <pre className="lp-cmd">
              <span aria-hidden="true" className="lp-tk" style={vars({ '--at': 0 })}>
                ${' '}
              </span>
              <Typed text={step.comando} />
            </pre>
            <pre className="lp-out lp-line" style={vars({ '--i': 0 })}>
              <span className={step.status < 300 ? 'lp-status lp-ok' : 'lp-status lp-err'}>{step.status}</span> {step.corpo}
            </pre>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/**
 * Bloco de comando com botão de copiar (o rótulo vira "Copiado" por 2 s; leitores de tela ouvem o resultado). O comando
 * se digita quando o bloco entra na tela; com `lines` (arquivo, não comando) as linhas entram em sequência. O botão
 * copia sempre o texto inteiro.
 */
function CopyBlock({ text, label, lines }: { text: string; label: string; lines?: boolean }) {
  const [ref, run] = useRunOnView<HTMLDivElement>();
  const [state, setState] = useState<'idle' | 'ok' | 'erro'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(text);
    setState(ok ? 'ok' : 'erro');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  };

  return (
    <div className="lp-copy lp-seq" ref={ref} data-run={run}>
      <pre className="lp-copy-code">
        <code>{lines ? <Lines text={text} /> : <Typed text={text} />}</code>
      </pre>
      <button type="button" className="lp-btn lp-btn-primary lp-press lp-copy-btn" onClick={copy} aria-label={`Copiar ${label}`}>
        <span className="lp-swap" data-state={state}>
          <Copy size={16} aria-hidden="true" className="lp-swap-a" />
          <Check size={16} aria-hidden="true" className="lp-swap-b" />
        </span>
        <span>{state === 'ok' ? 'Copiado' : state === 'erro' ? 'Não copiou' : 'Copiar'}</span>
      </button>
      <span className="visually-hidden" role="status">
        {state === 'ok' ? 'Comando copiado.' : state === 'erro' ? 'Não foi possível copiar. Selecione o texto e copie.' : ''}
      </span>
    </div>
  );
}

type Json = Record<string, string | number | boolean>;

/** Linhas de um objeto JSON com cores do editor do painel (Monaco, tema vs-dark). */
function JsonLines({
  data,
  active,
  onHover,
  keyed,
  mark
}: {
  data: Json;
  active: string | null;
  onHover: (k: string | null) => void;
  keyed?: number;
  /** Chaves que ganham um realce passageiro quando a linha chega (o que a legenda comenta). */
  mark?: string[];
}) {
  const entries = Object.entries(data);
  return (
    <code className="lp-json" onMouseLeave={() => onHover(null)}>
      <span className="lp-json-line lp-line" style={vars({ '--i': 0 })}>
        {'{'}
      </span>
      {entries.map(([k, v], i) => (
        <span
          key={k}
          className={`lp-json-line lp-line ${active === k ? 'is-active' : ''} ${mark?.includes(k) ? 'lp-mark' : ''}`}
          style={vars({ '--i': i + 1 })}
          onMouseEnter={() => onHover(k)}
        >
          {'  '}
          <span className="lp-j-key">"{k}"</span>: <JsonValue value={v} keyed={keyed} />
          {i < entries.length - 1 ? ',' : ''}
        </span>
      ))}
      <span className="lp-json-line lp-line" style={vars({ '--i': entries.length + 1 })}>
        {'}'}
      </span>
    </code>
  );
}

function JsonValue({ value, keyed }: { value: string | number | boolean; keyed?: number }) {
  const cls = typeof value === 'string' ? 'lp-j-str' : typeof value === 'number' ? 'lp-j-num' : 'lp-j-bool';
  const text = typeof value === 'string' ? `"${value}"` : String(value);
  // Na resposta, a chave muda a cada chamada: o valor novo entra com uma transição curta.
  return (
    <span key={keyed} className={`${cls} ${keyed !== undefined ? 'lp-j-new' : ''}`}>
      {text}
    </span>
  );
}

/** Chaves que a legenda do exemplo comenta: ganham o realce quando a resposta chega. */
const CHAVES_CONFERIDAS = ['cpf', 'cnpj'];

/**
 * O que entra (modelo) e o que sai (respostas reais gravadas), lado a lado, com a mesma chave destacada nos dois.
 * Ao entrar na tela: as linhas do modelo entram, o curl se digita e só então a resposta aparece.
 */
function HeroExample() {
  const [idx, setIdx] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const resposta = RESPOSTAS[idx];
  const [ref, run] = useRunOnView<HTMLElement>();
  const linhasModelo = Object.keys(MODELO).length + 2;
  const curl = `curl localhost:3001${CLIENTES_PATH}`;
  const curlStart = delay({ lines: linhasModelo, gaps: 1 });
  const respostaStart = delay({ lines: linhasModelo, gaps: 2, chars: curl.length + 2 });

  return (
    <figure className="lp-example lp-seq" aria-labelledby="lp-example-cap" ref={ref} data-run={run}>
      <div className="lp-example-call">
        <pre className="lp-example-curl" style={vars({ '--lp-seq-start': curlStart })}>
          <span aria-hidden="true" className="lp-tk" style={vars({ '--at': 0 })}>
            ${' '}
          </span>
          <Typed text={curl} />
        </pre>
        <button type="button" className="lp-btn lp-btn-ghost lp-btn-sm lp-press" onClick={() => setIdx((i) => (i + 1) % RESPOSTAS.length)}>
          <RotateCcw size={14} aria-hidden="true" /> Chamar de novo
        </button>
      </div>
      <div className="lp-example-panes">
        <div className="lp-pane">
          <div className="lp-pane-head">Modelo JSON (o que você cola)</div>
          <pre className="lp-pane-body">
            <JsonLines data={MODELO} active={active} onHover={setActive} />
          </pre>
        </div>
        <div className="lp-pane lp-pane-out" style={vars({ '--lp-seq-start': respostaStart })}>
          <div className="lp-pane-head">
            <span>
              Resposta <span className="lp-status lp-ok">200</span>
            </span>
            <span aria-live="polite">
              chamada {idx + 1} de {RESPOSTAS.length}
            </span>
          </div>
          <pre className="lp-pane-body">
            <JsonLines data={resposta} active={active} onHover={setActive} keyed={idx} mark={CHAVES_CONFERIDAS} />
          </pre>
        </div>
      </div>
      <figcaption id="lp-example-cap" className="lp-example-cap">
        Respostas reais de três chamadas seguidas a esta rota. Os CPFs e CNPJs passam na conferência do dígito verificador.
      </figcaption>
    </figure>
  );
}

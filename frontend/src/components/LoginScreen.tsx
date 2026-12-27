import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Layers, Server } from 'lucide-react';
import { hashParams, LINK_PARAMS, linkToken } from '../lib/landing';

/** Tela de carregamento enquanto o painel verifica se já existe uma sessão. */
export function LoadingScreen() {
  return (
    <div className="login-page login-page-loading" role="status">
      Carregando o painel...
    </div>
  );
}

/** Motivos com que o SSO devolve para o painel (/?sso_erro=...). */
const SSO_ERRORS: Record<string, string> = {
  sso: 'Não foi possível entrar pelo SSO. Tente de novo.',
  'sem-permissao': 'Sua conta do SSO não tem acesso ao MockForge.',
  email: 'O SSO não confirmou o seu e-mail. Verifique o e-mail na sua conta do SSO.',
  'sem-conta': 'Não há usuário do MockForge com o e-mail da sua conta do SSO. Peça a um administrador para criar.',
  'outra-conta': 'O e-mail da sua conta do SSO já pertence a um usuário do MockForge vinculado a outra conta do SSO.',
  'conta-nao-confirmada': 'Já existe um usuário do MockForge com este e-mail, sem o e-mail confirmado. Entre com a senha dele e vincule o SSO em Ajustes & Conta, ou fale com um administrador.',
  'conta-desativada': 'Esta conta foi desativada. Fale com um administrador.',
};

/** O que a instância oferece a quem ainda não entrou (GET /_admin/auth/config). */
interface AuthConfig {
  sso: { enabled: boolean; only: boolean };
  signup: boolean;
  passwordReset: boolean;
}

type View = 'login' | 'signup' | 'forgot' | 'confirm' | 'reset';

/** O link do e-mail, conferido com o servidor ao abrir a tela (sem gastá-lo): só o link que vale mostra o formulário. */
type LinkState = 'checking' | 'valid' | 'invalid' | 'unknown';

const ENTRY_PARAMS = ['sso_erro', ...LINK_PARAMS];

/**
 * Parâmetros da barra de endereço que abrem a tela certa: volta do SSO (query string) e links dos e-mails (fragmento;
 * os links antigos, na query string).
 */
function readParams(): { view: View; token: string; error: string } {
  const motivo = new URLSearchParams(window.location.search).get('sso_erro');
  const confirmar = linkToken('confirmar');
  const redefinir = linkToken('redefinir');
  return {
    view: confirmar ? 'confirm' : redefinir ? 'reset' : 'login',
    token: confirmar ?? redefinir ?? '',
    error: motivo ? (SSO_ERRORS[motivo] ?? SSO_ERRORS.sso) : ''
  };
}

/** Depois de lidos, saem da barra de endereço: o token do link não fica à vista nem no histórico. */
function clearParams() {
  const params = new URLSearchParams(window.location.search);
  const inHash = LINK_PARAMS.some((key) => hashParams().has(key));
  if (!inHash && !ENTRY_PARAMS.some((key) => params.has(key))) return;
  ENTRY_PARAMS.forEach((key) => params.delete(key));
  const rest = params.toString();
  // O fragmento que era o link do e-mail sai inteiro; uma âncora comum (#entrar) fica.
  window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + (inHash ? '' : window.location.hash));
}

async function postJson(
  url: string,
  body: unknown
): Promise<{ ok: boolean; status: number; data: { error?: string; message?: string; email?: string; valid?: boolean } }> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

interface FieldProps {
  id: string;
  label: string;
  type: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder?: string;
  minLength?: number;
}

function Field({ id, label, type, value, onChange, autoComplete, placeholder, minLength }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="login-label">
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={type}
        autoComplete={autoComplete}
        required
        minLength={minLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="login-input"
      />
    </div>
  );
}

/** Tela de login, cadastro e redefinição de senha. Os estilos ficam em classes `.login-*` no index.css (#21). */
export function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [initial] = useState(readParams);
  const [view, setView] = useState<View>(initial.view);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(initial.error);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState<AuthConfig>({ sso: { enabled: false, only: false }, signup: false, passwordReset: false });
  const { sso } = config;
  const [link, setLink] = useState<LinkState>('checking');

  const checkLink = useCallback(async () => {
    if (initial.view !== 'confirm' && initial.view !== 'reset') return;
    setLink('checking');
    try {
      const { ok, status, data } = await postJson('/_admin/auth/link/check', { kind: initial.view, token: initial.token });
      // 400: o token nem tem formato de link. Outras falhas (limite de requisições, servidor fora) não dizem nada do link.
      setLink(ok ? (data.valid ? 'valid' : 'invalid') : status === 400 ? 'invalid' : 'unknown');
    } catch {
      setLink('unknown');
    }
  }, [initial]);

  useEffect(() => {
    clearParams();
    void checkLink();
    fetch('/_admin/auth/config', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => c && setConfig(c))
      .catch(() => undefined); // sem resposta: fica só a senha
  }, [checkLink]);

  const go = (next: View) => {
    setView(next);
    setError('');
    setNotice('');
    setPassword('');
    setConfirmation('');
  };

  /** Envio de um formulário: um de cada vez, com o erro mostrado na tela. */
  const submit = (action: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const samePassword = () => {
    if (password !== confirmation) throw new Error('A confirmação não confere com a senha.');
  };

  const handleLogin = submit(() => onLogin(email, password));

  const handleSignup = submit(async () => {
    const { ok, data } = await postJson('/_admin/auth/signup', { email });
    if (!ok) throw new Error(data.error || 'Não foi possível pedir o cadastro.');
    setNotice(data.message || 'Enviamos um link para o seu e-mail.');
  });

  const handleForgot = submit(async () => {
    const { ok, data } = await postJson('/_admin/auth/forgot-password', { email });
    if (!ok) throw new Error(data.error || 'Não foi possível pedir a redefinição.');
    setNotice(data.message || 'Enviamos um link para o seu e-mail.');
  });

  const handleConfirm = submit(async () => {
    samePassword();
    const { ok, data } = await postJson('/_admin/auth/confirm', { token: initial.token, name, password });
    if (!ok) throw new Error(data.error || 'Não foi possível criar a conta.');
    go('login');
    if (data.email) setEmail(data.email);
    setNotice(data.message || 'Conta criada. Entre com o seu e-mail e a sua senha.');
  });

  const handleReset = submit(async () => {
    samePassword();
    const { ok, data } = await postJson('/_admin/auth/reset-password', { token: initial.token, newPassword: password });
    if (!ok) throw new Error(data.error || 'Não foi possível redefinir a senha.');
    go('login');
    setNotice(data.message || 'Senha redefinida. Entre com a senha nova.');
  });

  const messages = (
    <>
      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="login-notice" role="status">
          {notice}
        </div>
      )}
    </>
  );

  const backToLogin = (
    <button type="button" className="login-link" onClick={() => go('login')}>
      Voltar para o login
    </button>
  );

  const newPasswordFields = (
    <>
      <Field id="login-new-password" label="Senha" type="password" value={password} onChange={setPassword} autoComplete="new-password" placeholder="Mínimo de 8 caracteres" minLength={8} />
      <Field id="login-new-password-confirm" label="Repita a senha" type="password" value={confirmation} onChange={setConfirmation} autoComplete="new-password" minLength={8} />
    </>
  );

  let content: ReactNode;
  if (view === 'signup') {
    content = (
      <form onSubmit={handleSignup} className="login-form">
        <p className="login-hint">Informe o seu e-mail. Enviamos um link para você confirmar o endereço e escolher o nome e a senha.</p>
        {messages}
        <Field id="login-email" label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="email" placeholder="voce@empresa.com" />
        <button type="submit" disabled={busy} aria-busy={busy} className="login-submit">
          {busy ? 'Enviando...' : notice ? 'Enviar o link de novo' : 'Enviar link de cadastro'}
        </button>
        {backToLogin}
      </form>
    );
  } else if (view === 'forgot') {
    content = (
      <form onSubmit={handleForgot} className="login-form">
        <p className="login-hint">Informe o e-mail da conta. Enviamos um link para escolher uma senha nova.</p>
        {messages}
        <Field id="login-email" label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="email" placeholder="voce@empresa.com" />
        <button type="submit" disabled={busy} aria-busy={busy} className="login-submit">
          {busy ? 'Enviando...' : 'Enviar link de redefinição'}
        </button>
        {backToLogin}
      </form>
    );
  } else if ((view === 'confirm' || view === 'reset') && link !== 'valid') {
    const isConfirm = view === 'confirm';
    const canAskAgain = isConfirm ? config.signup : config.passwordReset;
    if (link === 'checking') {
      content = (
        <div className="login-form">
          <p className="login-hint" role="status">
            Conferindo o link...
          </p>
        </div>
      );
    } else if (link === 'invalid') {
      content = (
        <div className="login-form">
          <div className="login-error" role="alert">
            {isConfirm
              ? 'Este link de cadastro é inválido, já foi usado ou venceu.'
              : 'Este link de redefinição de senha é inválido, já foi usado ou venceu.'}
          </div>
          {canAskAgain && (
            <button type="button" className="login-submit" onClick={() => go(isConfirm ? 'signup' : 'forgot')}>
              {isConfirm ? 'Pedir outro link de cadastro' : 'Pedir outro link de redefinição'}
            </button>
          )}
          {backToLogin}
        </div>
      );
    } else {
      content = (
        <div className="login-form">
          <div className="login-error" role="alert">
            Não foi possível conferir o link agora. Tente de novo em instantes.
          </div>
          <button type="button" className="login-submit" onClick={() => void checkLink()}>
            Tentar de novo
          </button>
          {backToLogin}
        </div>
      );
    }
  } else if (view === 'confirm') {
    content = (
      <form onSubmit={handleConfirm} className="login-form">
        <p className="login-hint">Link conferido. Escolha o seu nome e a sua senha para criar a conta.</p>
        {messages}
        <Field id="login-name" label="Nome" type="text" value={name} onChange={setName} autoComplete="name" placeholder="Como você quer aparecer" />
        {newPasswordFields}
        <button type="submit" disabled={busy} aria-busy={busy} className="login-submit">
          {busy ? 'Criando...' : 'Criar conta'}
        </button>
        {backToLogin}
      </form>
    );
  } else if (view === 'reset') {
    content = (
      <form onSubmit={handleReset} className="login-form">
        <p className="login-hint">Link conferido. Escolha a senha nova da sua conta.</p>
        {messages}
        {newPasswordFields}
        <button type="submit" disabled={busy} aria-busy={busy} className="login-submit">
          {busy ? 'Salvando...' : 'Salvar senha nova'}
        </button>
        {backToLogin}
      </form>
    );
  } else {
    content = (
      <>
        {sso.enabled && (
          <div className="login-form">
            {sso.only && messages}
            {/* Link comum: o navegador segue os redirecionamentos até o SSO e volta. */}
            <a href="/_admin/auth/sso/start" className="login-submit">
              Entrar com GFTech SSO
            </a>
            {!sso.only && <div className="login-separator">ou com e-mail e senha</div>}
          </div>
        )}
        {!sso.only && (
          <form onSubmit={handleLogin} className="login-form">
            {messages}
            <Field id="login-email" label="E-mail" type="email" value={email} onChange={setEmail} autoComplete="username" placeholder="voce@empresa.com" />
            <Field id="login-password" label="Senha" type="password" value={password} onChange={setPassword} autoComplete="current-password" placeholder="••••••••" />
            <button type="submit" disabled={busy} aria-busy={busy} className={sso.enabled ? 'login-submit login-submit-secondary' : 'login-submit'}>
              <Server size={18} /> {busy ? 'Entrando...' : 'Entrar no Painel'}
            </button>
            {(config.signup || config.passwordReset) && (
              <div className="login-links">
                {config.signup && (
                  <button type="button" className="login-link" onClick={() => go('signup')}>
                    Criar conta
                  </button>
                )}
                {config.passwordReset && (
                  <button type="button" className="login-link" onClick={() => go('forgot')}>
                    Esqueci minha senha
                  </button>
                )}
              </div>
            )}
            {!config.signup && (
              <p className="login-hint">
                Primeiro acesso: o administrador é o de <code>ADMIN_EMAIL</code>, e a senha dele aparece no log do servidor (ou é a definida em{' '}
                <code>ADMIN_PASSWORD</code>).
              </p>
            )}
          </form>
        )}
      </>
    );
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-brand-icon">
            <Layers size={24} />
          </div>
          <h1 className="login-brand-name">MockForge</h1>
        </div>
        {content}
      </div>
    </div>
  );
}

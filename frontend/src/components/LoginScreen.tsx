import { useEffect, useState, type FormEvent } from 'react';
import { Layers, Server } from 'lucide-react';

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
};

/** Tela de login. Os estilos ficam em classes `.login-*` no index.css (#21). */
export function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [sso, setSso] = useState<{ enabled: boolean; only: boolean }>({ enabled: false, only: false });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const motivo = params.get('sso_erro');
    if (motivo) {
      setError(SSO_ERRORS[motivo] ?? SSO_ERRORS.sso);
      params.delete('sso_erro');
      const rest = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
    }
    fetch('/_admin/auth/sso', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setSso(s))
      .catch(() => undefined); // sem resposta: fica só a senha
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setError('');
    setIsLoggingIn(true);
    try {
      await onLogin(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro no login');
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-brand-icon">
            <Layers size={24} />
          </div>
          <h1 className="login-brand-name">MockForge</h1>
        </div>
        {sso.enabled && (
          <div className="login-form">
            {sso.only && error && (
              <div className="login-error" role="alert">
                {error}
              </div>
            )}
            {/* Link comum: o navegador segue os redirecionamentos até o SSO e volta. */}
            <a href="/_admin/auth/sso/start" className="login-submit">
              Entrar com GFTech SSO
            </a>
            {!sso.only && <div className="login-separator">ou com e-mail e senha</div>}
          </div>
        )}
        {!sso.only && (
          <form onSubmit={handleSubmit} className="login-form">
            {error && (
              <div className="login-error" role="alert">
                {error}
              </div>
            )}
            <div>
              <label htmlFor="login-email" className="login-label">
                E-mail
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@mockforge.com"
                className="login-input"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="login-label">
                Senha
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="login-input"
              />
            </div>
            <button type="submit" disabled={isLoggingIn} aria-busy={isLoggingIn} className={sso.enabled ? 'login-submit login-submit-secondary' : 'login-submit'}>
              <Server size={18} /> {isLoggingIn ? 'Entrando...' : 'Entrar no Painel'}
            </button>
            <p className="login-hint">
              Primeiro acesso: a senha do administrador aparece no log do servidor (ou é a definida em <code>ADMIN_PASSWORD</code>).
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

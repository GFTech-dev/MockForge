import { useState, type FormEvent } from 'react';
import { Layers, Server } from 'lucide-react';

/** Tela de carregamento enquanto o painel verifica se já existe uma sessão. */
export function LoadingScreen() {
  return (
    <div className="login-page login-page-loading" role="status">
      Carregando o painel...
    </div>
  );
}

/** Tela de login. Os estilos ficam em classes `.login-*` no index.css (#21). */
export function LoginScreen({ onLogin }: { onLogin: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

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
          <button type="submit" disabled={isLoggingIn} aria-busy={isLoggingIn} className="login-submit">
            <Server size={18} /> {isLoggingIn ? 'Entrando...' : 'Entrar no Painel'}
          </button>
          <p className="login-hint">
            Primeiro acesso: a senha do administrador aparece no log do servidor (ou é a definida em <code>ADMIN_PASSWORD</code>).
          </p>
        </form>
      </div>
    </div>
  );
}

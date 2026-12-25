import type { Db } from './database';

/**
 * Esquema do cadastro público, igual nos dois drivers (o do Postgres põe as aspas nos nomes em camelCase).
 *
 * Colunas novas (criadas por cada driver, porque a sintaxe difere):
 * - users.emailVerified: o endereço foi confirmado (pelo link do e-mail, pelo SSO ou por quem opera a instância).
 * - users.ssoSub: identificador (`sub`) do usuário no SSO; a entrada pelo SSO casa primeiro por ele.
 * - users.disabledAt: conta desativada pelo administrador (não entra e os mocks dela saem do ar).
 * - users.selfSignup: 1 = a conta foi criada pela própria pessoa (cadastro por e-mail ou primeira entrada pelo SSO),
 *   e não por quem opera a instância. As cotas e o endereço fora da raiz acompanham essas contas mesmo que o
 *   cadastro seja desligado depois.
 * - workspaces.rootPaths: 1 = os mocks do workspace respondem na raiz do host; 0 = só em /w/<id do workspace>/...
 *
 * Tabelas novas:
 * - auth_tokens: links de confirmação de cadastro e de redefinição de senha (só o hash do token é guardado). O
 *   pedido de cadastro guarda só o e-mail: o usuário passa a existir na confirmação, que é quando a pessoa que abriu
 *   o link escolhe o nome e a senha. Quem pede o cadastro com o e-mail de outra pessoa não define nada da conta.
 * - email_log: um registro por e-mail enviado, para o limite por destinatário e o teto por hora (vale para todas as
 *   réplicas).
 *
 * Tudo aqui só acrescenta. Para desfazer à mão: DROP TABLE auth_tokens, email_log; DROP INDEX idx_users_sso_sub;
 * ALTER TABLE users DROP COLUMN emailVerified, ssoSub, disabledAt, selfSignup; ALTER TABLE workspaces DROP COLUMN
 * rootPaths.
 * (As contas que só entram pelo SSO ficam com a senha vazia e deixam de ter como entrar.)
 */
export const ACCOUNT_TABLES = `
  CREATE TABLE IF NOT EXISTS auth_tokens (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    email TEXT NOT NULL,
    userId TEXT,
    tokenHash TEXT NOT NULL UNIQUE,
    expiresAt TEXT NOT NULL,
    usedAt TEXT,
    createdAt TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS email_log (
    id TEXT PRIMARY KEY,
    recipient TEXT NOT NULL,
    kind TEXT NOT NULL,
    sentAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_auth_tokens_email ON auth_tokens(email, kind);
  CREATE INDEX IF NOT EXISTS idx_email_log_sent ON email_log(sentAt);
  CREATE INDEX IF NOT EXISTS idx_email_log_recipient ON email_log(recipient, sentAt);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_sso_sub ON users(ssoSub);
  CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON workspaces(ownerId);
`;

/** E-mail que as versões anteriores davam ao primeiro administrador quando ADMIN_EMAIL não vinha definida. */
export const LEGACY_DEFAULT_ADMIN_EMAIL = 'admin@mockforge.com';

/**
 * Roda uma vez, na versão que cria as colunas, sobre o que já existia no banco:
 * - os usuários foram criados por quem opera a instância (não havia cadastro), então o e-mail conta como confirmado.
 *   A exceção é o antigo e-mail padrão do administrador: ninguém da instância controla esse endereço, e ele não pode
 *   servir para casar com uma conta do SSO nem para receber link de redefinição de senha;
 * - os workspaces continuam respondendo na raiz, como sempre responderam.
 */
export async function markExistingRows(db: Db, added: { users: boolean; workspaces: boolean }) {
  if (added.users) {
    await db.run('UPDATE users SET emailVerified = 1 WHERE lower(email) <> ?', [LEGACY_DEFAULT_ADMIN_EMAIL]);
  }
  if (added.workspaces) {
    await db.run('UPDATE workspaces SET rootPaths = 1');
  }
}

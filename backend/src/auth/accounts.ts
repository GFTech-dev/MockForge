import { createHash, randomBytes, randomUUID } from 'crypto';
import type { Db } from '../db/database';
import { SESSION_USER_COLUMNS, TOKEN_COLUMNS } from '../db/colunas';

/** Prefixo do endereço dos mocks de um workspace que não responde na raiz: /w/<id do workspace>/<caminho do mock>. */
export const WORKSPACE_PREFIX = '/w/';

export const mockBasePath = (ws: { id: string; rootPaths?: number | null }) => (ws.rootPaths ? '' : `${WORKSPACE_PREFIX}${ws.id}`);

/**
 * Colunas do workspace que o painel recebe (consulta com a tabela como `w`). Da chave de API saem só se ela existe
 * (hasApiKey) e o começo dela (apiKeyPrefix): o hash não sai do banco, e o valor inteiro não está guardado.
 */
export const WORKSPACE_COLUMNS =
  'w.id, w.name, w.description, w.ownerId, w.rootPaths, w.createdAt, w.updatedAt, w.apiKeyPrefix, ' +
  'CASE WHEN w.apiKeyHash IS NULL THEN 0 ELSE 1 END as hasApiKey';

/** Workspace como o painel recebe: com o prefixo do endereço dos mocks dele. */
export const workspaceView = <T extends { id: string; rootPaths?: number | null; hasApiKey?: unknown; apiKeyPrefix?: string | null }>(ws: T) => ({
  ...ws,
  hasApiKey: Boolean(ws.hasApiKey),
  apiKeyPrefix: ws.hasApiKey ? ws.apiKeyPrefix ?? '' : null,
  mockBasePath: mockBasePath(ws)
});

export async function workspacesOf(db: Db, userId: string) {
  const rows = await db.all(`
    SELECT ${WORKSPACE_COLUMNS}, wm.role as memberRole
    FROM workspaces w
    JOIN workspace_members wm ON w.id = wm.workspaceId
    WHERE wm.userId = ?
    ORDER BY w.createdAt ASC
  `, [userId]);
  return rows.map(workspaceView);
}

export interface NewAccount {
  name: string;
  email: string;
  /** Hash bcrypt, ou '' para a conta que só entra pelo SSO. */
  passwordHash: string;
  role: 'admin' | 'user';
  emailVerified: boolean;
  ssoSub?: string | null;
}

/**
 * Cria a conta de quem se cadastrou sozinho (por e-mail ou pela primeira entrada pelo SSO), já com o workspace dela
 * (ela é a dona e a única integrante): ninguém nasce dentro do workspace de outra pessoa. O workspace de uma conta
 * comum só responde em /w/<id>/...; o de um administrador responde na raiz.
 * Os cadastros pendentes do mesmo e-mail (links de confirmação ainda não usados) são descartados.
 */
export async function createAccount(db: Db, account: NewAccount) {
  const userId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.run(
      'INSERT INTO users (id, name, email, password, role, emailVerified, ssoSub, selfSignup) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      [userId, account.name, account.email, account.passwordHash, account.role, account.emailVerified ? 1 : 0, account.ssoSub ?? null]
    );
    await createOwnWorkspace(tx, userId, account.name, account.role === 'admin');
    await tx.run("DELETE FROM auth_tokens WHERE email = ? AND kind = 'confirm'", [account.email]);
  });
  return (await db.get(`SELECT ${SESSION_USER_COLUMNS} FROM users WHERE id = ?`, [userId]))!;
}

export async function createOwnWorkspace(tx: Db, userId: string, userName: string, rootPaths: boolean) {
  const wsId = randomUUID();
  const first = userName.trim().split(/\s+/)[0] || 'Novo';
  await tx.run('INSERT INTO workspaces (id, name, description, ownerId, rootPaths) VALUES (?, ?, ?, ?, ?)', [
    wsId, `Workspace de ${first}`.slice(0, 255), '', userId, rootPaths ? 1 : 0
  ]);
  await tx.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [randomUUID(), wsId, userId, 'owner']);
  return wsId;
}

/** Apaga um workspace com tudo o que é dele; devolve os ids dos mocks apagados (para limpar o cache de rotas). */
export async function deleteWorkspaceData(tx: Db, workspaceId: string): Promise<string[]> {
  const ofWorkspace = 'SELECT id FROM endpoints WHERE workspaceId = ?';
  const endpointIds = (await tx.all<{ id: string }>(ofWorkspace, [workspaceId])).map((e) => e.id);
  await tx.run(`DELETE FROM records WHERE endpointId IN (${ofWorkspace})`, [workspaceId]);
  await tx.run(`DELETE FROM endpoint_versions WHERE endpointId IN (${ofWorkspace})`, [workspaceId]);
  await tx.run(`DELETE FROM request_logs WHERE endpointId IN (${ofWorkspace})`, [workspaceId]);
  await tx.run('DELETE FROM endpoints WHERE workspaceId = ?', [workspaceId]);
  await tx.run('DELETE FROM workspace_members WHERE workspaceId = ?', [workspaceId]);
  await tx.run('DELETE FROM workspaces WHERE id = ?', [workspaceId]);
  return endpointIds;
}

// ---------- Links de uso único (confirmação de cadastro, redefinição de senha) ----------

export type TokenKind = 'confirm' | 'reset';

export const TOKEN_TTL_MS: Record<TokenKind, number> = { confirm: 24 * 3_600_000, reset: 3_600_000 };

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Grava um link novo (só o hash) e devolve o token, que só existe no e-mail. */
export async function issueToken(
  db: Db,
  kind: TokenKind,
  data: { email: string; userId?: string | null },
  now = Date.now()
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.run('DELETE FROM auth_tokens WHERE expiresAt < ?', [new Date(now - 24 * 3_600_000).toISOString()]);
  // Um link válido por vez: o pedido novo invalida os anteriores do mesmo tipo para o mesmo e-mail.
  await db.run('DELETE FROM auth_tokens WHERE email = ? AND kind = ?', [data.email, kind]);
  await db.run('INSERT INTO auth_tokens (id, kind, email, userId, tokenHash, expiresAt) VALUES (?, ?, ?, ?, ?, ?)', [
    randomUUID(), kind, data.email, data.userId ?? null, hashToken(token), new Date(now + TOKEN_TTL_MS[kind]).toISOString()
  ]);
  return token;
}

export interface TokenRow {
  id: string;
  kind: TokenKind;
  email: string;
  userId: string | null;
  expiresAt: string;
  usedAt: string | null;
}

/**
 * Confere o link sem gastá-lo (a tela do painel pergunta antes de mostrar o formulário): devolve a linha quando o
 * token existe, é do tipo pedido, não venceu e ainda não foi usado; null nos outros casos.
 */
export async function peekToken(db: Db, kind: TokenKind, token: string, now = Date.now()): Promise<TokenRow | null> {
  const row = await db.get<TokenRow>(
    `SELECT ${TOKEN_COLUMNS} FROM auth_tokens WHERE tokenHash = ? AND kind = ? AND usedAt IS NULL AND expiresAt > ?`,
    [hashToken(token), kind, new Date(now).toISOString()]
  );
  return row ?? null;
}

/**
 * Consome o link: marca como usado numa instrução só (duas requisições com o mesmo token: só uma passa) e devolve a
 * linha; null quando o token não existe, é de outro tipo, venceu ou já foi usado.
 */
export async function consumeToken(db: Db, kind: TokenKind, token: string, now = Date.now()): Promise<TokenRow | null> {
  const tokenHash = hashToken(token);
  const nowIso = new Date(now).toISOString();
  const result = await db.run(
    'UPDATE auth_tokens SET usedAt = ? WHERE tokenHash = ? AND kind = ? AND usedAt IS NULL AND expiresAt > ?',
    [nowIso, tokenHash, kind, nowIso]
  );
  if (result.changes !== 1) return null;
  return (await db.get<TokenRow>(`SELECT ${TOKEN_COLUMNS} FROM auth_tokens WHERE tokenHash = ?`, [tokenHash])) ?? null;
}

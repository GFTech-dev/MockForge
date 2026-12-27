import type { Db } from './db/database';

/**
 * Instância aberta ao público (SIGNUP_ENABLED=true): qualquer pessoa cria conta, pelo SSO ou por e-mail e senha.
 * Desligada (o padrão), só entra quem foi cadastrado por quem opera a instância.
 */
export const publicMode = () => process.env.SIGNUP_ENABLED === 'true';

/**
 * A conta é tratada como pública (com cotas, endereço dos mocks fora da raiz e sem pôr gente no workspace)?
 * Administrador nunca. As demais, enquanto a instância está aberta; e as que se cadastraram sozinhas (selfSignup),
 * sempre: desligar o cadastro, por exemplo no meio de um abuso, não solta as contas que já entraram por ele.
 * Numa instância que nunca abriu o cadastro nada disto vale, e tudo segue como antes.
 */
export const restrictedAccount = (account: { role?: string | null; selfSignup?: number | null }) =>
  account.role !== 'admin' && (publicMode() || Boolean(account.selfSignup));

function int(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

/**
 * Cotas das contas públicas (veja restrictedAccount). Valem para os workspaces de que elas são donas; os do
 * administrador não têm cota. Cada uma tem uma variável de ambiente; os padrões são conservadores.
 */
export interface Quotas {
  /** Workspaces que uma conta pode ter como dona. */
  workspacesPerUser: number;
  /** Mocks por workspace. */
  endpointsPerWorkspace: number;
  /** Tamanho, em caracteres, do modelo JSON e da resposta estática de um mock. */
  schemaChars: number;
  /** Registros guardados pelos mocks stateful, somados no workspace. */
  recordsPerWorkspace: number;
  /** Tamanho, em caracteres, de um registro stateful. */
  recordChars: number;
  /** Linhas de log guardadas por mock (as mais antigas são apagadas). */
  logsPerEndpoint: number;
  /** Latência artificial máxima efetiva (ms): o que passar disso é servido com este valor. */
  delayMs: number;
  /** Chamadas por minuto aos mocks de um workspace (por réplica). */
  mockRequestsPerMinute: number;
}

export function quotas(): Quotas {
  return {
    workspacesPerUser: int('QUOTA_WORKSPACES_PER_USER', 3),
    endpointsPerWorkspace: int('QUOTA_ENDPOINTS_PER_WORKSPACE', 30),
    schemaChars: int('QUOTA_SCHEMA_CHARS', 50_000),
    recordsPerWorkspace: int('QUOTA_RECORDS_PER_WORKSPACE', 1000),
    recordChars: int('QUOTA_RECORD_CHARS', 16_000),
    logsPerEndpoint: int('QUOTA_LOGS_PER_ENDPOINT', 1000),
    delayMs: int('QUOTA_DELAY_MS', 10_000),
    mockRequestsPerMinute: int('QUOTA_MOCK_REQUESTS_PER_MINUTE', 300)
  };
}

/**
 * Logs guardados por mock nos workspaces sem cota (os do administrador e os das contas criadas por ele). Sem um teto
 * a tabela request_logs cresce para sempre; este é folgado, e 0 desliga a poda desses workspaces.
 */
export const unrestrictedLogsPerEndpoint = () => int('LOGS_PER_ENDPOINT', 10_000);

/** Teto de e-mails enviados por hora pela instância inteira (a caixa de envio é compartilhada). */
export const emailMaxPerHour = () => int('EMAIL_MAX_PER_HOUR', 60);

/** O workspace está sujeito às cotas? Depende de quem é o dono (veja restrictedAccount). */
export async function workspaceLimited(db: Db, workspaceId: string): Promise<boolean> {
  const row = await db.get<{ role: string | null; selfSignup: number | null }>(
    'SELECT u.role as role, u.selfSignup as selfSignup FROM workspaces w LEFT JOIN users u ON u.id = w.ownerId WHERE w.id = ?',
    [workspaceId]
  );
  return restrictedAccount(row ?? {});
}

export async function accountRestricted(db: Db, userId: string): Promise<boolean> {
  const row = await db.get<{ role: string; selfSignup: number | null }>('SELECT role, selfSignup FROM users WHERE id = ?', [userId]);
  return restrictedAccount(row ?? {});
}

// ---------- Chamadas por minuto aos mocks de um workspace (em memória, por réplica) ----------

const windows = new Map<string, { start: number; count: number }>();
const WINDOW_MS = 60_000;
const MAX_WINDOWS = 20_000;

/** Conta uma chamada ao workspace; devolve false quando ele passou do limite deste minuto. */
export function allowMockRequest(workspaceId: string, max: number, now = Date.now()): boolean {
  let w = windows.get(workspaceId);
  if (!w || now - w.start >= WINDOW_MS) {
    if (!w && windows.size >= MAX_WINDOWS) {
      for (const [key, value] of windows) if (now - value.start >= WINDOW_MS) windows.delete(key);
    }
    w = { start: now, count: 0 };
    windows.set(workspaceId, w);
  }
  w.count++;
  return w.count <= max;
}

// ---------- Poda dos logs de um mock ----------

const sinceLastPrune = new Map<string, number>();
const PRUNE_EVERY = 50;

/** A cada 50 chamadas registradas de um mock, apaga as linhas de log além das `keep` mais novas. */
export async function pruneLogs(db: Db, endpointId: string, keep: number) {
  const n = (sinceLastPrune.get(endpointId) ?? 0) + 1;
  if (n < PRUNE_EVERY) {
    if (sinceLastPrune.size >= MAX_WINDOWS) sinceLastPrune.clear();
    sinceLastPrune.set(endpointId, n);
    return;
  }
  sinceLastPrune.delete(endpointId);
  await db.run(
    `DELETE FROM request_logs WHERE endpointId = ? AND id NOT IN (
       SELECT id FROM request_logs WHERE endpointId = ? ORDER BY timestamp DESC, id DESC LIMIT ?
     )`,
    [endpointId, endpointId, keep]
  );
}

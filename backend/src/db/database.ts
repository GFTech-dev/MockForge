import bcrypt from 'bcryptjs';
import path from 'path';
import { randomBytes, randomUUID } from 'crypto';
import { DEMO_ENDPOINTS } from './seed';

/**
 * Interface de dados do MockForge, com dois drivers:
 * - Postgres (db/postgres.ts), quando DATABASE_URL está definida;
 * - SQLite nativo do Node (db/sqlite.ts), no arquivo DB_PATH, quando não está.
 *
 * As rotas escrevem SQL num dialeto comum (placeholders `?`, colunas em camelCase, CURRENT_TIMESTAMP); o driver do
 * Postgres traduz. A mesma imagem roda nos dois: a troca de banco é só configuração, e o script importar-sqlite leva
 * os dados de um para o outro.
 */
export interface RunResult {
  changes: number;
}

export interface Db {
  readonly driver: 'sqlite' | 'postgres';
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  /** Executa fn numa transação (mesma conexão do começo ao fim); erro desfaz tudo. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function usesPostgres(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function resolveDbPath(): string {
  return process.env.DB_PATH || path.join(__dirname, '../../data/mockforge.db');
}

let dbInstance: Db | null = null;
let dbInit: Promise<Db> | null = null;

export async function getDb(): Promise<Db> {
  if (dbInstance) return dbInstance;
  if (!dbInit) dbInit = initDb();
  dbInstance = await dbInit;
  return dbInstance;
}

/** Fecha a conexão (fim dos testes, desligamento do servidor). */
export async function closeDb() {
  const current = dbInstance;
  dbInstance = null;
  dbInit = null;
  await current?.close();
}

async function initDb(): Promise<Db> {
  const db = usesPostgres()
    ? await (await import('./postgres')).openPostgres(process.env.DATABASE_URL!.trim())
    : (await import('./sqlite')).openSqlite(resolveDbPath());

  await db.transaction(async (tx) => {
    if (tx.driver === 'postgres') {
      // Várias réplicas sobem juntas: só uma cria as tabelas e o primeiro administrador por vez.
      await tx.exec('SELECT pg_advisory_xact_lock(7314001)');
    }
    const schema = tx.driver === 'postgres' ? await import('./postgres') : await import('./sqlite');
    await schema.createSchema(tx);
    await bootstrapFirstAdmin(tx);

    // Endpoints sem workspace (ex.: exemplos criados por versões antigas) ficavam invisíveis no painel:
    // passam a pertencer ao workspace mais antigo de um administrador (nunca ao de uma conta comum).
    const oldestWs = await tx.get<{ id: string }>(
      "SELECT w.id FROM workspaces w JOIN users u ON u.id = w.ownerId WHERE u.role = 'admin' ORDER BY w.createdAt ASC LIMIT 1"
    );
    if (oldestWs) {
      await tx.run('UPDATE endpoints SET workspaceId = ? WHERE workspaceId IS NULL', [oldestWs.id]);
    }
  });

  return db;
}

/**
 * Segredo do JWT guardado no banco, para quando JWT_SECRET não está definido no Postgres: o mesmo para todas as
 * réplicas e entre reinícios. (No SQLite continua no arquivo .jwt-secret ao lado do banco; veja config.ts.)
 */
export async function storedJwtSecret(): Promise<string> {
  const db = await getDb();
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [
    'jwt_secret', randomBytes(48).toString('hex')
  ]);
  return (await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', ['jwt_secret']))!.value;
}

/**
 * Primeiro boot (sem nenhum usuário): cria o administrador de ADMIN_EMAIL, o workspace principal e os mocks de exemplo.
 * A senha vem de ADMIN_PASSWORD; sem ela, é gerada aleatoriamente e exibida uma única vez no log.
 *
 * Sem ADMIN_EMAIL nenhum administrador é criado por e-mail: não existe mais endereço padrão (o antigo,
 * admin@mockforge.com, não pertence a quem opera a instância). O primeiro administrador entra então pelo SSO, com o
 * papel de administrador do projeto configurado.
 */
async function bootstrapFirstAdmin(db: Db) {
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM users'))!;
  if (count > 0) return;

  const emailFromEnv = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const emailValid = Boolean(emailFromEnv && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailFromEnv) && emailFromEnv.length <= 255);
  if (!emailValid) {
    console.warn(
      (emailFromEnv ? '⚠️  ADMIN_EMAIL não é um e-mail válido e foi ignorada. ' : '⚠️  ADMIN_EMAIL não definida. ') +
        'Nenhum administrador foi criado: defina ADMIN_EMAIL (e ADMIN_PASSWORD) e reinicie, ou entre pelo SSO com o papel de administrador.'
    );
    return;
  }

  const fromEnv = process.env.ADMIN_PASSWORD;
  const password = fromEnv && fromEnv.length >= 8 ? fromEnv : randomBytes(12).toString('base64url');
  if (fromEnv && fromEnv.length < 8) {
    console.warn('⚠️  ADMIN_PASSWORD tem menos de 8 caracteres e foi ignorada; uma senha aleatória foi gerada.');
  }

  const adminEmail = emailFromEnv!;
  const adminId = randomUUID();
  // emailVerified = 1: o endereço foi escolhido por quem opera a instância.
  await db.run('INSERT INTO users (id, name, email, password, role, emailVerified) VALUES (?, ?, ?, ?, ?, 1)', [
    adminId, 'Administrador', adminEmail, await bcrypt.hash(password, 10), 'admin'
  ]);

  const wsId = randomUUID();
  await db.run('INSERT INTO workspaces (id, name, description, ownerId, rootPaths) VALUES (?, ?, ?, ?, 1)', [
    wsId, 'Workspace Principal', 'Workspace padrão', adminId
  ]);
  await db.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [
    randomUUID(), wsId, adminId, 'owner'
  ]);

  const { count: endpointCount } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM endpoints'))!;
  if (endpointCount === 0) {
    for (const ep of DEMO_ENDPOINTS) {
      await db.run(`
        INSERT INTO endpoints (id, name, path, method, mode, statusCode, delayMs, errorRate, schema, workspaceId)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [randomUUID(), ep.name, ep.path, ep.method, ep.mode, ep.statusCode, ep.delayMs, ep.errorRate, JSON.stringify(ep.schema, null, 2), wsId]);
    }
  }

  if (fromEnv && fromEnv.length >= 8) {
    console.log(`🔐 Administrador criado: ${adminEmail} (senha definida em ADMIN_PASSWORD).`);
  } else {
    console.log([
      '',
      '==================================================================',
      '🔐 Administrador criado (primeiro boot)',
      `   E-mail: ${adminEmail}`,
      `   Senha:  ${password}`,
      '   Esta senha aparece só agora. Troque-a em Ajustes & Conta.',
      '   Para definir a senha você mesmo, use a variável ADMIN_PASSWORD.',
      '==================================================================',
      ''
    ].join('\n'));
  }
}

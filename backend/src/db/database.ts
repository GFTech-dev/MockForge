import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import path from 'path';
import fs from 'fs';
import { randomBytes, randomUUID } from 'crypto';
import { DEMO_ENDPOINTS } from './seed';

/**
 * Camada fina sobre o SQLite nativo do Node (node:sqlite), com a mesma interface assíncrona
 * (get/all/run/exec) que o restante do código já usava com o pacote `sqlite` + driver `sqlite3`.
 * Sem dependência nativa: nada a compilar no `npm install` nem na imagem Docker.
 */
export interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface Db {
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  close(): void;
}

function toSqlParams(params: unknown[] = []): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as SQLInputValue;
  });
}

function wrap(raw: DatabaseSync): Db {
  return {
    async get(sql, params) {
      return raw.prepare(sql).get(...toSqlParams(params)) as any;
    },
    async all(sql, params) {
      return raw.prepare(sql).all(...toSqlParams(params)) as any[];
    },
    async run(sql, params) {
      const r = raw.prepare(sql).run(...toSqlParams(params));
      return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
    },
    async exec(sql) {
      raw.exec(sql);
    },
    close() {
      raw.close();
    }
  };
}

export function resolveDbPath(): string {
  return process.env.DB_PATH || path.join(__dirname, '../../data/mockforge.db');
}

let dbInstance: Db | null = null;
let dbInit: Promise<Db> | null = null;

export async function getDb(): Promise<Db> {
  if (dbInstance) return dbInstance;
  if (!dbInit) dbInit = initDb(resolveDbPath());
  dbInstance = await dbInit;
  return dbInstance;
}

/** Usado pelos testes para começar de um banco limpo. */
export function closeDb() {
  dbInstance?.close();
  dbInstance = null;
  dbInit = null;
}

async function columnExists(db: Db, table: string, column: string): Promise<boolean> {
  const cols = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

async function addColumnIfMissing(db: Db, table: string, column: string, definition: string) {
  if (!(await columnExists(db, table, column))) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function initDb(dbPath: string): Promise<Db> {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = wrap(new DatabaseSync(dbPath));
  await db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');

  await db.exec(`
    CREATE TABLE IF NOT EXISTS endpoints (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'dynamic',
      statusCode INTEGER NOT NULL DEFAULT 200,
      delayMs INTEGER NOT NULL DEFAULT 0,
      errorRate INTEGER NOT NULL DEFAULT 0,
      schema TEXT NOT NULL,
      staticResponse TEXT,
      fieldOverrides TEXT,
      workspaceId TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      endpointId TEXT NOT NULL,
      recordId TEXT NOT NULL,
      data TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(endpointId) REFERENCES endpoints(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS request_logs (
      id TEXT PRIMARY KEY,
      endpointId TEXT,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      statusCode INTEGER NOT NULL,
      responseDelay INTEGER NOT NULL,
      isSimulatedError INTEGER DEFAULT 0,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      ownerId TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(ownerId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      id TEXT PRIMARY KEY,
      workspaceId TEXT NOT NULL,
      userId TEXT NOT NULL,
      role TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(workspaceId) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY(userId) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS endpoint_versions (
      id TEXT PRIMARY KEY,
      endpointId TEXT NOT NULL,
      version INTEGER NOT NULL,
      name TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      mode TEXT NOT NULL,
      statusCode INTEGER NOT NULL,
      delayMs INTEGER NOT NULL,
      errorRate INTEGER NOT NULL,
      schema TEXT NOT NULL,
      staticResponse TEXT,
      fieldOverrides TEXT,
      changedBy TEXT,
      changedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(endpointId) REFERENCES endpoints(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_endpoint_versions_endpointId ON endpoint_versions(endpointId);
    CREATE INDEX IF NOT EXISTS idx_request_logs_endpointId ON request_logs(endpointId);
  `);

  // --- Migrações incrementais (bancos criados por versões anteriores) ---
  await addColumnIfMissing(db, 'endpoints', 'fieldOverrides', 'TEXT');
  await addColumnIfMissing(db, 'endpoints', 'workspaceId', 'TEXT');
  await addColumnIfMissing(db, 'endpoints', 'responseHeaders', 'TEXT');
  await addColumnIfMissing(db, 'endpoint_versions', 'responseHeaders', 'TEXT');
  await addColumnIfMissing(db, 'workspaces', 'apiKey', 'TEXT');
  await addColumnIfMissing(db, 'records', 'scopeKey', "TEXT NOT NULL DEFAULT ''");
  await addColumnIfMissing(db, 'users', 'failedLoginAttempts', 'INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing(db, 'users', 'lockedUntil', 'TEXT');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_records_lookup ON records(endpointId, scopeKey, recordId)');

  await bootstrapFirstAdmin(db);

  // Endpoints sem workspace (ex.: exemplos criados por versões antigas) ficavam invisíveis no painel:
  // passam a pertencer ao workspace mais antigo.
  const oldestWs = await db.get<{ id: string }>('SELECT id FROM workspaces ORDER BY createdAt ASC LIMIT 1');
  if (oldestWs) {
    await db.run('UPDATE endpoints SET workspaceId = ? WHERE workspaceId IS NULL', [oldestWs.id]);
  }

  if (dbPath !== ':memory:') console.log('✅ SQLite inicializado em:', dbPath);
  return db;
}

/**
 * Primeiro boot (sem nenhum usuário): cria o administrador, o workspace principal e os mocks de exemplo.
 * A senha vem de ADMIN_PASSWORD; sem ela, é gerada aleatoriamente e exibida uma única vez no log.
 */
async function bootstrapFirstAdmin(db: Db) {
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM users'))!;
  if (count > 0) return;

  const fromEnv = process.env.ADMIN_PASSWORD;
  const password = fromEnv && fromEnv.length >= 8 ? fromEnv : randomBytes(12).toString('base64url');
  if (fromEnv && fromEnv.length < 8) {
    console.warn('⚠️  ADMIN_PASSWORD tem menos de 8 caracteres e foi ignorada; uma senha aleatória foi gerada.');
  }

  const adminEmail = 'admin@mockforge.com';
  const adminId = randomUUID();
  await db.run('INSERT INTO users (id, name, email, password, role) VALUES (?, ?, ?, ?, ?)', [
    adminId, 'Administrador', adminEmail, await bcrypt.hash(password, 10), 'admin'
  ]);

  const wsId = randomUUID();
  await db.run('INSERT INTO workspaces (id, name, description, ownerId) VALUES (?, ?, ?, ?)', [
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

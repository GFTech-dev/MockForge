import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import type { Db } from './database';
import { ACCOUNT_TABLES, markExistingRows } from './contas';
import { hashStoredApiKeys } from './chaves';

/**
 * Driver SQLite (node:sqlite, sem dependência nativa): um arquivo local, usado quando DATABASE_URL não está
 * definida. Mantém os bancos das instalações existentes funcionando como antes.
 */
function toSqlParams(params: unknown[] = []): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as SQLInputValue;
  });
}

function wrap(raw: DatabaseSync): Db {
  let inTransaction = false;
  const db: Db = {
    driver: 'sqlite',
    async get(sql, params) {
      return raw.prepare(sql).get(...toSqlParams(params)) as any;
    },
    async all(sql, params) {
      return raw.prepare(sql).all(...toSqlParams(params)) as any[];
    },
    async run(sql, params) {
      const r = raw.prepare(sql).run(...toSqlParams(params));
      return { changes: Number(r.changes) };
    },
    async exec(sql) {
      raw.exec(sql);
    },
    async transaction(fn) {
      if (inTransaction) return fn(db);
      raw.exec('BEGIN');
      inTransaction = true;
      try {
        const result = await fn(db);
        raw.exec('COMMIT');
        return result;
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      } finally {
        inTransaction = false;
      }
    },
    async close() {
      raw.close();
    }
  };
  return db;
}

export function openSqlite(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  if (dbPath !== ':memory:') console.log('✅ SQLite inicializado em:', dbPath);
  return wrap(raw);
}

async function columnExists(db: Db, table: string, column: string): Promise<boolean> {
  const cols = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

/** Devolve true quando a coluna foi criada agora (banco de uma versão anterior). */
async function addColumnIfMissing(db: Db, table: string, column: string, definition: string): Promise<boolean> {
  if (await columnExists(db, table, column)) return false;
  await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

export async function createSchema(db: Db) {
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

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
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
  await addColumnIfMissing(db, 'users', 'tokenVersion', 'INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing(db, 'users', 'failedLoginSince', 'TEXT');

  // Cadastro público (veja db/contas.ts): só colunas e tabelas novas; nada é apagado nem reescrito.
  const semConfirmacao = await addColumnIfMissing(db, 'users', 'emailVerified', 'INTEGER NOT NULL DEFAULT 0');
  await addColumnIfMissing(db, 'users', 'ssoSub', 'TEXT');
  await addColumnIfMissing(db, 'users', 'disabledAt', 'TEXT');
  await addColumnIfMissing(db, 'users', 'selfSignup', 'INTEGER NOT NULL DEFAULT 0');
  const semRaiz = await addColumnIfMissing(db, 'workspaces', 'rootPaths', 'INTEGER NOT NULL DEFAULT 0');
  await db.exec(ACCOUNT_TABLES);
  await markExistingRows(db, { users: semConfirmacao, workspaces: semRaiz });

  // Chave de API só como hash (veja db/chaves.ts); as que estavam em claro são convertidas e continuam valendo.
  await addColumnIfMissing(db, 'workspaces', 'apiKeyHash', 'TEXT');
  await addColumnIfMissing(db, 'workspaces', 'apiKeyPrefix', 'TEXT');
  await hashStoredApiKeys(db);
  await db.exec('CREATE INDEX IF NOT EXISTS idx_workspaces_api_key_hash ON workspaces(apiKeyHash)');

  await db.exec('CREATE INDEX IF NOT EXISTS idx_records_lookup ON records(endpointId, scopeKey, recordId)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_request_logs_endpoint_time ON request_logs(endpointId, timestamp DESC)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_endpoints_workspace ON endpoints(workspaceId)');
}

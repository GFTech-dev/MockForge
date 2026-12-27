import pg from 'pg';
import type { Db } from './database';
import { ACCOUNT_TABLES, markExistingRows } from './contas';
import { hashStoredApiKeys } from './chaves';

/**
 * Driver Postgres (pacote pg), usado quando DATABASE_URL está definida. Traduz o SQL das rotas, escrito para o
 * SQLite: `?` vira `$1..$n`, identificadores em camelCase ganham aspas (sem elas o Postgres converte para minúsculas)
 * e CURRENT_TIMESTAMP grava o mesmo texto 'AAAA-MM-DD HH:MM:SS' (UTC) que o SQLite grava.
 */

// COUNT(*) e SUM chegam como bigint/numeric (texto no driver): o código compara com números.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

const NOW_TEXT = `to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')`;

/** Reescreve o SQL no dialeto do Postgres, sem tocar em literais entre aspas simples. */
export function toPostgres(sql: string): string {
  let out = '';
  let n = 0;
  const parts = sql.split(/('(?:[^']|'')*')/);
  for (let i = 0; i < parts.length; i++) {
    let part = parts[i];
    if (i % 2 === 1) {
      out += part;
      continue;
    }
    part = part.replace(/\bCURRENT_TIMESTAMP\b/g, NOW_TEXT);
    part = part.replace(/(?<!["\w])([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)\b/g, '"$1"');
    part = part.replace(/\?/g, () => `$${++n}`);
    out += part;
  }
  return out;
}

function toParams(params: unknown[] = []): unknown[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

function wrap(q: Queryable, pool: pg.Pool | null): Db {
  const db: Db = {
    driver: 'postgres',
    async get(sql, params) {
      return (await q.query(toPostgres(sql), toParams(params))).rows[0];
    },
    async all(sql, params) {
      return (await q.query(toPostgres(sql), toParams(params))).rows;
    },
    async run(sql, params) {
      const r = await q.query(toPostgres(sql), toParams(params));
      return { changes: r.rowCount ?? 0 };
    },
    async exec(sql) {
      await q.query(toPostgres(sql));
    },
    async transaction(fn) {
      if (!pool) return fn(db); // já dentro de uma transação
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client, null));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool?.end();
    }
  };
  return db;
}

/** Esquema opcional (MOCKFORGE_DB_SCHEMA): os testes usam um por processo, no mesmo banco. */
function schemaName(): string | null {
  const s = process.env.MOCKFORGE_DB_SCHEMA?.trim();
  if (!s) return null;
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('MOCKFORGE_DB_SCHEMA deve ter só letras minúsculas, números e _.');
  return s;
}

export async function openPostgres(connectionString: string): Promise<Db> {
  const schema = schemaName();
  const pool = new pg.Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX || 10),
    ...(schema ? { options: `-c search_path=${schema}` } : {})
  });
  const db = wrap(pool, pool);
  if (schema) await db.exec(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  console.log('✅ Postgres conectado' + (schema ? ` (esquema ${schema})` : ''));
  return db;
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
      responseHeaders TEXT,
      workspaceId TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      endpointId TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      recordId TEXT NOT NULL,
      scopeKey TEXT NOT NULL DEFAULT '',
      data TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS request_logs (
      id TEXT PRIMARY KEY,
      endpointId TEXT,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      statusCode INTEGER NOT NULL,
      responseDelay INTEGER NOT NULL,
      isSimulatedError INTEGER DEFAULT 0,
      timestamp TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      failedLoginAttempts INTEGER NOT NULL DEFAULT 0,
      lockedUntil TEXT,
      failedLoginSince TEXT,
      tokenVersion INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      apiKey TEXT,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS workspace_members (
      id TEXT PRIMARY KEY,
      workspaceId TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS endpoint_versions (
      id TEXT PRIMARY KEY,
      endpointId TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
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
      responseHeaders TEXT,
      changedBy TEXT,
      changedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_endpoint_versions_endpoint ON endpoint_versions(endpointId);
    CREATE INDEX IF NOT EXISTS idx_request_logs_endpoint ON request_logs(endpointId);
    CREATE INDEX IF NOT EXISTS idx_records_lookup ON records(endpointId, scopeKey, recordId);
    CREATE INDEX IF NOT EXISTS idx_request_logs_endpoint_time ON request_logs(endpointId, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_endpoints_workspace ON endpoints(workspaceId);

    -- Migrações incrementais (bancos criados por versões anteriores)
    ALTER TABLE users ADD COLUMN IF NOT EXISTS tokenVersion INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS failedLoginSince TEXT;
  `);

  // Cadastro público (veja db/contas.ts): só colunas e tabelas novas; nada é apagado nem reescrito.
  const semConfirmacao = !(await hasColumn(db, 'users', 'emailVerified'));
  const semRaiz = !(await hasColumn(db, 'workspaces', 'rootPaths'));
  await db.exec(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS emailVerified INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS ssoSub TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS disabledAt TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS selfSignup INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS rootPaths INTEGER NOT NULL DEFAULT 0;
  `);
  await db.exec(ACCOUNT_TABLES);
  await markExistingRows(db, { users: semConfirmacao, workspaces: semRaiz });

  // Chave de API só como hash (veja db/chaves.ts); as que estavam em claro são convertidas e continuam valendo.
  await db.exec(`
    ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS apiKeyHash TEXT;
    ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS apiKeyPrefix TEXT;
  `);
  await hashStoredApiKeys(db);
  await db.exec('CREATE INDEX IF NOT EXISTS idx_workspaces_api_key_hash ON workspaces(apiKeyHash)');
}

async function hasColumn(db: Db, table: string, column: string): Promise<boolean> {
  const row = await db.get(
    'SELECT 1 AS ok FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?',
    [table, column]
  );
  return Boolean(row);
}

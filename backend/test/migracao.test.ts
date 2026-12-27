import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import pg from 'pg';
import { DatabaseSync } from 'node:sqlite';
import { entrarPeloSso, motivoDe, sessaoDe } from './oidc';
import { ligarEmailFalso, caixa, createEndpoint, login, outroIp, startApp } from './helpers';
import { closeDb, getDb } from '../src/db/database';
import { mailIdle } from '../src/mail';

// Banco criado por uma versão anterior ao cadastro público (sem as colunas novas), com o administrador no antigo
// e-mail padrão, um usuário criado por ele e um workspace. A primeira subida da versão nova migra; a segunda não
// mexe em mais nada.
const SENHA = 'senha-antiga-123';
// Chave de API gravada em claro por uma versão anterior (o formato que o painel gerava).
const CHAVE_ANTIGA = 'mf_wk_' + '0123456789abcdef'.repeat(3);

const TABELAS_ANTIGAS = `
  CREATE TABLE users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user', "failedLoginAttempts" INTEGER NOT NULL DEFAULT 0, "lockedUntil" TEXT,
    "failedLoginSince" TEXT, "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TEXT DEFAULT CURRENT_TIMESTAMP, "updatedAt" TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE workspaces (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, "ownerId" TEXT NOT NULL, "apiKey" TEXT,
    "createdAt" TEXT DEFAULT CURRENT_TIMESTAMP, "updatedAt" TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE workspace_members (
    id TEXT PRIMARY KEY, "workspaceId" TEXT NOT NULL, "userId" TEXT NOT NULL, role TEXT NOT NULL,
    "createdAt" TEXT DEFAULT CURRENT_TIMESTAMP
  );
`;

async function criarBancoAntigo() {
  const hash = await bcrypt.hash(SENHA, 10);
  const linhas: Array<[string, unknown[]]> = [
    ['INSERT INTO users (id, name, email, password, role) VALUES ($1, $2, $3, $4, $5)', ['u-admin', 'Administrador', 'admin@mockforge.com', hash, 'admin']],
    ['INSERT INTO users (id, name, email, password, role) VALUES ($1, $2, $3, $4, $5)', ['u-joao', 'João', 'joao@exemplo.com', hash, 'user']],
    ['INSERT INTO workspaces (id, name, description, "ownerId", "apiKey") VALUES ($1, $2, $3, $4, $5)', ['ws-1', 'Workspace Principal', '', 'u-admin', CHAVE_ANTIGA]],
    ['INSERT INTO workspaces (id, name, description, "ownerId") VALUES ($1, $2, $3, $4)', ['ws-aberto', 'Sem chave', '', 'u-admin']],
    ['INSERT INTO workspace_members (id, "workspaceId", "userId", role) VALUES ($1, $2, $3, $4)', ['m-1', 'ws-1', 'u-admin', 'owner']],
    ['INSERT INTO workspace_members (id, "workspaceId", "userId", role) VALUES ($1, $2, $3, $4)', ['m-2', 'ws-1', 'u-joao', 'member']]
  ];
  if (process.env.DATABASE_URL) {
    const schema = process.env.MOCKFORGE_DB_SCHEMA!;
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path = ${schema}`);
    await client.query(TABELAS_ANTIGAS);
    for (const [sql, params] of linhas) await client.query(sql, params);
    await client.end();
    return;
  }
  const arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mockforge-migracao-')), 'mockforge.db');
  process.env.DB_PATH = arquivo;
  const raw = new DatabaseSync(arquivo);
  raw.exec(TABELAS_ANTIGAS);
  for (const [sql, params] of linhas) raw.prepare(sql.replace(/\$\d/g, '?')).run(...(params as string[]));
  raw.close();
}

const pronto = (async () => {
  ligarEmailFalso();
  await criarBancoAntigo();
  return startApp();
})();
after(async () => (await pronto).close());

const conta = async (email: string) => (await getDb()).get('SELECT * FROM users WHERE email = ?', [email]);

test('migração: contas criadas por quem operava a instância ficam com o e-mail confirmado; o antigo e-mail padrão, não', async () => {
  await pronto;
  assert.equal((await conta('joao@exemplo.com')).emailVerified, 1);
  assert.equal((await conta('admin@mockforge.com')).emailVerified, 0);
  for (const email of ['joao@exemplo.com', 'admin@mockforge.com']) {
    const c = await conta(email);
    assert.equal(c.ssoSub, null);
    assert.equal(c.disabledAt, null);
    assert.equal(c.selfSignup, 0);
  }
  // Os workspaces que já existiam continuam respondendo na raiz.
  const db = await getDb();
  assert.equal((await db.get<{ rootPaths: number }>('SELECT rootPaths FROM workspaces WHERE id = ?', ['ws-1']))!.rootPaths, 1);
});

test('migração: o administrador antigo continua entrando com a senha, mas o e-mail padrão não abre mais nada', async () => {
  const app = await pronto;
  const cookie = await login(app, 'admin@mockforge.com', SENHA);
  const me = (await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie } })).json();
  assert.equal(me.user.role, 'admin');
  assert.equal(me.user.emailVerified, 0);
  assert.equal(me.workspaces[0].mockBasePath, '');

  // Quem controla admin@mockforge.com e cria uma conta no SSO com esse e-mail não cai na conta do administrador.
  const res = await entrarPeloSso(app, { sub: 'sub-de-fora', email: 'admin@mockforge.com' });
  assert.equal(motivoDe(res), 'conta-nao-confirmada');
  assert.equal(sessaoDe(res), null);
  assert.equal((await conta('admin@mockforge.com')).ssoSub, null);

  // Nem recebe link de redefinição de senha.
  const antes = caixa.length;
  const esqueci = await app.inject({ method: 'POST', url: '/_admin/auth/forgot-password', payload: { email: 'admin@mockforge.com' }, remoteAddress: outroIp() });
  assert.equal(esqueci.statusCode, 202);
  await mailIdle();
  assert.equal(caixa.length, antes);

  // O usuário criado pelo administrador entra pelo SSO com o e-mail dele, como antes.
  const joao = await entrarPeloSso(app, { sub: 'sub-joao', email: 'joao@exemplo.com' });
  assert.equal(motivoDe(joao), null);
});

const chaveDe = async (ws: string) => ({
  ...(await (await getDb()).get('SELECT apiKey, apiKeyHash, apiKeyPrefix FROM workspaces WHERE id = ?', [ws]))
});

test('migração: a chave de API em claro vira hash e continua autenticando', async () => {
  const app = await pronto;
  assert.deepEqual(await chaveDe('ws-1'), {
    apiKey: null,
    apiKeyHash: createHash('sha256').update(CHAVE_ANTIGA).digest('hex'),
    apiKeyPrefix: CHAVE_ANTIGA.slice(0, 10)
  });
  // O workspace que não tinha chave continua sem.
  assert.deepEqual(await chaveDe('ws-aberto'), { apiKey: null, apiKeyHash: null, apiKeyPrefix: null });

  const cookie = await login(app, 'admin@mockforge.com', SENHA);
  await createEndpoint(app, cookie, { name: 'Antigo', path: '/api/antigo', mode: 'static', staticResponse: { ok: true }, schema: {}, workspaceId: 'ws-1' });
  await createEndpoint(app, cookie, { name: 'Aberto', path: '/api/aberto', mode: 'static', staticResponse: { ok: true }, schema: {}, workspaceId: 'ws-aberto' });
  const pedir = (url: string, chave?: string) => app.inject({ method: 'GET', url, headers: chave ? { 'x-api-key': chave } : {} });
  assert.equal((await pedir('/api/antigo', CHAVE_ANTIGA)).statusCode, 200);
  assert.equal((await pedir('/api/antigo')).statusCode, 401);
  assert.equal((await pedir('/api/antigo', CHAVE_ANTIGA.slice(0, -1) + '0')).statusCode, 401);
  assert.equal((await pedir('/api/aberto')).statusCode, 200);

  const lista = (await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie } }));
  assert.ok(!lista.body.includes(CHAVE_ANTIGA.slice(10)), 'a listagem não devolve a chave');
  const ws1 = lista.json().find((w: any) => w.id === 'ws-1');
  assert.equal(ws1.hasApiKey, true);
  assert.equal(ws1.apiKeyPrefix, CHAVE_ANTIGA.slice(0, 10));
});

test('migração: a segunda subida não marca de novo o que entrou depois', async () => {
  const app = await pronto;
  const db = await getDb();
  await db.run("INSERT INTO users (id, name, email, password, role, emailVerified) VALUES ('u-novo', 'Nova', 'nova@exemplo.com', 'x', 'user', 0)");
  await db.run("INSERT INTO workspaces (id, name, description, ownerId, rootPaths) VALUES ('ws-novo', 'Novo', '', 'u-novo', 0)");
  await app.close();
  await closeDb();
  const outra = await startApp();
  try {
    assert.equal((await conta('nova@exemplo.com')).emailVerified, 0);
    const again = await getDb();
    assert.equal((await again.get<{ rootPaths: number }>('SELECT rootPaths FROM workspaces WHERE id = ?', ['ws-novo']))!.rootPaths, 0);
    assert.equal((await conta('joao@exemplo.com')).emailVerified, 1);
    // A chave já convertida continua a mesma, e continua valendo.
    assert.equal((await chaveDe('ws-1')).apiKeyHash, createHash('sha256').update(CHAVE_ANTIGA).digest('hex'));
    assert.equal((await outra.inject({ method: 'GET', url: '/api/antigo', headers: { 'x-api-key': CHAVE_ANTIGA } })).statusCode, 200);
    assert.equal((await outra.inject({ method: 'GET', url: '/api/antigo' })).statusCode, 401);
  } finally {
    await outra.close();
  }
});

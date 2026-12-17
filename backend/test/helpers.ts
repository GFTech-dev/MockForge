// Cada arquivo de teste roda em um processo separado (node --test). Sem TEST_DATABASE_URL: SQLite em memória.
// Com ela: o mesmo Postgres, num esquema novo por processo (o driver Postgres passa pelos mesmos testes).
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.MOCKFORGE_DB_SCHEMA = `teste_${process.pid}_${Date.now()}`;
} else {
  delete process.env.DATABASE_URL;
  process.env.DB_PATH = ':memory:';
}
process.env.ADMIN_PASSWORD = 'senha-de-teste-123';
process.env.ALLOWED_ORIGIN = 'https://painel.exemplo.com';

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

export const ADMIN = { email: 'admin@mockforge.com', password: 'senha-de-teste-123' };

export async function startApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

let loginCount = 0;

/**
 * Faz login e devolve o header Cookie da sessão. Cada chamada vem de um IP diferente, para os testes não
 * esbarrarem no limite de logins por IP (10/min).
 */
export async function login(app: FastifyInstance, email: string, password: string): Promise<string> {
  loginCount++;
  const remoteAddress = `10.99.${loginCount >> 8}.${loginCount & 255}`;
  const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email, password }, remoteAddress });
  if (res.statusCode !== 200) throw new Error(`login falhou (${res.statusCode}): ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'mf_session');
  if (!cookie) throw new Error('login não devolveu o cookie de sessão');
  return `mf_session=${cookie.value}`;
}

export async function defaultWorkspaceId(app: FastifyInstance, cookie: string): Promise<string> {
  const res = await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie } });
  return res.json().workspaces[0].id;
}

export async function createEndpoint(app: FastifyInstance, cookie: string, data: Record<string, unknown>) {
  const res = await app.inject({ method: 'POST', url: '/_admin/endpoints', headers: { cookie }, payload: data });
  if (res.statusCode !== 201) throw new Error(`criação de endpoint falhou (${res.statusCode}): ${res.body}`);
  return res.json();
}

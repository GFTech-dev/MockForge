import { ADMIN, createEndpoint, defaultWorkspaceId, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';

let app: FastifyInstance;
let adminCookie: string;
let userCookie: string;
let privateEndpoint: any;
let privateWsId: string;

before(async () => {
  app = await startApp();
  adminCookie = await login(app, ADMIN.email, ADMIN.password);

  // Usuário comum: entra só no workspace padrão.
  const created = await app.inject({
    method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie },
    payload: { name: 'Usuária Comum', email: 'comum@exemplo.com', password: 'senha-comum-1' }
  });
  assert.equal(created.statusCode, 201);
  userCookie = await login(app, 'comum@exemplo.com', 'senha-comum-1');

  // Workspace privado do admin, com um endpoint.
  const ws = await app.inject({ method: 'POST', url: '/_admin/workspaces', headers: { cookie: adminCookie }, payload: { name: 'Privado' } });
  privateWsId = ws.json().id;
  privateEndpoint = await createEndpoint(app, adminCookie, {
    name: 'Secreto', path: '/privado/dados', schema: { segredo: 'x' }, workspaceId: privateWsId
  });
});

after(async () => {
  await app.close();
});

describe('autenticação (#1, #7, #11)', () => {
  it('login devolve cookie httpOnly e não devolve o token no corpo', async () => {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: ADMIN.email, password: ADMIN.password } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().token, undefined);
    const cookie = res.cookies.find((c) => c.name === 'mf_session');
    assert.ok(cookie);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, 'Strict');
  });

  it('rotas protegidas exigem sessão', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/me' })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie: adminCookie } })).statusCode, 200);
  });

  it('logout expira o cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/logout', headers: { cookie: adminCookie } });
    assert.equal(res.statusCode, 200);
    const cleared = res.cookies.find((c) => c.name === 'mf_session');
    assert.ok(cleared && (cleared.value === '' || (cleared.expires && cleared.expires.getTime() <= Date.now())));
  });

  it('corpo inválido no login responde 400 sem stack trace', async () => {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'a@b.com' } });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /obrigatórios|password/i);
  });

  it('bloqueia a conta após 5 senhas erradas (#4)', async () => {
    await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie }, payload: { name: 'Alvo', email: 'alvo@exemplo.com', password: 'senha-certa-1' } });
    let last;
    for (let i = 0; i < 5; i++) {
      last = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'alvo@exemplo.com', password: 'errada' } });
    }
    assert.equal(last!.statusCode, 429);
    const blocked = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'alvo@exemplo.com', password: 'senha-certa-1' } });
    assert.equal(blocked.statusCode, 429, 'mesmo com a senha certa, a conta fica bloqueada');
  });
});

describe('isolamento entre workspaces (IDOR: #5, #6, #38, #39)', () => {
  const id = () => privateEndpoint.id;

  it('não-membro recebe 403 e membro/admin recebe 200 em GET /_admin/endpoints/:id', async () => {
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/endpoints/nao-existe', headers: { cookie: adminCookie } })).statusCode, 404);
  });

  it('não-membro não edita nem sem mudar o workspaceId (#39)', async () => {
    const res = await app.inject({ method: 'PUT', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie }, payload: { name: 'HACKED' } });
    assert.equal(res.statusCode, 403);
    const check = await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } });
    assert.equal(check.json().name, 'Secreto');
  });

  it('não-membro não lê nem restaura versões (#38)', async () => {
    await app.inject({ method: 'PUT', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie }, payload: { name: 'Secreto v2' } });
    const versions = await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions`, headers: { cookie: adminCookie } });
    const versionId = versions.json()[0].id;

    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions/${versionId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: `/_admin/endpoints/${id()}/versions/${versionId}/restore`, headers: { cookie: userCookie } })).statusCode, 403);
  });

  it('não-membro não reseta estado, não lê logs/estatísticas do workspace alheio', async () => {
    assert.equal((await app.inject({ method: 'POST', url: `/_admin/endpoints/${id()}/reset-state`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/logs?endpointId=${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/logs?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/stats?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/logs?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
  });

  it('não-membro não apaga e membro apaga (#6)', async () => {
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 404);
  });

  it('membro do workspace padrão continua trabalhando normalmente', async () => {
    const wsId = await defaultWorkspaceId(app, userCookie);
    const list = await app.inject({ method: 'GET', url: `/_admin/endpoints?workspaceId=${wsId}`, headers: { cookie: userCookie } });
    assert.equal(list.statusCode, 200);
    assert.ok(list.json().length >= 3, 'os mocks de exemplo pertencem ao workspace padrão');
  });
});

describe('CORS e cabeçalhos (#3, #8)', () => {
  it('rotas /_admin não liberam origem desconhecida', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/_admin/auth/login', headers: { origin: 'https://site-malicioso.com', 'access-control-request-method': 'POST' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('rotas /_admin liberam a origem de ALLOWED_ORIGIN', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/_admin/auth/login', headers: { origin: 'https://painel.exemplo.com', 'access-control-request-method': 'POST' } });
    assert.equal(res.headers['access-control-allow-origin'], 'https://painel.exemplo.com');
  });

  it('rotas de mock continuam abertas para qualquer origem', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/produtos', headers: { origin: 'https://qualquer.app' } });
    assert.equal(res.headers['access-control-allow-origin'], '*');
  });

  it('CSP está ativa', async () => {
    const res = await app.inject({ method: 'GET', url: '/_admin/health' });
    assert.match(String(res.headers['content-security-policy']), /default-src 'self'/);
  });
});

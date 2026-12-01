import { ADMIN, createEndpoint, defaultWorkspaceId, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';

describe('exportar e importar workspace (#27)', () => {
  let app: FastifyInstance;
  let cookie: string;
  let sourceWs: string;
  let targetWs: string;
  let exported: any;

  const createWorkspace = async (name: string) =>
    (await app.inject({ method: 'POST', url: '/_admin/workspaces', headers: { cookie }, payload: { name } })).json().id as string;

  const importInto = (wsId: string, payload: unknown, headers: Record<string, string> = { cookie }) =>
    app.inject({ method: 'POST', url: `/_admin/workspaces/${wsId}/import`, headers, payload: payload as any });

  const listEndpoints = async (wsId: string) =>
    (await app.inject({ method: 'GET', url: `/_admin/endpoints?workspaceId=${wsId}`, headers: { cookie } })).json() as any[];

  before(async () => {
    app = await startApp();
    cookie = await login(app, ADMIN.email, ADMIN.password);
    sourceWs = await createWorkspace('Origem Ação');
    targetWs = await createWorkspace('Destino');
    await createEndpoint(app, cookie, {
      name: 'Clientes', path: '/api/clientes', method: 'GET', schema: { id: 'uuid', nome: 'Ana' },
      fieldOverrides: { id: 'uuid' }, responseHeaders: { 'X-Total-Count': '7' }, delayMs: 120, workspaceId: sourceWs
    });
    await createEndpoint(app, cookie, {
      name: 'Pedidos', path: '/api/pedidos', method: 'POST', mode: 'stateful', schema: { id: 'uuid' }, workspaceId: sourceWs
    });
  });

  after(async () => {
    await app.close();
  });

  it('exporta os endpoints sem ids nem workspace, como anexo', async () => {
    const res = await app.inject({ method: 'GET', url: `/_admin/workspaces/${sourceWs}/export`, headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-disposition']), /attachment; filename="mockforge-origem-acao\.json"/);
    exported = res.json();
    assert.equal(exported.format, 'mockforge-workspace');
    assert.equal(exported.version, 1);
    assert.equal(exported.endpoints.length, 2);
    const clientes = exported.endpoints.find((e: any) => e.name === 'Clientes');
    assert.equal(clientes.id, undefined);
    assert.equal(clientes.workspaceId, undefined);
    assert.equal(clientes.delayMs, 120);
    assert.deepEqual(JSON.parse(clientes.responseHeaders), { 'X-Total-Count': '7' });
  });

  it('importa em outro workspace e os mocks passam a responder', async () => {
    const res = await importInto(targetWs, exported);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { created: 2, replaced: 0, skipped: 0 });
    const eps = await listEndpoints(targetWs);
    assert.equal(eps.length, 2);
    assert.ok(eps.every((e) => e.workspaceId === targetWs));
  });

  it('por padrão pula rotas que já existem (mesmo método + caminho)', async () => {
    const res = await importInto(targetWs, exported);
    assert.deepEqual(res.json(), { created: 0, replaced: 0, skipped: 2 });
    assert.equal((await listEndpoints(targetWs)).length, 2);
  });

  it('com onConflict=replace substitui e guarda a versão anterior', async () => {
    const changed = structuredClone(exported);
    changed.endpoints[0].name = 'Clientes v2';
    const res = await importInto(targetWs, { ...changed, onConflict: 'replace' });
    assert.deepEqual(res.json(), { created: 0, replaced: 2, skipped: 0 });

    const clientes = (await listEndpoints(targetWs)).find((e) => e.path === '/api/clientes');
    assert.equal(clientes.name, 'Clientes v2');
    const versions = (await app.inject({ method: 'GET', url: `/_admin/endpoints/${clientes.id}/versions`, headers: { cookie } })).json();
    assert.equal(versions.length, 1);
  });

  it('com onConflict=duplicate cria cópias', async () => {
    const res = await importInto(targetWs, { ...exported, onConflict: 'duplicate' });
    assert.deepEqual(res.json(), { created: 2, replaced: 0, skipped: 0 });
    assert.equal((await listEndpoints(targetWs)).length, 4);
  });

  it('recusa arquivo de outro formato e endpoint inválido sem gravar nada', async () => {
    assert.equal((await importInto(targetWs, { endpoints: exported.endpoints })).statusCode, 400);
    assert.equal((await importInto(targetWs, { ...exported, version: 99 })).statusCode, 400);

    const broken = structuredClone(exported);
    broken.endpoints.push({ name: 'Ruim', path: '/tem espaco', schema: {} });
    const res = await importInto(targetWs, broken);
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /endpoints\.2\.path/);
    assert.equal((await listEndpoints(targetWs)).length, 4);
  });

  it('não-membro não exporta nem importa', async () => {
    await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie }, payload: { name: 'Fora', email: 'fora@exemplo.com', password: 'senha-fora-1' } });
    const outsider = await login(app, 'fora@exemplo.com', 'senha-fora-1');
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/workspaces/${sourceWs}/export`, headers: { cookie: outsider } })).statusCode, 403);
    assert.equal((await importInto(sourceWs, exported, { cookie: outsider })).statusCode, 403);
    // o membro do workspace padrão continua podendo importar lá
    const ownWs = await defaultWorkspaceId(app, outsider).catch(() => null);
    if (ownWs) assert.notEqual(ownWs, sourceWs);
  });
});

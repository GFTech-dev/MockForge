import { ADMIN, createEndpoint, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'crypto';
import type { FastifyInstance } from 'fastify';
import { getDb } from '../src/db/database';

let app: FastifyInstance;
let cookie: string;
let wsId: string;

const painel = (method: string, url: string, payload?: unknown) =>
  app.inject({ method: method as any, url, payload: payload as object, headers: { cookie } });
const mock = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });
const chaveNoBanco = async () =>
  (await (await getDb()).get<{ apiKey: string | null; apiKeyHash: string | null; apiKeyPrefix: string | null }>(
    'SELECT apiKey, apiKeyHash, apiKeyPrefix FROM workspaces WHERE id = ?', [wsId]
  ))!;

before(async () => {
  app = await startApp();
  cookie = await login(app, ADMIN.email, ADMIN.password);
  wsId = (await painel('POST', '/_admin/workspaces', { name: 'Com chave' })).json().id;
  await createEndpoint(app, cookie, { name: 'Protegido', path: '/api/chave/protegido', mode: 'static', staticResponse: { ok: true }, schema: {}, workspaceId: wsId });
});

after(async () => app.close());

describe('chave de API do workspace', () => {
  it('a chave inteira só aparece na resposta de quem a gerou; o banco guarda o hash e o começo', async () => {
    const res = await painel('POST', `/_admin/workspaces/${wsId}/apikey`, { action: 'generate' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    const { apiKey, apiKeyPrefix } = res.json();
    assert.match(apiKey, /^mf_wk_[0-9a-f]{48}$/);
    assert.equal(apiKeyPrefix, apiKey.slice(0, 10));

    const linha = await chaveNoBanco();
    assert.equal(linha.apiKey, null, 'a coluna antiga não recebe a chave em claro');
    assert.equal(linha.apiKeyHash, createHash('sha256').update(apiKey).digest('hex'));
    assert.equal(linha.apiKeyPrefix, apiKeyPrefix);

    // Nenhuma rota do painel devolve a chave, nem o hash dela.
    const semSegredo = apiKey.slice(10);
    for (const url of ['/_admin/workspaces', '/_admin/auth/me', `/_admin/workspaces/${wsId}/openapi.json`, `/_admin/workspaces/${wsId}/export`]) {
      const corpo = (await painel('GET', url)).body;
      assert.ok(!corpo.includes(semSegredo), `${url} devolveu a chave`);
      assert.ok(!corpo.includes(linha.apiKeyHash!), `${url} devolveu o hash da chave`);
      assert.ok(!corpo.includes('apiKeyHash'), `${url} devolveu a coluna do hash`);
    }
    const listado = (await painel('GET', '/_admin/workspaces')).json().find((w: any) => w.id === wsId);
    assert.equal(listado.hasApiKey, true);
    assert.equal(listado.apiKeyPrefix, apiKeyPrefix);
    assert.equal(listado.apiKey, undefined);
    const spec = (await painel('GET', `/_admin/workspaces/${wsId}/openapi.json`)).json();
    assert.deepEqual(spec.security, [{ ApiKeyAuth: [] }]);
  });

  it('workspace que não existe: gerar ou remover chave responde 404, sem devolver chave', async () => {
    for (const action of ['generate', 'revoke']) {
      const res = await painel('POST', '/_admin/workspaces/nao-existe/apikey', { action });
      assert.equal(res.statusCode, 404);
      assert.equal(res.json().apiKey, undefined);
    }
  });

  it('a chave autentica por X-Api-Key e por Authorization: Bearer; outra chave, não', async () => {
    const { apiKey } = (await painel('POST', `/_admin/workspaces/${wsId}/apikey`, { action: 'generate' })).json();
    assert.equal((await mock('/api/chave/protegido')).statusCode, 401);
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': apiKey })).statusCode, 200);
    assert.equal((await mock('/api/chave/protegido', { authorization: `Bearer ${apiKey}` })).statusCode, 200);
    // Mesmo tamanho, último caractere trocado; e o próprio hash guardado não vale como chave.
    const quase = apiKey.slice(0, -1) + (apiKey.endsWith('0') ? '1' : '0');
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': quase })).statusCode, 401);
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': (await chaveNoBanco()).apiKeyHash! })).statusCode, 401);
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': apiKey.slice(0, 10) })).statusCode, 401);
  });

  it('gerar de novo invalida a chave anterior; remover abre o workspace e limpa o banco', async () => {
    const antiga = (await painel('POST', `/_admin/workspaces/${wsId}/apikey`, { action: 'generate' })).json().apiKey;
    const nova = (await painel('POST', `/_admin/workspaces/${wsId}/apikey`, { action: 'generate' })).json().apiKey;
    assert.notEqual(antiga, nova);
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': antiga })).statusCode, 401);
    assert.equal((await mock('/api/chave/protegido', { 'x-api-key': nova })).statusCode, 200);

    const revogada = await painel('POST', `/_admin/workspaces/${wsId}/apikey`, { action: 'revoke' });
    assert.deepEqual(revogada.json(), { success: true, apiKey: null, apiKeyPrefix: null });
    assert.deepEqual({ ...(await chaveNoBanco()) }, { apiKey: null, apiKeyHash: null, apiKeyPrefix: null });
    assert.equal((await mock('/api/chave/protegido')).statusCode, 200);
    const listado = (await painel('GET', '/_admin/workspaces')).json().find((w: any) => w.id === wsId);
    assert.equal(listado.hasApiKey, false);
    assert.equal(listado.apiKeyPrefix, null);
  });

  it('a chave enviada desempata rotas iguais a favor do workspace dela', async () => {
    const outro = (await painel('POST', '/_admin/workspaces', { name: 'Outro com chave' })).json().id;
    // O mock mais antigo (que venceria o empate) é o do workspace sem chave.
    await createEndpoint(app, cookie, { name: 'Aberto', path: '/api/chave/empate', mode: 'static', staticResponse: { quem: 'aberto' }, schema: {}, workspaceId: wsId });
    await createEndpoint(app, cookie, { name: 'Fechado', path: '/api/chave/empate', mode: 'static', staticResponse: { quem: 'fechado' }, schema: {}, workspaceId: outro });
    const db = await getDb();
    await db.run("UPDATE endpoints SET createdAt = '2020-01-01 00:00:00' WHERE name = 'Aberto'");
    const { apiKey } = (await painel('POST', `/_admin/workspaces/${outro}/apikey`, { action: 'generate' })).json();
    assert.equal((await mock('/api/chave/empate')).json().quem, 'aberto');
    assert.equal((await mock('/api/chave/empate', { 'x-api-key': apiKey })).json().quem, 'fechado');
  });

  it('a busca do workspace pela chave usa o índice do hash', async () => {
    const db = await getDb();
    if (db.driver === 'sqlite') {
      const plano = await db.all<{ detail: string }>('EXPLAIN QUERY PLAN SELECT id FROM workspaces WHERE apiKeyHash = ?', ['x']);
      assert.match(plano.map((p) => p.detail).join(' '), /idx_workspaces_api_key_hash/);
    } else {
      const indice = await db.get("SELECT 1 AS ok FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'idx_workspaces_api_key_hash'");
      assert.ok(indice);
    }
  });
});

describe('consultas do motor a cada requisição de mock', () => {
  it('a escolha da rota lê só as colunas do casamento; os campos grandes vêm só do mock que responde', async () => {
    const grande = { texto: 'x'.repeat(5000) };
    const ws = (await painel('POST', '/_admin/workspaces', { name: 'Consultas' })).json().id;
    await createEndpoint(app, cookie, { name: 'Grande', path: '/api/consultas/grande', mode: 'static', staticResponse: grande, schema: grande, responseHeaders: { 'X-Mock': 'sim' }, workspaceId: ws });
    await createEndpoint(app, cookie, { name: 'Dinâmico', path: '/api/consultas/dinamico', schema: { nome: 'fullName' }, workspaceId: ws });

    const db = await getDb();
    const lidas: Array<{ sql: string; linhas: any[] }> = [];
    const original = { all: db.all, get: db.get };
    (db as any).all = async (sql: string, params?: unknown[]) => {
      const linhas = await original.all.call(db, sql, params);
      lidas.push({ sql, linhas });
      return linhas as any;
    };
    (db as any).get = async (sql: string, params?: unknown[]) => {
      const linha = await original.get.call(db, sql, params);
      lidas.push({ sql, linhas: linha ? [linha] : [] });
      return linha as any;
    };
    let res;
    try {
      res = await mock('/api/consultas/grande');
    } finally {
      Object.assign(db, original);
    }
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), grande);
    assert.equal(res.headers['x-mock'], 'sim');

    const deEndpoints = lidas.filter((l) => /FROM endpoints/i.test(l.sql) && !/COUNT\(/i.test(l.sql));
    assert.equal(deEndpoints.length, 2, 'uma consulta para escolher a rota e uma para o mock escolhido');
    for (const { sql } of lidas) assert.ok(!/SELECT\s+(\w+\.)?\*/i.test(sql), `consulta com SELECT *: ${sql}`);

    const [candidatos, escolhido] = deEndpoints;
    assert.ok(candidatos.linhas.length > 2, 'os mocks de todos os workspaces da raiz concorrem');
    for (const linha of candidatos.linhas) {
      assert.deepEqual(Object.keys(linha).sort(), ['id', 'method', 'mode', 'path', 'workspaceId']);
    }
    assert.equal(escolhido.linhas.length, 1);
    assert.deepEqual(Object.keys(escolhido.linhas[0]).sort(), [
      'apiKeyHash', 'delayMs', 'errorRate', 'fieldOverrides', 'id', 'mode', 'ownerDisabledAt', 'ownerRole', 'ownerSelfSignup',
      'responseHeaders', 'schema', 'staticResponse', 'statusCode', 'workspaceId'
    ]);

    // Os outros modos continuam respondendo com o que foi cadastrado.
    const dinamico = await mock('/api/consultas/dinamico');
    assert.equal(dinamico.statusCode, 200);
    assert.equal(typeof dinamico.json().nome, 'string');
  });
});

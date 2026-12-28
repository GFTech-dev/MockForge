import { ADMIN, createEndpoint, defaultWorkspaceId, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { getDb } from '../src/db/database';

const DO_MOCK = [
  'createdAt', 'delayMs', 'errorRate', 'fieldOverrides', 'id', 'method', 'mode', 'name', 'path', 'responseHeaders',
  'schema', 'staticResponse', 'statusCode', 'updatedAt', 'workspaceId'
];
const DA_VERSAO = [
  'changedAt', 'changedBy', 'delayMs', 'endpointId', 'errorRate', 'fieldOverrides', 'id', 'method', 'mode', 'name',
  'path', 'responseHeaders', 'schema', 'staticResponse', 'statusCode', 'version'
];

describe('consultas com lista de colunas', () => {
  let app: FastifyInstance;
  let cookie: string;
  let wsId: string;
  let mock: any;

  const pedir = (method: 'GET' | 'PUT' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as any }) });
  const chaves = (objeto: object) => Object.keys(objeto).sort();

  before(async () => {
    app = await startApp();
    cookie = await login(app, ADMIN.email, ADMIN.password);
    wsId = await defaultWorkspaceId(app, cookie);
    // Uma coluna criada depois em cada tabela lida pelo painel, como faria uma versão futura.
    const db = await getDb();
    for (const tabela of ['endpoints', 'endpoint_versions', 'users', 'request_logs']) {
      await db.exec(`ALTER TABLE ${tabela} ADD COLUMN interno TEXT DEFAULT 'nao-deve-sair'`);
    }
    mock = await createEndpoint(app, cookie, {
      name: 'Clientes', path: '/api/colunas', method: 'GET', schema: { id: 'uuid' }, workspaceId: wsId
    });
  });

  after(async () => {
    await app.close();
  });

  it('nenhuma consulta do servidor usa SELECT *', () => {
    const raiz = join(__dirname, '..', 'src');
    const arquivos = (readdirSync(raiz, { recursive: true }) as string[]).filter((nome) => nome.endsWith('.ts'));
    assert.ok(arquivos.length > 10);
    for (const nome of arquivos) {
      // A cópia de um banco para o outro leva a tabela inteira, de propósito.
      if (nome.replace(/\\/g, '/') === 'scripts/importar-sqlite.ts') continue;
      assert.doesNotMatch(readFileSync(join(raiz, nome), 'utf8'), /SELECT\s+(\w+\.)?\*/i, `SELECT * em src/${nome}`);
    }
  });

  it('o mock sai com as colunas de sempre, sem a coluna nova', async () => {
    assert.deepEqual(chaves(mock), DO_MOCK);
    const lido = (await pedir('GET', `/_admin/endpoints/${mock.id}`)).json();
    assert.deepEqual(chaves(lido), DO_MOCK);
    const lista = (await pedir('GET', `/_admin/endpoints?workspaceId=${wsId}`)).json() as any[];
    assert.ok(lista.length >= 1);
    for (const item of lista) assert.deepEqual(chaves(item), DO_MOCK);

    const alterado = await pedir('PUT', `/_admin/endpoints/${mock.id}`, { name: 'Clientes 2', delayMs: 15 });
    assert.equal(alterado.statusCode, 200);
    assert.deepEqual(chaves(alterado.json()), DO_MOCK);
    assert.equal(alterado.json().name, 'Clientes 2');
  });

  it('a versão guardada sai inteira e restaura o mock', async () => {
    const versoes = (await pedir('GET', `/_admin/endpoints/${mock.id}/versions`)).json() as any[];
    assert.equal(versoes.length, 1);
    const versao = (await pedir('GET', `/_admin/endpoints/${mock.id}/versions/${versoes[0].id}`)).json();
    assert.deepEqual(chaves(versao), DA_VERSAO);
    assert.equal(versao.name, 'Clientes');
    assert.equal(versao.endpointId, mock.id);

    const restaurado = await pedir('POST', `/_admin/endpoints/${mock.id}/versions/${versoes[0].id}/restore`);
    assert.equal(restaurado.statusCode, 200);
    assert.deepEqual(chaves(restaurado.json()), DO_MOCK);
    assert.equal(restaurado.json().name, 'Clientes');
    assert.equal(restaurado.json().delayMs, 0);
  });

  it('exportação, especificação e conta seguem sem a coluna nova', async () => {
    const exportado = await pedir('GET', `/_admin/workspaces/${wsId}/export`);
    assert.equal(exportado.statusCode, 200);
    assert.doesNotMatch(exportado.body, /nao-deve-sair|interno/);
    assert.equal(exportado.json().endpoints.find((e: any) => e.path === '/api/colunas').name, 'Clientes');

    const openapi = await pedir('GET', `/_admin/workspaces/${wsId}/openapi.json`);
    assert.equal(openapi.statusCode, 200);
    assert.ok(openapi.json().paths['/api/colunas']);

    const eu = await pedir('GET', '/_admin/auth/me');
    assert.doesNotMatch(eu.body, /nao-deve-sair|interno/);
  });

  it('o registro de requisições sai com as colunas de sempre', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/colunas' })).statusCode, 200);
    const logs = (await pedir('GET', `/_admin/logs?endpointId=${mock.id}`)).json() as any[];
    assert.equal(logs.length, 1);
    assert.deepEqual(chaves(logs[0]), ['endpointId', 'id', 'isSimulatedError', 'method', 'path', 'responseDelay', 'statusCode', 'timestamp']);
    assert.equal(logs[0].path, '/api/colunas');
    const doWorkspace = (await pedir('GET', `/_admin/logs?workspaceId=${wsId}`)).json() as any[];
    assert.equal(doWorkspace.length, 1);
  });

  it('entrar e trocar a senha continuam lendo o que precisam da conta', async () => {
    const troca = await pedir('POST', '/_admin/auth/change-password', { currentPassword: 'errada-12345', newPassword: 'outra-senha-456' });
    assert.equal(troca.statusCode, 400);
    assert.equal(troca.json().error, 'Senha atual incorreta.');
    // O login de antes continua valendo: a senha não mudou.
    assert.match(await login(app, ADMIN.email, ADMIN.password), /^mf_session=/);
  });
});

process.env.SIGNUP_ENABLED = 'true';
process.env.PUBLIC_URL = 'https://mock.exemplo';
// Cotas pequenas, para os testes chegarem nelas depressa.
process.env.QUOTA_WORKSPACES_PER_USER = '2';
process.env.QUOTA_ENDPOINTS_PER_WORKSPACE = '3';
process.env.QUOTA_SCHEMA_CHARS = '200';
process.env.QUOTA_RECORDS_PER_WORKSPACE = '6';
process.env.QUOTA_RECORD_CHARS = '120';
process.env.QUOTA_LOGS_PER_ENDPOINT = '5';
process.env.LOGS_PER_ENDPOINT = '20';
process.env.QUOTA_DELAY_MS = '30';
process.env.QUOTA_MOCK_REQUESTS_PER_MINUTE = '1000';

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { ADMIN, cadastrar, createEndpoint, eu, ligarEmailFalso, login, startApp } from './helpers';
import { allowMockRequest, quotas, unrestrictedLogsPerEndpoint } from '../src/quotas';
import { getDb } from '../src/db/database';

let app: FastifyInstance;
let admin: string;
let ana: string;
let wsAna: string;
let wsAdmin: string;

const req = (method: string, url: string, cookie?: string, payload?: unknown) =>
  app.inject({ method: method as any, url, payload: payload as object, headers: cookie ? { cookie } : {} });

before(async () => {
  ligarEmailFalso();
  app = await startApp();
  admin = await login(app, ADMIN.email, ADMIN.password);
  ana = await cadastrar(app, 'ana@exemplo.com', 'senha-da-ana-1', 'Ana');
  wsAna = (await eu(app, ana)).workspaces[0].id;
  wsAdmin = (await eu(app, admin)).workspaces[0].id;
});
after(async () => app.close());

test('padrões das cotas (valem quando a variável não vem ou vem inválida)', () => {
  const salvo = { ...process.env };
  for (const k of Object.keys(process.env)) if (k.startsWith('QUOTA_')) delete process.env[k];
  process.env.QUOTA_DELAY_MS = 'abc';
  process.env.QUOTA_RECORD_CHARS = '-5';
  try {
    assert.deepEqual(quotas(), {
      workspacesPerUser: 3, endpointsPerWorkspace: 30, schemaChars: 50_000, recordsPerWorkspace: 1000,
      recordChars: 16_000, logsPerEndpoint: 1000, delayMs: 10_000, mockRequestsPerMinute: 300
    });
  } finally {
    Object.assign(process.env, salvo);
  }
});

test('workspaces por conta: a conta comum para na cota; o administrador não tem cota', async () => {
  assert.equal((await req('POST', '/_admin/workspaces', ana, { name: 'Segundo' })).statusCode, 201);
  const terceiro = await req('POST', '/_admin/workspaces', ana, { name: 'Terceiro' });
  assert.equal(terceiro.statusCode, 403);
  assert.match(terceiro.json().error, /Limite de 2 workspaces/);
  assert.equal((await eu(app, ana)).workspaces.length, 2);
  for (const nome of ['A', 'B', 'C']) assert.equal((await req('POST', '/_admin/workspaces', admin, { name: nome })).statusCode, 201);
});

test('mocks por workspace e tamanho do modelo: criação, alteração e importação respeitam a cota', async () => {
  const novo = (n: number) => ({ name: `M${n}`, path: `/m${n}`, schema: { a: n } });
  for (const n of [1, 2, 3]) await createEndpoint(app, ana, { ...novo(n), workspaceId: wsAna });
  const quarto = await req('POST', '/_admin/endpoints', ana, { ...novo(4), workspaceId: wsAna });
  assert.equal(quarto.statusCode, 403);
  assert.match(quarto.json().error, /Limite de 3 mocks/);

  // Importação: o que cria além da cota é recusado inteiro; o que só substitui o que já existe passa.
  const arquivo = (endpoints: unknown[], onConflict: string) => ({ format: 'mockforge-workspace', version: 1, endpoints, onConflict });
  const cria = await req('POST', `/_admin/workspaces/${wsAna}/import`, ana, arquivo([novo(5)], 'skip'));
  assert.equal(cria.statusCode, 403);
  const duplica = await req('POST', `/_admin/workspaces/${wsAna}/import`, ana, arquivo([novo(1)], 'duplicate'));
  assert.equal(duplica.statusCode, 403);
  const substitui = await req('POST', `/_admin/workspaces/${wsAna}/import`, ana, arquivo([novo(1), novo(2)], 'replace'));
  assert.equal(substitui.statusCode, 200, substitui.body);
  assert.deepEqual(substitui.json(), { created: 0, replaced: 2, skipped: 0 });
  assert.equal((await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json().length, 3);

  // Modelo maior que a cota: recusado na alteração (e na criação, em outro workspace com espaço).
  const grande = { texto: 'x'.repeat(300) };
  const id = (await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json()[0].id;
  const altera = await req('PUT', `/_admin/endpoints/${id}`, ana, { schema: grande });
  assert.equal(altera.statusCode, 403);
  assert.match(altera.json().error, /200 caracteres/);
  const estatica = await req('PUT', `/_admin/endpoints/${id}`, ana, { staticResponse: grande });
  assert.equal(estatica.statusCode, 403);
  // Mover um mock para um workspace cheio também conta.
  const outroWs = (await eu(app, ana)).workspaces[1].id;
  const emOutro = await createEndpoint(app, ana, { ...novo(9), workspaceId: outroWs });
  assert.equal((await req('PUT', `/_admin/endpoints/${emOutro.id}`, ana, { workspaceId: wsAna })).statusCode, 403);

  // O workspace do administrador não tem cota.
  for (const n of [1, 2, 3, 4, 5]) await createEndpoint(app, admin, { ...novo(n), path: `/adm${n}`, workspaceId: wsAdmin });
  await createEndpoint(app, admin, { name: 'Grande', path: '/adm-grande', schema: grande, workspaceId: wsAdmin });
});

test('mocks stateful: registros por workspace e tamanho do registro (quem grava é qualquer visitante)', async () => {
  const outroWs = (await eu(app, ana)).workspaces[1].id;
  await createEndpoint(app, ana, { name: 'Itens', path: '/itens', mode: 'stateful', schema: { id: 'uuid', nome: 'x' }, workspaceId: outroWs });
  const base = `/w/${outroWs}/itens`;

  const enorme = await req('POST', base, undefined, { nome: 'y'.repeat(200) });
  assert.equal(enorme.statusCode, 413);

  // 6 cabem (a cota); o sétimo não.
  for (let i = 1; i <= 6; i++) assert.equal((await req('POST', base, undefined, { id: `i${i}`, nome: 'ok' })).statusCode, 201, `registro ${i}`);
  const setimo = await req('POST', base, undefined, { id: 'i7', nome: 'ok' });
  assert.equal(setimo.statusCode, 507);
  assert.match(setimo.json().message, /limite de 6 registros/);
  assert.equal((await req('GET', base)).json().length, 6);

  // Alteração que deixaria o registro maior que a cota.
  assert.equal((await req('PATCH', `${base}/i1`, undefined, { nome: 'y'.repeat(200) })).statusCode, 413);
  assert.equal((await req('GET', `${base}/i1`)).json().nome, 'ok');

  // A cota é do workspace: outra coleção dele, vazia, devolve a massa inicial sem guardar nada.
  await createEndpoint(app, ana, { name: 'Outros', path: '/outros', mode: 'stateful', schema: { id: 'uuid', nome: 'x' }, workspaceId: outroWs });
  const massa = await req('GET', `/w/${outroWs}/outros`);
  assert.equal(massa.statusCode, 200);
  assert.equal(massa.json().length, 5);
  const db = await getDb();
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM records WHERE endpointId IN (SELECT id FROM endpoints WHERE workspaceId = ?)', [outroWs]))!;
  assert.equal(count, 6);

  // Apagar abre espaço de novo.
  assert.equal((await req('DELETE', `${base}/i1`)).statusCode, 200);
  assert.equal((await req('POST', base, undefined, { id: 'i8', nome: 'ok' })).statusCode, 201);
});

test('latência artificial: a da conta comum é servida no máximo com a cota', async () => {
  const lento = await req('PUT', `/_admin/endpoints/${(await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json()[0].id}`, ana, { delayMs: 3000 });
  assert.equal(lento.statusCode, 200);
  const inicio = Date.now();
  const res = await req('GET', `/w/${wsAna}${lento.json().path}`);
  assert.equal(res.statusCode, 200);
  assert.ok(Date.now() - inicio < 1500, `respondeu em ${Date.now() - inicio} ms`);
});

test('logs: os do mock da conta comum são podados para a cota', async () => {
  const alvo = (await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json()[1];
  for (let i = 0; i < 110; i++) await req('GET', `/w/${wsAna}${alvo.path}`);
  const db = await getDb();
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM request_logs WHERE endpointId = ?', [alvo.id]))!;
  // A poda roda a cada 50 chamadas: sobram as 5 da cota mais as que vieram depois da última poda (menos de 50).
  assert.ok(count >= 5 && count < 55, `ficaram ${count} linhas`);

  // Os do administrador não têm a cota, mas têm teto (LOGS_PER_ENDPOINT): sem ele a tabela cresceria para sempre.
  const idAdm = (await req('GET', `/_admin/endpoints?workspaceId=${wsAdmin}`, admin)).json().find((e: any) => e.path === '/adm1').id;
  const doAdmin = async () =>
    (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM request_logs WHERE endpointId = ?', [idAdm]))!.count;
  for (let i = 0; i < 110; i++) await req('GET', '/adm1');
  const comTeto = await doAdmin();
  assert.ok(comTeto >= 20 && comTeto < 70, `ficaram ${comTeto} linhas`);

  // LOGS_PER_ENDPOINT=0 desliga a poda dos workspaces sem cota.
  process.env.LOGS_PER_ENDPOINT = '0';
  try {
    for (let i = 0; i < 110; i++) await req('GET', '/adm1');
    assert.equal(await doAdmin(), comTeto + 110);
  } finally {
    process.env.LOGS_PER_ENDPOINT = '20';
  }
});

test('teto de logs dos workspaces sem cota: 10000 por mock quando a variável não vem', () => {
  const antes = process.env.LOGS_PER_ENDPOINT;
  delete process.env.LOGS_PER_ENDPOINT;
  try {
    assert.equal(unrestrictedLogsPerEndpoint(), 10_000);
  } finally {
    process.env.LOGS_PER_ENDPOINT = antes;
  }
});

test('chamadas por minuto aos mocks de um workspace', async () => {
  assert.equal(allowMockRequest('ws-x', 2, 1000), true);
  assert.equal(allowMockRequest('ws-x', 2, 1001), true);
  assert.equal(allowMockRequest('ws-x', 2, 1002), false);
  assert.equal(allowMockRequest('ws-y', 2, 1002), true, 'cada workspace tem a própria conta');
  assert.equal(allowMockRequest('ws-x', 2, 61_001), true, 'no minuto seguinte zera');

  process.env.QUOTA_MOCK_REQUESTS_PER_MINUTE = '0';
  try {
    const alvo = (await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json()[1];
    const res = await req('GET', `/w/${wsAna}${alvo.path}`);
    assert.equal(res.statusCode, 429);
    assert.equal(res.headers['retry-after'], '60');
    assert.equal((await req('GET', '/adm1')).statusCode, 200, 'o do administrador não tem esse limite');
  } finally {
    process.env.QUOTA_MOCK_REQUESTS_PER_MINUTE = '1000';
  }
});

test('cadastro desligado depois: quem se cadastrou sozinho continua com cotas; quem foi criado pelo administrador, não', async () => {
  const criado = await req('POST', '/_admin/users', admin, { name: 'Colega', email: 'colega@exemplo.com', password: 'senha-colega-1' });
  assert.equal(criado.statusCode, 201, criado.body);
  const colega = await login(app, 'colega@exemplo.com', 'senha-colega-1');
  delete process.env.SIGNUP_ENABLED;
  try {
    // Ana entrou pelo cadastro aberto: desligar o cadastro não tira as cotas nem dá a ela um endereço na raiz.
    const daAna = await req('POST', '/_admin/workspaces', ana, { name: 'Terceiro' });
    assert.equal(daAna.statusCode, 403);
    const quarto = await req('POST', '/_admin/endpoints', ana, { name: 'M4', path: '/m4', schema: { a: 1 }, workspaceId: wsAna });
    assert.equal(quarto.statusCode, 403);

    // O colega foi cadastrado por quem opera a instância: com o cadastro desligado, tudo como antes (sem cota, e o
    // workspace novo dele responde na raiz).
    for (const nome of ['Um', 'Dois', 'Três']) {
      const ws = await req('POST', '/_admin/workspaces', colega, { name: nome });
      assert.equal(ws.statusCode, 201, ws.body);
      assert.equal(ws.json().mockBasePath, '');
    }
  } finally {
    process.env.SIGNUP_ENABLED = 'true';
  }
});

process.env.SIGNUP_ENABLED = 'true';
process.env.PUBLIC_URL = 'https://mock.exemplo';

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { ADMIN, cadastrar, createEndpoint, eu, ligarEmailFalso, login, startApp } from './helpers';

// Instância aberta, com duas contas comuns (Ana e Beto) e o administrador. Nenhuma conta lê nem altera o que é da
// outra, e o mock de uma não ocupa nem atravessa o endereço do mock da outra.
let app: FastifyInstance;
let admin: string;
let ana: string;
let beto: string;
let wsAdmin: string;
let wsAna: string;
let wsBeto: string;
let mockAna: any;
let versaoAna: string;

const req = (method: string, url: string, cookie?: string, payload?: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method: method as any, url, payload: payload as object, headers: { ...(cookie ? { cookie } : {}), ...headers } });

before(async () => {
  ligarEmailFalso();
  app = await startApp();
  admin = await login(app, ADMIN.email, ADMIN.password);
  ana = await cadastrar(app, 'ana@exemplo.com', 'senha-da-ana-1', 'Ana');
  beto = await cadastrar(app, 'beto@exemplo.com', 'senha-do-beto-1', 'Beto');
  wsAdmin = (await eu(app, admin)).workspaces[0].id;
  wsAna = (await eu(app, ana)).workspaces[0].id;
  wsBeto = (await eu(app, beto)).workspaces[0].id;

  mockAna = await createEndpoint(app, ana, { name: 'Clientes da Ana', path: '/clientes', mode: 'static', staticResponse: { dono: 'ana' }, schema: {}, workspaceId: wsAna });
  // Uma alteração, para existir uma versão no histórico.
  await req('PUT', `/_admin/endpoints/${mockAna.id}`, ana, { name: 'Clientes da Ana (v2)' });
  versaoAna = (await req('GET', `/_admin/endpoints/${mockAna.id}/versions`, ana)).json()[0].id;
  await req('GET', `/w/${wsAna}/clientes`); // um log
});

after(async () => app.close());

describe('isolamento dos dados por dono', () => {
  it('cada conta só lista os próprios workspaces', async () => {
    assert.deepEqual((await req('GET', '/_admin/workspaces', ana)).json().map((w: any) => w.id), [wsAna]);
    assert.deepEqual((await req('GET', '/_admin/workspaces', beto)).json().map((w: any) => w.id), [wsBeto]);
    assert.ok(![wsAna, wsBeto].includes(wsAdmin));
  });

  it('nenhuma rota do painel deixa o Beto ler ou alterar o que é da Ana (nem do administrador)', async () => {
    const corpoMock = { name: 'Invasor', path: '/invasor', schema: { a: 1 } };
    const arquivo = { format: 'mockforge-workspace', version: 1, endpoints: [corpoMock] };
    for (const [ws, dono] of [[wsAna, 'Ana'], [wsAdmin, 'administrador']] as const) {
      const alvo = ws === wsAna ? mockAna.id : (await req('GET', `/_admin/endpoints?workspaceId=${wsAdmin}`, admin)).json()[0].id;
      const tentativas: Array<[string, string, unknown?]> = [
        ['GET', `/_admin/endpoints?workspaceId=${ws}`],
        ['GET', `/_admin/endpoints/${alvo}`],
        ['POST', '/_admin/endpoints', { ...corpoMock, workspaceId: ws }],
        ['PUT', `/_admin/endpoints/${alvo}`, { name: 'Tomado' }],
        ['DELETE', `/_admin/endpoints/${alvo}`],
        ['GET', `/_admin/endpoints/${alvo}/versions`],
        ['POST', `/_admin/endpoints/${alvo}/reset-state`],
        ['GET', `/_admin/stats?workspaceId=${ws}`],
        ['GET', `/_admin/logs?workspaceId=${ws}`],
        ['GET', `/_admin/logs?endpointId=${alvo}`],
        ['DELETE', `/_admin/logs?workspaceId=${ws}`],
        ['DELETE', `/_admin/logs?endpointId=${alvo}`],
        ['GET', `/_admin/workspaces/${ws}/export`],
        ['POST', `/_admin/workspaces/${ws}/import`, arquivo],
        ['GET', `/_admin/workspaces/${ws}/openapi.json`],
        ['GET', `/_admin/workspaces/${ws}/members`],
        ['POST', `/_admin/workspaces/${ws}/members`, { email: 'beto@exemplo.com' }],
        ['DELETE', `/_admin/workspaces/${ws}/members/qualquer`],
        ['POST', `/_admin/workspaces/${ws}/apikey`, { action: 'generate' }],
        ['DELETE', `/_admin/workspaces/${ws}`]
      ];
      if (ws === wsAna) {
        tentativas.push(['GET', `/_admin/endpoints/${alvo}/versions/${versaoAna}`], ['POST', `/_admin/endpoints/${alvo}/versions/${versaoAna}/restore`]);
      }
      for (const [method, url, payload] of tentativas) {
        const res = await req(method, url, beto, payload);
        assert.equal(res.statusCode, 403, `${method} ${url} (workspace de ${dono}) respondeu ${res.statusCode}: ${res.body}`);
      }
    }
    // Nada mudou no que é da Ana.
    const depois = (await req('GET', `/_admin/endpoints/${mockAna.id}`, ana)).json();
    assert.equal(depois.name, 'Clientes da Ana (v2)');
    assert.equal((await req('GET', `/_admin/endpoints?workspaceId=${wsAna}`, ana)).json().length, 1);
    assert.equal((await eu(app, ana)).workspaces[0].hasApiKey, false);
  });

  it('o Beto não move um mock dele para o workspace da Ana', async () => {
    const meu = await createEndpoint(app, beto, { name: 'Do Beto', path: '/do-beto', schema: { a: 1 }, workspaceId: wsBeto });
    const res = await req('PUT', `/_admin/endpoints/${meu.id}`, beto, { workspaceId: wsAna });
    assert.equal(res.statusCode, 403);
    assert.equal((await req('GET', `/_admin/endpoints/${meu.id}`, beto)).json().workspaceId, wsBeto);
  });

  it('rotas de administrador negadas à conta comum', async () => {
    const idAna = (await eu(app, ana)).user.id;
    for (const [method, url, payload] of [
      ['GET', '/_admin/users'],
      ['POST', '/_admin/users', { name: 'X', email: 'x@exemplo.com', password: 'senha-x-123', role: 'admin' }],
      ['DELETE', `/_admin/users/${idAna}`],
      ['PUT', `/_admin/users/${idAna}/status`, { disabled: true }],
      ['PUT', `/_admin/users/${idAna}/password`, { newPassword: 'tomada-123' }]
    ] as Array<[string, string, unknown?]>) {
      assert.equal((await req(method, url, beto, payload)).statusCode, 403, `${method} ${url}`);
    }
    await login(app, 'ana@exemplo.com', 'senha-da-ana-1'); // a senha da Ana continua a mesma
  });

  it('numa instância aberta, a conta comum não põe outra pessoa no próprio workspace (nem descobre quem tem conta)', async () => {
    const existe = await req('POST', `/_admin/workspaces/${wsBeto}/members`, beto, { email: 'ana@exemplo.com' });
    const naoExiste = await req('POST', `/_admin/workspaces/${wsBeto}/members`, beto, { email: 'ninguem@exemplo.com' });
    assert.equal(existe.statusCode, 403);
    assert.deepEqual(existe.json(), naoExiste.json(), 'a resposta é a mesma exista ou não a conta');
    assert.deepEqual((await req('GET', '/_admin/workspaces', ana)).json().map((w: any) => w.id), [wsAna]);
  });

  it('usuário criado pelo administrador entra no workspace do administrador, não no de outra conta', async () => {
    const res = await req('POST', '/_admin/users', admin, { name: 'Colega', email: 'colega@exemplo.com', password: 'senha-colega-1' });
    assert.equal(res.statusCode, 201, res.body);
    const colega = await login(app, 'colega@exemplo.com', 'senha-colega-1');
    assert.deepEqual((await eu(app, colega)).workspaces.map((w: any) => w.id), [wsAdmin]);
  });

  it('a conta comum não apaga o único workspace dela', async () => {
    const res = await req('DELETE', `/_admin/workspaces/${wsBeto}`, beto);
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /seu único workspace/);
  });
});

describe('endereço dos mocks por workspace', () => {
  it('o mock da conta comum responde só em /w/<workspace>/..., nunca na raiz', async () => {
    const proprio = await req('GET', `/w/${wsAna}/clientes`);
    assert.equal(proprio.statusCode, 200);
    assert.deepEqual(proprio.json(), { dono: 'ana' });
    assert.equal((await req('GET', '/clientes')).statusCode, 404, 'na raiz não existe');
    assert.equal((await req('GET', `/w/${wsBeto}/clientes`)).statusCode, 404, 'no endereço de outro workspace também não');
  });

  it('o mesmo caminho em dois workspaces: cada um responde o seu, sem um passar na frente do outro', async () => {
    // O do Beto é mais específico (mesma rota + query) e mais novo: no roteamento global ele poderia ganhar.
    await createEndpoint(app, beto, { name: 'Clientes do Beto', path: '/clientes', mode: 'static', staticResponse: { dono: 'beto' }, schema: {}, workspaceId: wsBeto });
    await createEndpoint(app, beto, { name: 'Clientes do Beto (query)', path: '/clientes?x=1', mode: 'static', staticResponse: { dono: 'beto-query' }, schema: {}, workspaceId: wsBeto });
    assert.deepEqual((await req('GET', `/w/${wsAna}/clientes?x=1`)).json(), { dono: 'ana' });
    assert.deepEqual((await req('GET', `/w/${wsBeto}/clientes`)).json(), { dono: 'beto' });
    assert.deepEqual((await req('GET', `/w/${wsBeto}/clientes?x=1`)).json(), { dono: 'beto-query' });
  });

  it('a conta comum não toma nem atravessa um caminho da raiz (onde ficam os mocks do administrador)', async () => {
    await createEndpoint(app, admin, { name: 'Da casa', path: '/casa/pedidos', mode: 'static', staticResponse: { dono: 'casa' }, schema: {}, workspaceId: wsAdmin });
    // Mesma rota, com query (mais específica), e uma rota que a casa ainda não tem.
    await createEndpoint(app, beto, { name: 'Sombra', path: '/casa/pedidos?x=1', mode: 'static', staticResponse: { dono: 'beto' }, schema: {}, workspaceId: wsBeto });
    await createEndpoint(app, beto, { name: 'Posse', path: '/casa/novo', mode: 'static', staticResponse: { dono: 'beto' }, schema: {}, workspaceId: wsBeto });
    assert.deepEqual((await req('GET', '/casa/pedidos?x=1')).json(), { dono: 'casa' });
    assert.equal((await req('GET', '/casa/novo')).statusCode, 404);
    // O administrador continua com os dois endereços: a raiz e o prefixado.
    assert.deepEqual((await req('GET', `/w/${wsAdmin}/casa/pedidos`)).json(), { dono: 'casa' });
  });

  it('a chave de API de um workspace não abre o de outro', async () => {
    const chave = (await req('POST', `/_admin/workspaces/${wsAna}/apikey`, ana, { action: 'generate' })).json().apiKey;
    const chaveBeto = (await req('POST', `/_admin/workspaces/${wsBeto}/apikey`, beto, { action: 'generate' })).json().apiKey;
    assert.equal((await req('GET', `/w/${wsAna}/clientes`)).statusCode, 401);
    assert.equal((await req('GET', `/w/${wsAna}/clientes`, undefined, undefined, { 'x-api-key': chaveBeto })).statusCode, 401);
    assert.equal((await req('GET', `/w/${wsAna}/clientes`, undefined, undefined, { 'x-api-key': chave })).statusCode, 200);
    await req('POST', `/_admin/workspaces/${wsAna}/apikey`, ana, { action: 'revoke' });
    await req('POST', `/_admin/workspaces/${wsBeto}/apikey`, beto, { action: 'revoke' });
  });

  it('workspace novo da conta comum nasce fora da raiz; o do administrador, na raiz', async () => {
    const daAna = (await req('POST', '/_admin/workspaces', ana, { name: 'Segundo' })).json();
    assert.equal(daAna.mockBasePath, `/w/${daAna.id}`);
    const doAdmin = (await req('POST', '/_admin/workspaces', admin, { name: 'Outro da casa' })).json();
    assert.equal(doAdmin.mockBasePath, '');
  });

  it('a especificação OpenAPI aponta para PUBLIC_URL e para o endereço do workspace, não para o cabeçalho Host', async () => {
    const spec = (await req('GET', `/_admin/workspaces/${wsAna}/openapi.json`, ana, undefined, { host: 'atacante.exemplo' })).json();
    assert.deepEqual(spec.servers, [{ url: `https://mock.exemplo/w/${wsAna}` }]);
    const daCasa = (await req('GET', `/_admin/workspaces/${wsAdmin}/openapi.json`, admin, undefined, { host: 'atacante.exemplo' })).json();
    assert.deepEqual(daCasa.servers, [{ url: 'https://mock.exemplo' }]);
  });
});

describe('moderação pelo administrador', () => {
  it('lista as contas com o estado e o quanto ocupam', async () => {
    const lista = (await req('GET', '/_admin/users', admin)).json();
    const daAna = lista.find((u: any) => u.email === 'ana@exemplo.com');
    assert.equal(daAna.role, 'user');
    assert.equal(daAna.emailVerified, 1);
    assert.equal(daAna.disabledAt, null);
    assert.equal(daAna.ssoLinked, 0);
    assert.equal(daAna.workspaceCount, 2);
    assert.equal(daAna.endpointCount, 1);
    assert.ok(!('password' in daAna) && !('ssoSub' in daAna), 'sem hash de senha nem sub do SSO na lista');
  });

  it('conta desativada: a sessão cai, não entra de novo e os mocks dela saem do ar; reativada, volta', async () => {
    const idAna = (await eu(app, ana)).user.id;
    const idAdmin = (await eu(app, admin)).user.id;
    assert.equal((await req('PUT', `/_admin/users/${idAdmin}/status`, admin, { disabled: true })).statusCode, 400, 'não desativa a si mesmo');
    assert.equal((await req('PUT', '/_admin/users/nao-existe/status', admin, { disabled: true })).statusCode, 404);

    assert.equal((await req('PUT', `/_admin/users/${idAna}/status`, admin, { disabled: true })).statusCode, 200);
    assert.equal((await req('GET', '/_admin/auth/me', ana)).statusCode, 401);
    const entrar = await req('POST', '/_admin/auth/login', undefined, { email: 'ana@exemplo.com', password: 'senha-da-ana-1' });
    assert.equal(entrar.statusCode, 401);
    assert.equal(entrar.json().error, 'Credenciais inválidas.', 'a mesma resposta de senha errada');
    assert.equal((await req('GET', `/w/${wsAna}/clientes`)).statusCode, 404);
    assert.ok((await req('GET', '/_admin/users', admin)).json().find((u: any) => u.id === idAna).disabledAt);

    assert.equal((await req('PUT', `/_admin/users/${idAna}/status`, admin, { disabled: false })).statusCode, 200);
    ana = await login(app, 'ana@exemplo.com', 'senha-da-ana-1');
    assert.equal((await req('GET', `/w/${wsAna}/clientes`)).statusCode, 200);
  });

  it('remover uma conta apaga os workspaces e os mocks dela, e só os dela', async () => {
    const idBeto = (await eu(app, beto)).user.id;
    assert.equal((await req('GET', `/w/${wsBeto}/clientes`)).statusCode, 200);
    assert.equal((await req('DELETE', `/_admin/users/${idBeto}`, admin)).statusCode, 200);
    assert.equal((await req('GET', `/w/${wsBeto}/clientes`)).statusCode, 404);
    assert.equal((await req('GET', `/_admin/endpoints?workspaceId=${wsBeto}`, admin)).json().length, 0);
    assert.equal((await req('GET', `/w/${wsAna}/clientes`)).statusCode, 200);
    assert.equal((await req('GET', '/casa/pedidos')).statusCode, 200);
  });
});

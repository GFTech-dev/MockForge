import { ADMIN, createEndpoint, defaultWorkspaceId, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { fakerPT_BR } from '@faker-js/faker';
import { CARGOS, DEPARTAMENTOS, generateCNPJ, generateCPF, generateMockFromTemplate, TemplateTooLargeError } from '../src/engine/mockGenerator';
import { compileRoute, findBestMatch } from '../src/engine/routeMatcher';
import { getDb } from '../src/db/database';

function validCpf(cpf: string) {
  const d = cpf.replace(/\D/g, '').split('').map(Number);
  if (d.length !== 11 || d.every((x) => x === d[0])) return false;
  const dv = (n: number) => {
    const sum = d.slice(0, n).reduce((acc, x, i) => acc + x * (n + 1 - i), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(9) === d[9] && dv(10) === d[10];
}

function validCnpj(cnpj: string) {
  const d = cnpj.replace(/\D/g, '').split('').map(Number);
  if (d.length !== 14) return false;
  const dv = (n: number) => {
    const weights = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = d.slice(0, n).reduce((acc, x, i) => acc + x * weights[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === d[12] && dv(13) === d[13];
}

describe('documentos brasileiros (#31)', () => {
  it('CPF e CNPJ gerados passam na validação módulo 11', () => {
    for (let i = 0; i < 300; i++) {
      assert.ok(validCpf(generateCPF(false)));
      assert.ok(validCnpj(generateCNPJ(false)));
    }
    assert.match(generateCPF(true), /^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
    assert.match(generateCNPJ(true), /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
  });
});

describe('chaves comuns em português', () => {
  const latim = new Set(fakerPT_BR.definitions.lorem?.word ?? []);
  const soLatim = (v: unknown) => typeof v === 'string' && v.split(' ').every((w) => latim.has(w));

  it('cargo, departamento, categoria, salário, cidade, estado, CEP e endereço deixam de sair em latim', () => {
    for (let i = 0; i < 50; i++) {
      const out = generateMockFromTemplate({
        cargo: 'Analista',
        profissao: 'x',
        departamento: 'Tecnologia',
        categoria: 'Eletrônicos',
        salario: 5000,
        salarioBase: '5000.00',
        cidade: 'x',
        estado: 'São Paulo',
        enderecoEstado: 'SP',
        uf: 'x',
        cep: '00000-000',
        enderecoCep: '01310100',
        endereco: 'x',
        logradouro: 'x',
        bairro: 'x',
        complemento: 'x',
        pais: 'x'
      });
      assert.ok(CARGOS.includes(out.cargo));
      assert.ok(CARGOS.includes(out.profissao));
      assert.ok(DEPARTAMENTOS.includes(out.departamento));
      assert.ok(fakerPT_BR.definitions.commerce?.department.includes(out.categoria));
      assert.equal(typeof out.salario, 'number');
      assert.ok(out.salario >= 1500 && out.salario <= 25000);
      assert.equal(Number(out.salario.toFixed(2)), out.salario, 'no máximo dois decimais');
      assert.match(out.salarioBase, /^\d+\.\d{2}$/);
      assert.match(out.uf, /^[A-Z]{2}$/);
      assert.match(out.enderecoEstado, /^[A-Z]{2}$/);
      assert.ok(out.estado.length > 2, 'exemplo por extenso gera o nome do estado');
      assert.match(out.cep, /^\d{5}-\d{3}$/);
      assert.match(out.enderecoCep, /^\d{8}$/, 'exemplo só com dígitos gera CEP sem hífen');
      assert.match(out.endereco, /^.+, \d+$/);
      for (const chave of ['cidade', 'estado', 'logradouro', 'bairro', 'complemento', 'pais']) {
        assert.ok(!soLatim(out[chave]), `${chave} saiu em latim: ${out[chave]}`);
      }
    }
  });

  it('o salário numérico tem centavos', () => {
    const salarios = Array.from({ length: 50 }, () => generateMockFromTemplate({ salario: 1 }).salario);
    assert.ok(salarios.some((s) => !Number.isInteger(s)));
  });

  it('chaves que já tinham regra continuam como antes', () => {
    for (let i = 0; i < 50; i++) {
      const out = generateMockFromTemplate({ valorSalario: 1, estadoCivil: 'x', cpf: '000.000.000-00', ativo: true, nomeCidade: 'x' });
      assert.ok(out.valorSalario >= 10 && out.valorSalario <= 2000, 'valor* segue a regra de preço');
      assert.ok(soLatim(out.estadoCivil), 'estadoCivil não é estado');
      assert.ok(validCpf(out.cpf));
      assert.equal(typeof out.ativo, 'boolean');
      assert.ok(!CARGOS.includes(out.nomeCidade) && !soLatim(out.nomeCidade));
    }
  });
});

describe('regra de preço por palavra da chave', () => {
  const ehPreco = (v: number) => v >= 10 && v <= 2000;

  it('chaves de preço continuam saindo como preço', () => {
    const chaves = ['valor', 'valorTotal', 'valorSalario', 'valorUnitario', 'valores', 'val', 'preco', 'precoUnitario', 'preço', 'price', 'unitPrice', 'amount', 'total', 'subtotal', 'totalPedido', 'value'];
    for (let i = 0; i < 30; i++) {
      const out = generateMockFromTemplate(Object.fromEntries(chaves.map((c) => [c, 1.5])));
      for (const c of chaves) assert.ok(ehPreco(out[c]), `${c} deveria ser preço: ${out[c]}`);
    }
  });

  it('chaves que só contêm "val" no meio deixam de virar preço', () => {
    const chaves = ['avaliacoes', 'avaliacao', 'intervalo', 'validade', 'valido', 'available', 'evaluation'];
    const amostras = Array.from({ length: 30 }, () => generateMockFromTemplate(Object.fromEntries(chaves.map((c) => [c, 7]))));
    for (const c of ['intervalo', 'validade', 'valido', 'available', 'evaluation']) {
      // sem regra, caem no inteiro genérico (100 a 99999); preço sai com centavos entre 10 e 2000
      assert.ok(amostras.every((o) => Number.isInteger(o[c]) && o[c] >= 100), `${c} não deveria ser preço`);
    }
  });

  it('avaliação e nota saem de 0 a 5, no tipo do exemplo', () => {
    for (let i = 0; i < 50; i++) {
      const out = generateMockFromTemplate({ avaliacoes: 4.8, avaliacao: 4, rating: 3.5, nota: 9.1, notaFiscal: 123, comentarioAvaliacao: 'Ótimo', avaliacaoMedia: '4.5' });
      for (const c of ['avaliacoes', 'rating', 'nota']) {
        assert.ok(out[c] >= 0 && out[c] <= 5 && Number(out[c].toFixed(1)) === out[c], `${c}: ${out[c]}`);
      }
      assert.ok(Number.isInteger(out.avaliacao) && out.avaliacao >= 0 && out.avaliacao <= 5, 'exemplo inteiro gera nota inteira');
      assert.match(out.avaliacaoMedia, /^[0-5]\.\d$/, 'exemplo numérico em texto gera nota em texto');
      assert.ok(out.notaFiscal >= 100, 'notaFiscal não é nota de avaliação');
      assert.ok(!/^[0-5]\.\d$/.test(out.comentarioAvaliacao), 'texto livre não vira nota');
    }
  });
});

describe('exemplos dos mocks de exemplo e do README', () => {
  it('data no exemplo gera data no mesmo formato, código em texto gera código e zipCode gera CEP', () => {
    for (let i = 0; i < 30; i++) {
      const out = generateMockFromTemplate({
        processadoEm: '2026-08-03T15:30:00.000Z',
        vencimento: '2026-08-03',
        codigoItem: 'ITEM-001',
        codigoBarras: '7891234567890',
        zipCode: '00000-000',
        postalCode: '00000-000',
        codigoPedido: 'PED-1',
        mensagem: 'Pedido processado'
      });
      assert.ok(!Number.isNaN(Date.parse(out.processadoEm)) && out.processadoEm.includes('T'));
      assert.match(out.vencimento, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(out.codigoItem, /^[A-Z0-9]{8}$/);
      assert.match(out.codigoBarras, /^\d{13}$/);
      assert.match(out.zipCode, /^\d{5}-\d{3}$/);
      assert.match(out.postalCode, /^\d{5}-\d{3}$/);
      assert.match(out.codigoPedido, /^[A-Z0-9]{5}$/, 'pedido segue a regra que já tinha');
      assert.doesNotMatch(out.mensagem, /^\d{4}-/, 'texto comum continua texto');
    }
  });
});

/** 5 níveis de arrays de 100 posições: 10^10 objetos sem o teto do gerador. */
function explosiveTemplate() {
  let t: any = { id: 1, nome: 'x' };
  for (let i = 0; i < 5; i++) {
    const inner = t;
    t = Array.from({ length: 100 }, (_, j) => (j === 0 ? inner : 0));
  }
  return t;
}

describe('gerador com teto (MOCKFORGE-4)', () => {
  it('modelo com explosão combinatória falha rápido com erro tratado', () => {
    const start = Date.now();
    assert.throws(() => generateMockFromTemplate(explosiveTemplate()), TemplateTooLargeError);
    assert.ok(Date.now() - start < 2000, 'deveria desistir em menos de 2 s');
  });

  it('aninhamento acima do limite também é recusado', () => {
    let deep: any = { folha: 1 };
    for (let i = 0; i < 40; i++) deep = { filho: deep };
    assert.throws(() => generateMockFromTemplate(deep), TemplateTooLargeError);
  });

  it('modelo normal continua igual', () => {
    const out = generateMockFromTemplate({ itens: [{ id: 1 }, 0, 0], dono: { nome: 'x' } });
    assert.equal(out.itens.length, 3);
    assert.equal(typeof out.dono.nome, 'string');
  });
});

describe('casamento de rotas', () => {
  const ep = (id: string, path: string, method = 'GET', mode = 'dynamic') => ({ id, path, method, mode });
  const q = (s = '') => new URLSearchParams(s);

  it('trata o caminho como texto, não como expressão regular', () => {
    const eps = [ep('a', '/api/v1.0/itens')];
    assert.ok(findBestMatch(eps, 'GET', '/api/v1.0/itens', q()));
    assert.equal(findBestMatch(eps, 'GET', '/api/v1X0/itens', q()), null);
    assert.doesNotThrow(() => compileRoute(ep('b', '/api/(*)+[')));
  });

  it('usa a query string para escolher o mock (#29)', () => {
    const eps = [ep('todos', '/usuarios'), ep('ativos', '/usuarios?status=ativo'), ep('inativos', '/usuarios?status=inativo')];
    assert.equal(findBestMatch(eps, 'GET', '/usuarios', q('status=ativo'))!.endpoint.id, 'ativos');
    assert.equal(findBestMatch(eps, 'GET', '/usuarios', q('status=inativo'))!.endpoint.id, 'inativos');
    assert.equal(findBestMatch(eps, 'GET', '/usuarios', q())!.endpoint.id, 'todos');
  });

  it('rota fixa vence rota com parâmetro', () => {
    const eps = [ep('param', '/usuarios/:id'), ep('fixa', '/usuarios/me')];
    assert.equal(findBestMatch(eps, 'GET', '/usuarios/me', q())!.endpoint.id, 'fixa');
    assert.equal(findBestMatch(eps, 'GET', '/usuarios/42', q())!.endpoint.id, 'param');
  });

  it('endpoint não-stateful só responde ao método configurado', () => {
    const eps = [ep('post', '/pedidos', 'POST')];
    assert.equal(findBestMatch(eps, 'GET', '/pedidos', q()), null);
    assert.ok(findBestMatch(eps, 'POST', '/pedidos', q()));
  });
});

describe('mocks em execução', () => {
  let app: FastifyInstance;
  let cookie: string;
  let wsId: string;

  before(async () => {
    app = await startApp();
    cookie = await login(app, ADMIN.email, ADMIN.password);
    wsId = await defaultWorkspaceId(app, cookie);
  });

  after(async () => {
    await app.close();
  });

  it('stateful com parâmetros aninhados separa os registros por pai (#28)', async () => {
    await createEndpoint(app, cookie, {
      name: 'Pedidos do usuário', path: '/api/usuarios/:userId/pedidos', mode: 'stateful',
      schema: { id: 'uuid', produto: 'x' }, workspaceId: wsId
    });

    const p1 = await app.inject({ method: 'POST', url: '/api/usuarios/1/pedidos', payload: { produto: 'Teclado' } });
    assert.equal(p1.statusCode, 201);
    const p2 = await app.inject({ method: 'POST', url: '/api/usuarios/2/pedidos', payload: { produto: 'Mouse' } });
    assert.equal(p2.statusCode, 201);

    const list1 = (await app.inject({ method: 'GET', url: '/api/usuarios/1/pedidos' })).json();
    assert.equal(list1.length, 1);
    assert.equal(list1[0].produto, 'Teclado');

    const pedidoId = p1.json().id;
    assert.equal((await app.inject({ method: 'GET', url: `/api/usuarios/1/pedidos/${pedidoId}` })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: `/api/usuarios/2/pedidos/${pedidoId}` })).statusCode, 404, 'o pedido do usuário 1 não aparece no usuário 2');

    const patched = await app.inject({ method: 'PATCH', url: `/api/usuarios/1/pedidos/${pedidoId}`, payload: { status: 'pago' } });
    assert.deepEqual({ produto: patched.json().produto, status: patched.json().status }, { produto: 'Teclado', status: 'pago' });

    const replaced = await app.inject({ method: 'PUT', url: `/api/usuarios/1/pedidos/${pedidoId}`, payload: { produto: 'Monitor' } });
    assert.equal(replaced.json().status, undefined, 'PUT substitui o registro');
    assert.equal(replaced.json().id, pedidoId);

    assert.equal((await app.inject({ method: 'DELETE', url: `/api/usuarios/1/pedidos/${pedidoId}` })).statusCode, 200);
    assert.equal((await app.inject({ method: 'DELETE', url: `/api/usuarios/1/pedidos/${pedidoId}` })).statusCode, 404);
  });

  it('o mock de exemplo stateful aceita POST na coleção', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/usuarios', payload: { nome: 'Ana' } });
    assert.equal(res.statusCode, 201);
  });

  it('aplica headers de resposta customizados (#30)', async () => {
    await createEndpoint(app, cookie, {
      name: 'Com headers', path: '/api/com-headers', schema: { ok: true }, workspaceId: wsId,
      responseHeaders: { 'X-Total-Count': '42', 'X-Rate-Limit-Remaining': '99' }
    });
    const res = await app.inject({ method: 'GET', url: '/api/com-headers' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-total-count'], '42');
    assert.equal(res.headers['x-rate-limit-remaining'], '99');
  });

  it('recusa headers proibidos ou com quebra de linha', async () => {
    const bad = await app.inject({
      method: 'POST', url: '/_admin/endpoints', headers: { cookie },
      payload: { name: 'x', path: '/x', schema: {}, workspaceId: wsId, responseHeaders: { 'Content-Length': '1' } }
    });
    assert.equal(bad.statusCode, 400);
  });

  it('recusa cabeçalhos que mexem na segurança da origem do painel (MOCKFORGE-1)', async () => {
    for (const header of ['Content-Security-Policy', 'Set-Cookie', 'x-content-type-options', 'Content-Security-Policy-Report-Only', 'Refresh', 'Service-Worker-Allowed']) {
      const res = await app.inject({
        method: 'POST', url: '/_admin/endpoints', headers: { cookie },
        payload: { name: 'x', path: '/x-proibido', schema: {}, workspaceId: wsId, responseHeaders: { [header]: 'a' } }
      });
      assert.equal(res.statusCode, 400, `${header} deveria ser recusado`);
    }
  });

  it('recusa cabeçalhos que valem para a origem inteira e WWW-Authenticate fora de Bearer (revisão M-2)', async () => {
    const criar = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST', url: '/_admin/endpoints', headers: { cookie },
        payload: { name: 'x', path: '/x-proibido-2', schema: {}, workspaceId: wsId, responseHeaders: headers }
      });
    const proibidos = ['NEL', 'Report-To', 'Reporting-Endpoints', 'Alt-Svc', 'Origin-Agent-Cluster', 'Permissions-Policy',
      'Document-Policy', 'Accept-CH', 'Critical-CH', 'X-XSS-Protection'];
    for (const header of proibidos) {
      assert.equal((await criar({ [header]: 'a' })).statusCode, 400, `${header} deveria ser recusado`);
    }
    assert.equal((await criar({ 'WWW-Authenticate': 'Basic realm="painel"' })).statusCode, 400);
    assert.equal((await criar({ 'WWW-Authenticate': 'Digest realm="x"' })).statusCode, 400);

    const bearer = await createEndpoint(app, cookie, {
      name: 'Bearer', path: '/api/precisa-token', statusCode: 401, schema: { erro: 'x' }, workspaceId: wsId,
      responseHeaders: { 'WWW-Authenticate': 'Bearer realm="api", error="invalid_token"' }
    });
    const res = await app.inject({ method: 'GET', url: '/api/precisa-token' });
    assert.equal(res.statusCode, 401);
    assert.match(String(res.headers['www-authenticate']), /^Bearer/);

    // Gravados antes da regra: filtrados na leitura.
    const db = await getDb();
    await db.run('UPDATE endpoints SET responseHeaders = ? WHERE id = ?', [
      JSON.stringify({ 'WWW-Authenticate': 'Basic realm="x"', 'Report-To': '{}', NEL: '{}', 'X-Ok': '1' }), bearer.id
    ]);
    const filtrada = await app.inject({ method: 'GET', url: '/api/precisa-token' });
    assert.equal(filtrada.headers['www-authenticate'], undefined);
    assert.equal(filtrada.headers['report-to'], undefined);
    assert.equal(filtrada.headers['nel'], undefined);
    assert.equal(filtrada.headers['x-ok'], '1');
  });

  it('resposta de mock sai com CSP sandbox e nosniff, mesmo com HTML (MOCKFORGE-1)', async () => {
    await createEndpoint(app, cookie, {
      name: 'HTML', path: '/pagina-maliciosa', mode: 'static', workspaceId: wsId, schema: {},
      staticResponse: JSON.stringify('<html><script>fetch("/_admin/users")</script></html>'),
      responseHeaders: { 'Content-Type': 'text/html' }
    });
    const res = await app.inject({ method: 'GET', url: '/pagina-maliciosa' });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-type']), /text\/html/);
    assert.match(String(res.headers['content-security-policy']), /^sandbox; default-src 'none'/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');

    const notFound = await app.inject({ method: 'GET', url: '/rota-que-nao-existe' });
    assert.equal(notFound.statusCode, 404);
    assert.match(String(notFound.headers['content-security-policy']), /^sandbox/);

    // O painel continua com a CSP normal.
    const panel = await app.inject({ method: 'GET', url: '/_admin/health' });
    assert.doesNotMatch(String(panel.headers['content-security-policy']), /sandbox/);
  });

  it('ignora cabeçalho proibido que já estava gravado no banco (MOCKFORGE-1)', async () => {
    const ep = await createEndpoint(app, cookie, { name: 'Antigo', path: '/api/antigo-com-cookie', schema: { a: 1 }, workspaceId: wsId });
    const db = await getDb();
    await db.run('UPDATE endpoints SET responseHeaders = ? WHERE id = ?', [
      JSON.stringify({ 'Set-Cookie': 'mf_session=do-atacante; Path=/_admin', 'Content-Security-Policy': "default-src *", 'X-Ok': '1' }), ep.id
    ]);
    const res = await app.inject({ method: 'GET', url: '/api/antigo-com-cookie' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['set-cookie'], undefined);
    assert.match(String(res.headers['content-security-policy']), /^sandbox/);
    assert.equal(res.headers['x-ok'], '1');
  });

  it('mock de workspace que não existe mais não é servido (MOCKFORGE-2)', async () => {
    const ep = await createEndpoint(app, cookie, { name: 'Órfão', path: '/api/orfao', schema: { a: 1 }, workspaceId: wsId });
    assert.equal((await app.inject({ method: 'GET', url: '/api/orfao' })).statusCode, 200);
    const db = await getDb();
    await db.run('UPDATE endpoints SET workspaceId = ? WHERE id = ?', ['workspace-apagado', ep.id]);
    assert.equal((await app.inject({ method: 'GET', url: '/api/orfao' })).statusCode, 404);
  });

  it('excluir o mock apaga os logs dele (MOCKFORGE-9)', async () => {
    const ep = await createEndpoint(app, cookie, { name: 'Com logs', path: '/api/com-logs', schema: { a: 1 }, workspaceId: wsId });
    await app.inject({ method: 'GET', url: '/api/com-logs' });
    const db = await getDb();
    const count = async () => (await db.get<{ n: number }>('SELECT COUNT(*) as n FROM request_logs WHERE endpointId = ?', [ep.id]))!.n;
    assert.equal(await count(), 1);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${ep.id}`, headers: { cookie } })).statusCode, 200);
    assert.equal(await count(), 0);
  });

  it('empate entre mocks iguais é decidido pelo mais antigo (MOCKFORGE-8)', async () => {
    const primeiro = await createEndpoint(app, cookie, { name: 'Primeiro', path: '/api/empate', mode: 'static', staticResponse: { quem: 1 }, schema: {}, workspaceId: wsId });
    const segundo = await createEndpoint(app, cookie, { name: 'Segundo', path: '/api/empate', mode: 'static', staticResponse: { quem: 2 }, schema: {}, workspaceId: wsId });
    const db = await getDb();
    await db.run('UPDATE endpoints SET createdAt = ? WHERE id = ?', ['2020-01-01 00:00:00', primeiro.id]);
    await db.run('UPDATE endpoints SET createdAt = ? WHERE id = ?', ['2030-01-01 00:00:00', segundo.id]);
    assert.equal((await app.inject({ method: 'GET', url: '/api/empate' })).json().quem, 1);
  });

  it('workspace com API key exige a chave', async () => {
    const ws = await app.inject({ method: 'POST', url: '/_admin/workspaces', headers: { cookie }, payload: { name: 'Protegido' } });
    const protectedWs = ws.json().id;
    await createEndpoint(app, cookie, { name: 'Protegido', path: '/api/protegido', schema: { a: 1 }, workspaceId: protectedWs });
    const key = (await app.inject({ method: 'POST', url: `/_admin/workspaces/${protectedWs}/apikey`, headers: { cookie }, payload: { action: 'generate' } })).json().apiKey;

    assert.equal((await app.inject({ method: 'GET', url: '/api/protegido' })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/api/protegido', headers: { 'x-api-key': 'errada' } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/api/protegido', headers: { 'x-api-key': key } })).statusCode, 200);
  });

  it('preview limita a quantidade e valida o corpo', async () => {
    const ok = await app.inject({ method: 'POST', url: '/_admin/preview', headers: { cookie }, payload: { schema: { cpf: '000' }, count: 3 } });
    assert.equal(ok.json().length, 3);
    assert.ok(ok.json().every((item: any) => validCpf(item.cpf)));
    const tooMany = await app.inject({ method: 'POST', url: '/_admin/preview', headers: { cookie }, payload: { schema: {}, count: 100000 } });
    assert.equal(tooMany.statusCode, 400);
  });

  it('mock e preview com modelo explosivo respondem erro claro sem travar (MOCKFORGE-4)', async () => {
    await createEndpoint(app, cookie, { name: 'Bomba', path: '/api/bomba', schema: explosiveTemplate(), workspaceId: wsId });
    const res = await app.inject({ method: 'GET', url: '/api/bomba' });
    assert.equal(res.statusCode, 500);
    assert.match(res.json().message, /grande demais/);

    const preview = await app.inject({ method: 'POST', url: '/_admin/preview', headers: { cookie }, payload: { schema: explosiveTemplate(), count: 1 } });
    assert.equal(preview.statusCode, 422);

    const spec = await app.inject({ method: 'GET', url: `/_admin/workspaces/${wsId}/openapi.json`, headers: { cookie } });
    assert.equal(spec.statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/healthz' })).statusCode, 200);
  });

  it('logs paginados com X-Total-Count (#23)', async () => {
    for (let i = 0; i < 3; i++) await app.inject({ method: 'GET', url: '/api/v1/produtos' });
    const res = await app.inject({ method: 'GET', url: `/_admin/logs?workspaceId=${wsId}&limit=2`, headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().length, 2);
    assert.ok(Number(res.headers['x-total-count']) >= 3);
  });

  it('OpenAPI inclui query, headers e rotas de item do stateful', async () => {
    const res = await app.inject({ method: 'GET', url: `/_admin/workspaces/${wsId}/openapi.json`, headers: { cookie } });
    const spec = res.json();
    assert.ok(spec.paths['/api/usuarios/{userId}/pedidos/{id}']);
    assert.ok(spec.paths['/api/com-headers'].get.responses['200'].headers['X-Total-Count']);
  });
});

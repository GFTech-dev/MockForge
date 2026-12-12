import './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { DEFAULT_TRUSTED_PROXIES, parseTrustProxy, type AppConfig } from '../src/config';
import { rateLimitKey } from '../src/rateLimit';

// IP real do cliente atrás do Traefik do cluster: o pod vê o IP do Traefik (rede de pods 10.42.0.0/16) e recebe
// X-Forwarded-For com o IP do cliente. Só esse proxy é confiável; de qualquer outra origem o cabeçalho é ignorado.

const TRAEFIK = '10.42.0.9';

/** App de teste com uma rota que devolve o IP visto e a chave do limite. */
async function appComRotaDeIp(config: Partial<AppConfig> = {}): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false, config });
  app.get('/__teste/ip', async (request) => ({ ip: request.ip, chave: rateLimitKey(request) }));
  await app.ready();
  return app;
}

let app: FastifyInstance;
let semProxy: FastifyInstance;

before(async () => {
  app = await appComRotaDeIp();
  semProxy = await appComRotaDeIp({ trustProxy: false });
});

after(async () => {
  await app.close();
  await semProxy.close();
});

const ipVisto = async (alvo: FastifyInstance, remoteAddress: string, headers: Record<string, string> = {}) =>
  (await alvo.inject({ method: 'GET', url: '/__teste/ip', remoteAddress, headers })).json().ip;

describe('IP real do cliente (TRUST_PROXY)', () => {
  it('TRUST_PROXY: vazio ou "true" = loopback + rede de pods; "false" = nenhum; lista = a lista', () => {
    assert.deepEqual(parseTrustProxy(undefined), DEFAULT_TRUSTED_PROXIES);
    assert.deepEqual(parseTrustProxy(''), ['loopback', '10.42.0.0/16']);
    assert.deepEqual(parseTrustProxy('true'), ['loopback', '10.42.0.0/16']);
    assert.equal(parseTrustProxy('false'), false);
    assert.deepEqual(parseTrustProxy(' 10.0.0.0/8, 192.168.1.10 ,'), ['10.0.0.0/8', '192.168.1.10']);
  });

  it('pelo Traefik (rede de pods), usa o IP do X-Forwarded-For', async () => {
    assert.equal(await ipVisto(app, TRAEFIK, { 'x-forwarded-for': '203.0.113.5' }), '203.0.113.5');
    assert.equal(await ipVisto(app, `::ffff:${TRAEFIK}`, { 'x-forwarded-for': '203.0.113.5' }), '203.0.113.5');
    assert.equal(await ipVisto(app, '127.0.0.1', { 'x-forwarded-for': '203.0.113.5' }), '203.0.113.5');
    // Vários valores: vale o último que não é de proxy confiável, nunca o primeiro (que o cliente escolhe).
    assert.equal(await ipVisto(app, TRAEFIK, { 'x-forwarded-for': '1.1.1.1, 203.0.113.5' }), '203.0.113.5');
    // Sem cabeçalho: o IP do socket.
    assert.equal(await ipVisto(app, TRAEFIK), TRAEFIK);
  });

  it('de origem não confiável, o X-Forwarded-For é ignorado', async () => {
    assert.equal(await ipVisto(app, '198.51.100.7', { 'x-forwarded-for': '203.0.113.5' }), '198.51.100.7');
    assert.equal(await ipVisto(app, '10.43.0.1', { 'x-forwarded-for': '203.0.113.5' }), '10.43.0.1', 'rede de serviços não é proxy');
    assert.equal(await ipVisto(semProxy, TRAEFIK, { 'x-forwarded-for': '203.0.113.5' }), TRAEFIK, 'TRUST_PROXY=false');
  });

  it('dois clientes atrás do mesmo Traefik caem em partições diferentes do limite', async () => {
    const pedir = (cliente: string) =>
      app.inject({ method: 'GET', url: '/__teste/ip', remoteAddress: TRAEFIK, headers: { 'x-forwarded-for': cliente } });
    const primeira = await pedir('203.0.113.10');
    assert.equal(primeira.json().chave, '203.0.113.10');
    for (let i = 1; i < 150; i++) assert.equal((await pedir('203.0.113.10')).statusCode, 200);
    assert.equal((await pedir('203.0.113.10')).statusCode, 429, 'o cliente A estourou o limite de 150/min');
    const outro = await pedir('203.0.113.11');
    assert.equal(outro.statusCode, 200, 'o cliente B segue livre');
    assert.equal(outro.json().chave, '203.0.113.11');
  });
});

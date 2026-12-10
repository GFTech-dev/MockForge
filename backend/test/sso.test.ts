process.env.PUBLIC_URL = 'https://mock.exemplo';
process.env.SSO_ISSUER = 'https://sso.exemplo';
process.env.SSO_CLIENT_ID = 'cliente';
process.env.SSO_CLIENT_SECRET = 'segredo';
process.env.SSO_PROJECT_ID = '123';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'crypto';
import { ADMIN, login, startApp } from './helpers';

// Provedor OIDC falso (sem rede): discovery, chaves, token e userinfo.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outra = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
let idClaims: Record<string, unknown> = {};
let chave = privateKey;
let userinfo: Record<string, unknown> = {};

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = (claims: Record<string, unknown>) => {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), chave).toString('base64url')}`;
};

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  if (url.endsWith('/.well-known/openid-configuration'))
    return ok({ issuer: 'https://sso.exemplo', authorization_endpoint: 'https://sso.exemplo/oauth/v2/authorize', token_endpoint: 'https://sso.exemplo/oauth/v2/token', userinfo_endpoint: 'https://sso.exemplo/oidc/v1/userinfo', jwks_uri: 'https://sso.exemplo/oauth/v2/keys' });
  if (url.endsWith('/oauth/v2/keys')) return ok({ keys: [jwk] });
  if (url.endsWith('/oauth/v2/token')) {
    assert.match(new Headers(init?.headers).get('authorization') ?? '', /^Basic /);
    return ok({ id_token: jwt(idClaims), access_token: 'at' });
  }
  if (url.endsWith('/oidc/v1/userinfo')) return ok(userinfo);
  return realFetch(input, init);
}) as typeof fetch;

const appPromise = startApp();
after(async () => (await appPromise).close());

/** Vai ao SSO e volta com o código; devolve a resposta do retorno. */
async function entrarPeloSso(claims: Record<string, unknown>, info: Record<string, unknown>, mexerNoState = false) {
  const app = await appPromise;
  const start = await app.inject({ method: 'GET', url: '/_admin/auth/sso/start' });
  assert.equal(start.statusCode, 302);
  const to = new URL(start.headers.location as string);
  const cookie = start.cookies.find((c) => c.name === 'mf_sso')!;
  idClaims = { iss: 'https://sso.exemplo', aud: ['cliente', '123'], sub: 'u1', nonce: to.searchParams.get('nonce'), exp: Math.floor(Date.now() / 1000) + 300, ...claims };
  userinfo = { sub: 'u1', ...info };
  const state = mexerNoState ? 'outro' : to.searchParams.get('state');
  return app.inject({ method: 'GET', url: `/_admin/auth/sso/callback?code=abc&state=${state}`, headers: { cookie: `mf_sso=${cookie.value}` } });
}

test('SSO: URL do provedor com PKCE e retorno no endereço público', async () => {
  const app = await appPromise;
  assert.deepEqual((await app.inject({ method: 'GET', url: '/_admin/auth/sso' })).json(), { enabled: true, only: false });
  const res = await app.inject({ method: 'GET', url: '/_admin/auth/sso/start' });
  const to = new URL(res.headers.location as string);
  assert.equal(to.origin + to.pathname, 'https://sso.exemplo/oauth/v2/authorize');
  assert.equal(to.searchParams.get('redirect_uri'), 'https://mock.exemplo/_admin/auth/sso/callback');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.match(to.searchParams.get('scope')!, /urn:zitadel:iam:org:project:id:123:aud/);
});

test('SSO: entra quem tem usuário com o mesmo e-mail verificado', async () => {
  const app = await appPromise;
  const res = await entrarPeloSso({}, { email: ADMIN.email.toUpperCase(), email_verified: true });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, 'https://mock.exemplo/');
  const sessao = res.cookies.find((c) => c.name === 'mf_session')!;
  const me = await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie: `mf_session=${sessao.value}` } });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.email, ADMIN.email);
});

test('SSO: recusa sem conta, e-mail não verificado, state trocado e assinatura de outra chave', async () => {
  const semConta = await entrarPeloSso({}, { email: 'ninguem@exemplo.com', email_verified: true });
  assert.equal(semConta.headers.location, 'https://mock.exemplo/?sso_erro=sem-conta');
  const naoVerificado = await entrarPeloSso({}, { email: ADMIN.email, email_verified: false });
  assert.equal(naoVerificado.headers.location, 'https://mock.exemplo/?sso_erro=email');
  const state = await entrarPeloSso({}, { email: ADMIN.email, email_verified: true }, true);
  assert.equal(state.headers.location, 'https://mock.exemplo/?sso_erro=sso');
  chave = outra.privateKey;
  const assinatura = await entrarPeloSso({}, { email: ADMIN.email, email_verified: true });
  chave = privateKey;
  assert.equal(assinatura.headers.location, 'https://mock.exemplo/?sso_erro=sso');
  assert.equal(assinatura.cookies.find((c) => c.name === 'mf_session'), undefined);
});

test('SSO: papel exigido e SSO_ONLY fechando a senha', async () => {
  process.env.SSO_REQUIRED_ROLE = 'admin';
  const sem = await entrarPeloSso({}, { email: ADMIN.email, email_verified: true });
  assert.equal(sem.headers.location, 'https://mock.exemplo/?sso_erro=sem-permissao');
  const com = await entrarPeloSso({ 'urn:zitadel:iam:org:project:roles': { admin: { '1': 'gftech' } } }, { email: ADMIN.email, email_verified: true });
  assert.equal(com.headers.location, 'https://mock.exemplo/');
  delete process.env.SSO_REQUIRED_ROLE;

  const app = await appPromise;
  await login(app, ADMIN.email, ADMIN.password); // a senha ainda funciona
  process.env.SSO_ONLY = 'true';
  const fechado = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: ADMIN.email, password: ADMIN.password } });
  assert.equal(fechado.statusCode, 403);
  delete process.env.SSO_ONLY;
});

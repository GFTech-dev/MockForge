// Provedor OIDC falso (sem rede) para os testes do SSO: discovery, chaves, token e userinfo.
// Importe antes de ./helpers: as variáveis do SSO precisam existir quando o app sobe.
process.env.PUBLIC_URL ??= 'https://mock.exemplo';
process.env.SSO_ISSUER ??= 'https://sso.exemplo';
process.env.SSO_CLIENT_ID ??= 'cliente';
process.env.SSO_CLIENT_SECRET ??= 'segredo';
process.env.SSO_PROJECT_ID ??= '123';

import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'crypto';
import type { FastifyInstance } from 'fastify';

export const PROJETO = process.env.SSO_PROJECT_ID!;
export const PUBLICO = process.env.PUBLIC_URL!;

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outra = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
let idClaims: Record<string, unknown> = {};
let userinfo: Record<string, unknown> = {};
let chave = privateKey;
/** O token do provedor falha com erro de rede (provedor fora do ar no meio da volta). */
let tokenForaDoAr = false;

/** Emissor que não responde: a discovery dele falha como o fetch do Node falha sem rede. */
export const EMISSOR_FORA_DO_AR = 'https://fora.exemplo';

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = (claims: Record<string, unknown>) => {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), chave).toString('base64url')}`;
};

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  if (new URL(url).origin === EMISSOR_FORA_DO_AR ||(tokenForaDoAr && url.endsWith('/oauth/v2/token'))) throw new TypeError('fetch failed');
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

/** A claim de papéis do Zitadel para um projeto (por padrão, o configurado em SSO_PROJECT_ID). */
export const papeis = (roles: string[], projeto: string = PROJETO) => ({
  [`urn:zitadel:iam:org:project:${projeto}:roles`]: Object.fromEntries(roles.map((r) => [r, { '1': 'gftech' }]))
});

export interface Pessoa {
  sub: string;
  email: string;
  /** email_verified do SSO (padrão: true). */
  verificado?: boolean;
  nome?: string;
  /** Claims extras do ID token (ex.: papeis([...])). */
  claims?: Record<string, unknown>;
  /** Claims extras do userinfo. */
  info?: Record<string, unknown>;
}

export interface Ida {
  /** Cookie da sessão de quem está vinculando a conta (usa /sso/link/start em vez de /sso/start). */
  vincular?: string;
  mexerNoState?: boolean;
  assinarComOutraChave?: boolean;
  /** Volta sem o cookie de estado (venceu enquanto a pessoa estava na tela do SSO). */
  semCookie?: boolean;
  /** O provedor sai do ar entre a ida e a volta (a troca do código falha com erro de rede). */
  tokenForaDoAr?: boolean;
  /** Roda entre a ida ao SSO e a volta (ex.: a pessoa sai do painel no meio do caminho). */
  antesDeVoltar?: () => Promise<unknown>;
}

/** Vai ao SSO e volta com o código; devolve a resposta do retorno (o redirecionamento final). */
export async function entrarPeloSso(app: FastifyInstance, pessoa: Pessoa, ida: Ida = {}) {
  const start = await app.inject({
    method: 'GET',
    url: ida.vincular ? '/_admin/auth/sso/link/start' : '/_admin/auth/sso/start',
    headers: ida.vincular ? { cookie: ida.vincular } : {}
  });
  assert.equal(start.statusCode, 302, start.body);
  const to = new URL(start.headers.location as string);
  const cookie = start.cookies.find((c) => c.name === 'mf_sso')!;
  idClaims = {
    iss: 'https://sso.exemplo', aud: ['cliente', PROJETO], sub: pessoa.sub, nonce: to.searchParams.get('nonce'),
    exp: Math.floor(Date.now() / 1000) + 300, ...pessoa.claims
  };
  userinfo = { sub: pessoa.sub, email: pessoa.email, email_verified: pessoa.verificado ?? true, name: pessoa.nome, ...pessoa.info };
  const state = ida.mexerNoState ? 'outro' : to.searchParams.get('state');
  await ida.antesDeVoltar?.();
  chave = ida.assinarComOutraChave ? outra.privateKey : privateKey;
  tokenForaDoAr = ida.tokenForaDoAr === true;
  try {
    return await app.inject({
      method: 'GET',
      url: `/_admin/auth/sso/callback?code=abc&state=${state}`,
      headers: ida.semCookie ? {} : { cookie: `mf_sso=${cookie.value}` }
    });
  } finally {
    chave = privateKey;
    tokenForaDoAr = false;
  }
}

type Retorno = Awaited<ReturnType<typeof entrarPeloSso>>;

/** Cookie da sessão aberta pelo retorno do SSO; null quando ele não abriu sessão. */
export function sessaoDe(res: Retorno): string | null {
  const cookie = res.cookies.find((c) => c.name === 'mf_session');
  return cookie?.value ? `mf_session=${cookie.value}` : null;
}

/** Motivo com que o retorno voltou ao painel (?erro= ou, no vínculo, ?sso_vinculo=); null quando entrou. */
export function motivoDe(res: Retorno): string | null {
  const to = new URL(res.headers.location as string);
  assert.equal(to.searchParams.has('sso_erro'), false, 'o motivo vai em ?erro=, não no antigo ?sso_erro=');
  return to.searchParams.get('erro') ?? to.searchParams.get('sso_vinculo');
}

import { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKeyInput } from 'crypto';
import { getDb } from '../db/database';
import { issueSession, SESSION_MAX_AGE_SECONDS } from './session';
import { clearAccountFailures, clearFailures } from './loginThrottle';
import { perClientMax } from '../rateLimit';

/**
 * Entrar no painel pelo SSO da casa (Zitadel, OIDC com código e PKCE), ao lado do e-mail e senha.
 * Liga com SSO_ISSUER, SSO_CLIENT_ID (+ SSO_CLIENT_SECRET) e PUBLIC_URL (endereço público do painel: o retorno
 * nunca sai dos cabeçalhos). Só entra quem já tem usuário com o mesmo e-mail (verificado no SSO): o administrador
 * cria o usuário como hoje. SSO_PROJECT_ID põe os papéis no token, SSO_REQUIRED_ROLE exige um papel e SSO_ONLY=true
 * fecha o login por senha. Retorno: {PUBLIC_URL}/_admin/auth/sso/callback.
 */
export interface SsoConfig {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  projectId: string | null;
  requiredRole: string | null;
  only: boolean;
  publicUrl: string;
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function ssoConfig(): SsoConfig | null {
  const issuer = opt(process.env.SSO_ISSUER)?.replace(/\/$/, '');
  const clientId = opt(process.env.SSO_CLIENT_ID);
  const publicUrl = opt(process.env.PUBLIC_URL)?.replace(/\/$/, '');
  if (!issuer || !clientId || !publicUrl || !/^https?:\/\/[^/\s]+$/.test(publicUrl)) return null;
  return {
    issuer,
    clientId,
    clientSecret: opt(process.env.SSO_CLIENT_SECRET),
    projectId: opt(process.env.SSO_PROJECT_ID),
    requiredRole: opt(process.env.SSO_REQUIRED_ROLE),
    only: process.env.SSO_ONLY === 'true',
    publicUrl,
  };
}

export const passwordClosed = () => ssoConfig()?.only === true;

const STATE_COOKIE = 'mf_sso';
const STATE_PATH = '/_admin/auth/sso';
const callbackUrl = (cfg: SsoConfig) => `${cfg.publicUrl}/_admin/auth/sso/callback`;
const b64 = (b: Buffer) => b.toString('base64url');

type Jwk = JsonWebKeyInput['key'] & { kid?: string };

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

let cache: { issuer: string; doc: Discovery; keys: Jwk[]; at: number } | null = null;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  // Provedor lento não segura o login por minutos: desiste em 10 s (o retorno cai em "?sso_erro=sso").
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`sso: ${new URL(url).pathname} ${r.status}`);
  return (await r.json()) as T;
}

export async function discovery(cfg: SsoConfig, refreshKeys = false) {
  if (!cache || cache.issuer !== cfg.issuer || Date.now() - cache.at > 3_600_000) {
    const doc = await getJson<Discovery>(`${cfg.issuer}/.well-known/openid-configuration`);
    if (doc.issuer.replace(/\/$/, '') !== cfg.issuer) throw new Error('sso: emissor diferente');
    cache = { issuer: cfg.issuer, doc, keys: [], at: Date.now() };
    refreshKeys = true;
  }
  if (refreshKeys) cache.keys = (await getJson<{ keys: Jwk[] }>(cache.doc.jwks_uri)).keys;
  return cache;
}

/** Confere a assinatura RS256 do ID token com as chaves do provedor (busca as chaves de novo se o kid for novo). */
async function verifyIdToken(cfg: SsoConfig, jwt: string): Promise<Record<string, unknown>> {
  const [h, p, s] = jwt.split('.');
  if (!h || !p || !s) throw new Error('sso: id_token malformado');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8')) as { alg?: string; kid?: string };
  if (header.alg !== 'RS256') throw new Error(`sso: algoritmo ${header.alg} não aceito`);
  let jwk = (await discovery(cfg)).keys.find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await discovery(cfg, true)).keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('sso: chave do token desconhecida');
  const ok = verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('sso: assinatura inválida');
  return JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
}

interface SsoState {
  state: string;
  verifier: string;
  nonce: string;
  exp: number;
}

/** Cookie de estado: JSON + HMAC com uma chave derivada do segredo das sessões (não é um token de sessão). */
const stateKey = (secret: string) => createHash('sha256').update(`mockforge-sso-state:${secret}`).digest();

function sealState(s: SsoState, secret: string): string {
  const body = b64(Buffer.from(JSON.stringify(s)));
  return `${body}.${b64(createHmac('sha256', stateKey(secret)).update(body).digest())}`;
}

function openState(raw: string | undefined, secret: string): SsoState | null {
  if (!raw) return null;
  const [body, mac] = raw.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', stateKey(secret)).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SsoState;
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/** Papéis do projeto: a claim do Zitadel é um objeto cujas chaves são os papéis; aceita também role/roles. */
export function rolesOf(claims: Record<string, unknown>): Set<string> {
  const roles = new Set<string>();
  for (const [k, v] of Object.entries(claims)) {
    const zitadel = k.startsWith('urn:zitadel:iam:org:project:') && k.endsWith(':roles');
    if (!zitadel && k !== 'role' && k !== 'roles') continue;
    if (typeof v === 'string') roles.add(v);
    else if (Array.isArray(v)) v.forEach((x) => typeof x === 'string' && roles.add(x));
    else if (v && typeof v === 'object') Object.keys(v).forEach((r) => roles.add(r));
  }
  return roles;
}

export async function ssoRoutes(fastify: FastifyInstance, opts: { cookieSecure: boolean; jwtSecret: string }) {
  const secure = (request: FastifyRequest) => opts.cookieSecure || request.protocol === 'https';

  fastify.get('/_admin/auth/sso', async () => {
    const cfg = ssoConfig();
    return { enabled: !!cfg, only: cfg?.only === true };
  });

  fastify.get('/_admin/auth/sso/start', { config: { rateLimit: { max: perClientMax(20), timeWindow: '1 minute' } } }, async (request, reply) => {
    const cfg = ssoConfig();
    if (!cfg) return reply.status(404).send({ error: 'SSO desligado.' });
    let doc: Discovery;
    try {
      doc = (await discovery(cfg)).doc;
    } catch (err) {
      request.log.warn({ err }, 'sso: discovery falhou');
      return reply.redirect(`${cfg.publicUrl}/?sso_erro=sso`);
    }
    const s: SsoState = { state: b64(randomBytes(24)), verifier: b64(randomBytes(32)), nonce: b64(randomBytes(24)), exp: Date.now() + 600_000 };
    const scopes = ['openid', 'profile', 'email'];
    if (cfg.projectId) scopes.push(`urn:zitadel:iam:org:project:id:${cfg.projectId}:aud`);
    const url = new URL(doc.authorization_endpoint);
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: cfg.clientId,
      redirect_uri: callbackUrl(cfg),
      scope: scopes.join(' '),
      state: s.state,
      nonce: s.nonce,
      code_challenge: b64(createHash('sha256').update(s.verifier).digest()),
      code_challenge_method: 'S256',
    }).toString();
    // Lax: o retorno do SSO é uma navegação GET vinda de outro site.
    reply.setCookie(STATE_COOKIE, sealState(s, opts.jwtSecret), { path: STATE_PATH, httpOnly: true, sameSite: 'lax', secure: secure(request), maxAge: 600 });
    return reply.redirect(url.toString());
  });

  fastify.get('/_admin/auth/sso/callback', { config: { rateLimit: { max: perClientMax(20), timeWindow: '1 minute' } } }, async (request, reply) => {
    const cfg = ssoConfig();
    if (!cfg) return reply.status(404).send({ error: 'SSO desligado.' });
    const back = (erro: string) => {
      reply.clearCookie(STATE_COOKIE, { path: STATE_PATH });
      return reply.redirect(`${cfg.publicUrl}/?sso_erro=${erro}`);
    };

    const q = request.query as { code?: string; state?: string };
    const s = openState(request.cookies[STATE_COOKIE], opts.jwtSecret);
    if (!s || !q.code || q.state !== s.state) return back('sso');

    let claims: Record<string, unknown>;
    try {
      const { doc } = await discovery(cfg);
      const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
      if (cfg.clientSecret) headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString('base64')}`;
      const tokens = await getJson<{ id_token?: string; access_token?: string }>(doc.token_endpoint, {
        method: 'POST',
        headers,
        body: new URLSearchParams({ grant_type: 'authorization_code', code: q.code, redirect_uri: callbackUrl(cfg), code_verifier: s.verifier, client_id: cfg.clientId }),
      });
      if (!tokens.id_token) throw new Error('sso: sem id_token');
      const id = await verifyIdToken(cfg, tokens.id_token);
      const aud = Array.isArray(id.aud) ? id.aud : [id.aud];
      if (String(id.iss).replace(/\/$/, '') !== cfg.issuer) throw new Error('sso: emissor diferente');
      if (!aud.includes(cfg.clientId)) throw new Error('sso: audiência diferente');
      if (id.nonce !== s.nonce) throw new Error('sso: nonce diferente');
      if (typeof id.exp !== 'number' || id.exp * 1000 < Date.now() - 60_000) throw new Error('sso: token vencido');
      let info: Record<string, unknown> = {};
      if (doc.userinfo_endpoint && tokens.access_token) {
        info = await getJson(doc.userinfo_endpoint, { headers: { authorization: `Bearer ${tokens.access_token}` } });
        if (info.sub && info.sub !== id.sub) throw new Error('sso: userinfo de outra pessoa');
      }
      claims = { ...id, ...info, roles_all: [...rolesOf(id), ...rolesOf(info)] };
    } catch (err) {
      request.log.warn({ err }, 'sso: retorno falhou');
      return back('sso');
    }

    if (cfg.requiredRole && !(claims.roles_all as string[]).includes(cfg.requiredRole)) return back('sem-permissao');
    const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    if (!email || !(claims.email_verified === true || claims.email_verified === 'true')) return back('email');

    const db = await getDb();
    const user = await db.get('SELECT * FROM users WHERE lower(email) = ?', [email]);
    if (!user) return back('sem-conta');
    await clearAccountFailures(db, user.id); // o SSO desbloqueia o login por senha da conta
    clearFailures(user.email);

    reply.clearCookie(STATE_COOKIE, { path: STATE_PATH });
    issueSession(fastify, reply, user, { secure: secure(request), maxAgeSeconds: SESSION_MAX_AGE_SECONDS.sso });
    return reply.redirect(`${cfg.publicUrl}/`);
  });
}

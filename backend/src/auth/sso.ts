import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, type JsonWebKeyInput } from 'crypto';
import { getDb, type Db } from '../db/database';
import { issueSession, SESSION_MAX_AGE_SECONDS } from './session';
import { clearAccountFailures, clearFailures } from './loginThrottle';
import { createAccount } from './accounts';
import { SESSION_USER_COLUMNS } from '../db/colunas';
import { perClientMax } from '../rateLimit';
import { publicBaseUrl } from '../publicUrl';
import { publicMode } from '../quotas';

/**
 * Entrar no painel pelo SSO da casa (Zitadel, OIDC com código e PKCE), ao lado do e-mail e senha.
 * Liga com SSO_ISSUER, SSO_CLIENT_ID (+ SSO_CLIENT_SECRET) e PUBLIC_URL (endereço público do painel: o retorno
 * nunca sai dos cabeçalhos). Retorno: {PUBLIC_URL}/_admin/auth/sso/callback.
 *
 * Quem entra:
 * - a conta já vinculada àquele usuário do SSO (users.ssoSub = `sub`), sempre a primeira a ser procurada;
 * - a conta local com o mesmo e-mail, se o SSO confirma o e-mail e o da conta local também está confirmado: ela
 *   fica vinculada nesse momento. Conta local com e-mail não confirmado nunca é assumida pela entrada do SSO;
 * - quem não tem conta, numa instância aberta (SIGNUP_ENABLED=true): ganha uma conta comum com o próprio workspace.
 *   Com o cadastro desligado só entra quem já tem conta, ou quem tem o papel de administrador do projeto.
 *
 * Papéis: lidos só das claims do projeto de SSO_PROJECT_ID. O papel SSO_ADMIN_ROLE (padrão "admin") dá o perfil de
 * administrador e a falta dele tira, a cada entrada pelo SSO. Sem SSO_PROJECT_ID nenhum papel é lido e o SSO não
 * muda o perfil de ninguém. SSO_REQUIRED_ROLE exige um papel para entrar e SSO_ONLY=true fecha o login por senha.
 * SSO_NAME é o nome do provedor nos botões ("Entrar com {SSO_NAME}"); padrão "SSO".
 *
 * A volta para a tela de entrar leva o motivo em `?erro=` (o painel ainda aceita o antigo `?sso_erro=`): `sso`,
 * `sso-expirado`, `sso-indisponivel`, `sem-permissao`, `email-nao-verificado`, `conta-desativada` e os próprios do
 * MockForge (`sem-conta`, `outra-conta`, `conta-nao-confirmada`). O vínculo, com a pessoa já logada, usa `?sso_vinculo=`.
 */
export interface SsoConfig {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  projectId: string | null;
  requiredRole: string | null;
  adminRole: string;
  only: boolean;
  /** Nome do provedor mostrado na tela (SSO_NAME). */
  name: string;
  publicUrl: string;
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

/** Nome do provedor nos botões quando SSO_NAME não é dado. */
export const DEFAULT_SSO_NAME = 'SSO';

export function ssoConfig(): SsoConfig | null {
  const issuer = opt(process.env.SSO_ISSUER)?.replace(/\/$/, '');
  const clientId = opt(process.env.SSO_CLIENT_ID);
  const publicUrl = publicBaseUrl();
  if (!issuer || !clientId || !publicUrl) return null;
  return {
    issuer,
    clientId,
    clientSecret: opt(process.env.SSO_CLIENT_SECRET),
    projectId: opt(process.env.SSO_PROJECT_ID),
    requiredRole: opt(process.env.SSO_REQUIRED_ROLE),
    adminRole: opt(process.env.SSO_ADMIN_ROLE) ?? 'admin',
    only: process.env.SSO_ONLY === 'true',
    name: opt(process.env.SSO_NAME)?.slice(0, 60) ?? DEFAULT_SSO_NAME,
    publicUrl,
  };
}

export const passwordClosed = () => ssoConfig()?.only === true;

/** O que a tela de entrar precisa saber do SSO (GET /_admin/auth/sso e GET /_admin/auth/config). */
export function publicSsoInfo() {
  const cfg = ssoConfig();
  return { enabled: !!cfg, only: cfg?.only === true, name: cfg?.name ?? DEFAULT_SSO_NAME };
}

/** Falha de rede ou de tempo ao falar com o provedor (e não uma resposta recusada): o SSO está fora do alcance. */
export function providerUnreachable(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  // O fetch do Node falha com TypeError("fetch failed") e a causa de rede (ECONNREFUSED, ENOTFOUND...) em `cause`.
  return err instanceof TypeError && err.message === 'fetch failed';
}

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
  // Provedor lento não segura o login por minutos: desiste em 10 s (o retorno cai em "?erro=sso-indisponivel").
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
  /** Fluxo de vínculo: a conta (e a versão das sessões dela) que estava logada quando o fluxo começou. */
  link?: { id: string; tv: number };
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

/**
 * Papéis do usuário no projeto configurado: só a claim `urn:zitadel:iam:org:project:<id do projeto>:roles` (um
 * objeto cujas chaves são os papéis). Claims de outros projetos, a genérica sem id e `role`/`roles` não contam: um
 * papel "admin" dado em outro projeto do mesmo SSO não vale aqui. Sem id de projeto, nenhum papel.
 */
export function rolesOf(claims: Record<string, unknown>, projectId: string | null): Set<string> {
  const roles = new Set<string>();
  if (!projectId) return roles;
  const v = claims[`urn:zitadel:iam:org:project:${projectId}:roles`];
  if (typeof v === 'string') roles.add(v);
  else if (Array.isArray(v)) v.forEach((x) => typeof x === 'string' && roles.add(x));
  else if (v && typeof v === 'object') Object.keys(v).forEach((r) => roles.add(r));
  return roles;
}

/**
 * Com o projeto configurado, o perfil acompanha o papel do SSO nos dois sentidos, a cada entrada: ganha
 * "admin" quem tem o papel de administrador e perde quem deixou de ter.
 */
async function syncRole(db: Db, cfg: SsoConfig, user: { id: string; role: string }, roles: Set<string>): Promise<string> {
  if (!cfg.projectId) return user.role;
  const role = roles.has(cfg.adminRole) ? 'admin' : 'user';
  if (role !== user.role) await db.run('UPDATE users SET role = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?', [role, user.id]);
  return role;
}

export async function ssoRoutes(fastify: FastifyInstance, opts: { cookieSecure: boolean; jwtSecret: string }) {
  const secure = (request: FastifyRequest) => opts.cookieSecure || request.protocol === 'https';

  fastify.get('/_admin/auth/sso', async () => publicSsoInfo());

  /** Manda o navegador ao SSO; com `link`, a volta vincula a conta logada em vez de abrir uma sessão. */
  /** `otherAccount`: a tela pediu "Entrar com outra conta" (quem voltou sem permissão): o provedor pergunta a conta. */
  const goToSso = async (request: FastifyRequest, reply: FastifyReply, link?: SsoState['link'], otherAccount = false) => {
    const cfg = ssoConfig();
    if (!cfg) return reply.status(404).send({ error: 'SSO desligado.' });
    let doc: Discovery;
    try {
      doc = (await discovery(cfg)).doc;
    } catch (err) {
      request.log.warn({ err }, 'sso: discovery falhou');
      return reply.redirect(`${cfg.publicUrl}/?${link ? 'sso_vinculo' : 'erro'}=sso-indisponivel`);
    }
    const s: SsoState = { state: b64(randomBytes(24)), verifier: b64(randomBytes(32)), nonce: b64(randomBytes(24)), exp: Date.now() + 600_000, link };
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
      ...(otherAccount ? { prompt: 'select_account' } : {}),
    }).toString();
    // Lax: o retorno do SSO é uma navegação GET vinda de outro site.
    reply.setCookie(STATE_COOKIE, sealState(s, opts.jwtSecret), { path: STATE_PATH, httpOnly: true, sameSite: 'lax', secure: secure(request), maxAge: 600 });
    return reply.redirect(url.toString());
  };

  const limited = { config: { rateLimit: { max: perClientMax(20), timeWindow: '1 minute' } } };

  fastify.get('/_admin/auth/sso/start', limited, (request, reply) =>
    goToSso(request, reply, undefined, (request.query as { conta?: string }).conta === 'outra')
  );

  // Vínculo explícito: só quem está logado começa (o cookie da sessão é SameSite=Strict, então outro site não
  // consegue abrir este endereço em nome da pessoa). A volta do SSO grava o `sub` nesta conta.
  fastify.get('/_admin/auth/sso/link/start', { ...limited, preHandler: [fastify.authenticate] }, (request, reply) =>
    goToSso(request, reply, { id: request.user.id, tv: Number(request.user.tv ?? 0) })
  );

  fastify.get('/_admin/auth/sso/callback', { config: { rateLimit: { max: perClientMax(20), timeWindow: '1 minute' } } }, async (request, reply) => {
    const cfg = ssoConfig();
    if (!cfg) return reply.status(404).send({ error: 'SSO desligado.' });
    const q = request.query as { code?: string; state?: string };
    const s = openState(request.cookies[STATE_COOKIE], opts.jwtSecret);
    // No fluxo de vínculo a pessoa já está logada: o motivo volta em ?sso_vinculo=, para o painel avisar.
    const back = (erro: string) => {
      reply.clearCookie(STATE_COOKIE, { path: STATE_PATH });
      return reply.redirect(`${cfg.publicUrl}/?${s?.link ? 'sso_vinculo' : 'erro'}=${erro}`);
    };
    // Sem o cookie de estado (10 minutos), a pessoa demorou na tela do SSO: o pedido venceu.
    if (!s) return back('sso-expirado');
    if (!q.code || q.state !== s.state) return back('sso');

    let claims: Record<string, unknown>;
    let roles: Set<string>;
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
      // O `sub` e os papéis vêm do ID token (assinado) e do userinfo do mesmo usuário; só do projeto configurado.
      claims = { ...id, ...info, sub: id.sub };
      roles = new Set([...rolesOf(id, cfg.projectId), ...rolesOf(info, cfg.projectId)]);
    } catch (err) {
      request.log.warn({ err }, 'sso: retorno falhou');
      return back(providerUnreachable(err) ? 'sso-indisponivel' : 'sso');
    }

    const sub = typeof claims.sub === 'string' ? claims.sub : '';
    if (!sub) return back('sso');
    if (cfg.requiredRole && !roles.has(cfg.requiredRole)) return back('sem-permissao');
    const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
    if (!email || !(claims.email_verified === true || claims.email_verified === 'true')) return back('email-nao-verificado');

    const db = await getDb();

    if (s.link) {
      // Vínculo: a conta é a que estava logada no começo do fluxo, com as sessões ainda valendo (sem logout nem
      // troca de senha no meio do caminho). O e-mail do SSO não precisa ser o mesmo da conta.
      const target = await db.get(`SELECT ${SESSION_USER_COLUMNS} FROM users WHERE id = ?`, [s.link.id]);
      if (!target || target.disabledAt || Number(target.tokenVersion ?? 0) !== s.link.tv) return back('sessao');
      const owner = await db.get<{ id: string }>('SELECT id FROM users WHERE ssoSub = ?', [sub]);
      if (owner && owner.id !== target.id) return back('ja-vinculado');
      if (target.ssoSub && target.ssoSub !== sub) return back('outra-conta');
      await db.run('UPDATE users SET ssoSub = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?', [sub, target.id]);
      await syncRole(db, cfg, target, roles);
      return back('ok');
    }

    // 1. Pelo `sub` gravado. 2. Pelo e-mail, só com os dois lados confirmados. 3. Conta nova, se a instância deixa.
    let user = await db.get(`SELECT ${SESSION_USER_COLUMNS} FROM users WHERE ssoSub = ?`, [sub]);
    if (!user) {
      const byEmail = await db.get(`SELECT ${SESSION_USER_COLUMNS} FROM users WHERE lower(email) = ?`, [email]);
      if (byEmail) {
        // Já é de outro usuário do SSO (que trocou de e-mail lá, por exemplo): não troca de dono pelo e-mail.
        if (byEmail.ssoSub) return back('outra-conta');
        // E-mail local não confirmado: a senha pode ter sido posta por outra pessoa. A entrada pelo SSO não assume
        // essa conta (nem herda a senha e os dados dela).
        if (!byEmail.emailVerified) return back('conta-nao-confirmada');
        if (byEmail.disabledAt) return back('conta-desativada');
        const linked = await db.run('UPDATE users SET ssoSub = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND ssoSub IS NULL', [sub, byEmail.id]);
        if (linked.changes !== 1) return back('sso');
        user = byEmail;
      } else {
        const isAdmin = Boolean(cfg.projectId) && roles.has(cfg.adminRole);
        if (!publicMode() && !isAdmin) return back('sem-conta');
        const name = [claims.name, claims.preferred_username].find((n): n is string => typeof n === 'string' && n.trim().length > 0)?.trim().slice(0, 255) ?? email;
        try {
          // Sem senha: entra só pelo SSO, até criar uma pela redefinição por e-mail.
          user = await createAccount(db, { name, email, passwordHash: '', role: isAdmin ? 'admin' : 'user', emailVerified: true, ssoSub: sub });
        } catch (err) {
          request.log.warn({ err }, 'sso: não foi possível criar a conta');
          return back('sso');
        }
      }
    }
    if (user.disabledAt) return back('conta-desativada');

    user.role = await syncRole(db, cfg, user, roles);
    await clearAccountFailures(db, user.id); // o SSO desbloqueia o login por senha da conta
    clearFailures(user.email);

    reply.clearCookie(STATE_COOKIE, { path: STATE_PATH });
    issueSession(fastify, reply, user, { secure: secure(request), maxAgeSeconds: SESSION_MAX_AGE_SECONDS.sso });
    return reply.redirect(`${cfg.publicUrl}/`);
  });
}

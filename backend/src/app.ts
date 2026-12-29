import Fastify, { FastifyInstance, FastifyReply, FastifyRequest, FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyJwt from '@fastify/jwt';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import path from 'path';
import fs from 'fs';
import { adminRoutes } from './routes/adminRoutes';
import { SESSION_COOKIE } from './auth/session';
import { workspaceRoutes } from './routes/workspaceRoutes';
import { accountRoutes, signupBlockedReason } from './routes/accountRoutes';
import { mailConfigError } from './mail';
import { passwordClosed, ssoConfig, ssoRoutes } from './auth/sso';
import { handleMockRequest } from './engine/routeHandler';
import { closeDb, getDb, storedJwtSecret } from './db/database';
import { loadConfig, type AppConfig } from './config';
import { perClientMax, rateLimitKey } from './rateLimit';
import { landingHtml } from './landing';
import { requestLogOptions } from './requestLog';

const CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

export async function buildApp(
  options: { logger?: boolean; logStream?: { write(line: string): void }; config?: Partial<AppConfig>; publicDir?: string } = {}
): Promise<FastifyInstance> {
  const config = { ...loadConfig(), ...options.config };
  // A URL registrada a cada requisição sai sem os valores da query string (veja requestLog.ts).
  const logger: FastifyServerOptions['logger'] = (options.logger ?? true) && { ...requestLogOptions, ...(options.logStream ? { stream: options.logStream } : {}) };
  const app = Fastify({ logger, trustProxy: config.trustProxy });
  if (!ssoConfig()) {
    // Padrão da casa: SSO nos apps internos. Só avisa; o login por senha continua funcionando.
    app.log.warn('SSO desligado (faltam SSO_ISSUER, SSO_CLIENT_ID ou PUBLIC_URL): o painel aceita só e-mail e senha.');
  } else if (!passwordClosed()) {
    app.log.warn('SSO ligado, mas o login por senha continua aberto (SSO_ONLY diferente de "true").');
  }
  // Vale com ou sem cadastro público: a redefinição de senha por e-mail também depende do envio.
  const emailErrado = mailConfigError();
  if (emailErrado) app.log.error(`Configuração do envio de e-mail errada, nenhum e-mail será enviado: ${emailErrado}.`);
  const semCadastro = signupBlockedReason();
  if (semCadastro) app.log.warn(`SIGNUP_ENABLED=true, mas o cadastro por e-mail e senha fica desligado: ${semCadastro}.`);

  const db = await getDb();
  const jwtSecret = config.jwtSecret || (await storedJwtSecret());
  // Postgres: devolve as conexões do pool ao desligar. (O SQLite em memória dos testes não pode ser fechado aqui.)
  if (db.driver === 'postgres') app.addHook('onClose', async () => closeDb());

  // CORS: as rotas públicas de mock aceitam qualquer origem; o painel /_admin só as origens de ALLOWED_ORIGIN
  // (sem ALLOWED_ORIGIN, nenhuma origem cross-site: o painel é servido pelo próprio backend, same-origin).
  await app.register(cors, {
    delegator: (request, callback) => {
      const url = request.url || '';
      if (!url.startsWith('/_admin')) {
        return callback(null, { origin: '*', methods: CORS_METHODS });
      }
      return callback(null, {
        origin: (origin, cb) => cb(null, Boolean(origin && config.adminAllowedOrigins.includes(origin))),
        credentials: true,
        methods: CORS_METHODS
      });
    }
  });

  // CSP explícita. O Monaco Editor vem empacotado com o painel (nada de CDN); estilos inline e workers via blob:
  // continuam liberados porque o Monaco os usa.
  await app.register(fastifyHelmet, {
    global: true,
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:'],
        workerSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
        formAction: ["'self'"]
      }
    },
    // O MockForge costuma rodar em http (localhost/rede interna): HSTS e upgrade forçado quebrariam o acesso.
    strictTransportSecurity: false
  });

  // Por cliente (IPv4 ou /64 do IPv6); folga quando o IP visto é privado, que atrás do proxy é o mesmo para todos.
  await app.register(fastifyRateLimit, {
    max: perClientMax(150),
    keyGenerator: rateLimitKey,
    timeWindow: '1 minute',
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      error: 'Too Many Requests',
      message: `Muitas requisições deste IP. Tente novamente em ${context.after}.`
    })
  });

  await app.register(fastifyCookie);
  await app.register(fastifyJwt, {
    secret: jwtSecret,
    cookie: { cookieName: SESSION_COOKIE, signed: false }
  });

  // A assinatura do token não basta: o usuário precisa existir e a versão das sessões dele (trocada na troca ou
  // redefinição de senha e no logout) precisa bater. Papel e e-mail vêm do banco, não do token.
  app.decorate('authenticate', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.status(401).send({ error: 'Não autorizado. Faça login novamente.' });
    }
    const user = await db.get<{ id: string; email: string; name: string; role: string; tokenVersion: number | null; disabledAt: string | null }>(
      'SELECT id, email, name, role, tokenVersion, disabledAt FROM users WHERE id = ?',
      [request.user.id]
    );
    const version = Number(user?.tokenVersion ?? 0);
    // Conta desativada pelo administrador: a sessão aberta cai na requisição seguinte.
    if (!user || user.disabledAt || version !== Number(request.user.tv ?? 0)) {
      return reply.status(401).send({ error: 'Sessão encerrada. Faça login novamente.' });
    }
    request.user = { id: user.id, email: user.email, name: user.name, role: user.role, tv: version };
  });

  // Sonda do Kubernetes (Pilar): sem banco nem autenticação.
  app.get('/healthz', async (_request, reply) => reply.type('text/plain').send('ok'));

  await app.register(adminRoutes, { cookieSecure: config.cookieSecure });
  await app.register(ssoRoutes, { cookieSecure: config.cookieSecure, jwtSecret });
  await app.register(accountRoutes);
  await app.register(workspaceRoutes);

  const publicPath = options.publicDir ?? path.join(__dirname, '../public');
  if (fs.existsSync(publicPath)) {
    await app.register(fastifyStatic, { root: publicPath, prefix: '/' });

    // LANDING_PAGE=true: a raiz sai com a meta que liga a página de apresentação (veja landing.ts). Desligada, nada
    // é registrado aqui e o index.html continua saindo pelo fastifyStatic, como sempre.
    const indexFile = path.join(publicPath, 'index.html');
    if (config.landingPage && fs.existsSync(indexFile)) {
      const html = landingHtml(fs.readFileSync(indexFile, 'utf8'), config.publicUrl);
      const serveLanding = async (_request: FastifyRequest, reply: FastifyReply) =>
        reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(html);
      app.get('/', serveLanding);
      app.get('/index.html', serveLanding);
    }
  }

  app.setNotFoundHandler(async (request, reply) => {
    if (request.url.startsWith('/_admin')) {
      return reply.status(404).send({ error: 'Admin route not found' });
    }
    return handleMockRequest(request, reply);
  });

  return app;
}

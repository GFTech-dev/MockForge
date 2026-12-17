import type { FastifyInstance, FastifyReply } from 'fastify';

export const SESSION_COOKIE = 'mf_session';

/** Duração da sessão: 7 dias no login por senha; 12 h no SSO (o papel no provedor é conferido de novo a cada login). */
export const SESSION_MAX_AGE_SECONDS = { password: 7 * 24 * 60 * 60, sso: 12 * 60 * 60 } as const;

export interface SessionSource {
  id: string;
  email: string;
  name: string;
  role: string;
  /** Versão das sessões do usuário (users.tokenVersion): incrementar derruba todos os tokens emitidos antes. */
  tokenVersion?: number | null;
}

/** Emite o token da sessão (com a versão atual do usuário) e grava o cookie httpOnly do painel. */
export function issueSession(
  fastify: FastifyInstance,
  reply: FastifyReply,
  user: SessionSource,
  opts: { secure: boolean; maxAgeSeconds: number }
) {
  const token = fastify.jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role, tv: Number(user.tokenVersion ?? 0) },
    { expiresIn: opts.maxAgeSeconds }
  );
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/_admin',
    httpOnly: true,
    sameSite: 'strict',
    secure: opts.secure,
    maxAge: opts.maxAgeSeconds
  });
}

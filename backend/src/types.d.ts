import '@fastify/jwt';
import 'fastify';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user' | string;
  /** Versão das sessões do usuário no momento do login (users.tokenVersion). */
  tv?: number;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: SessionUser;
    user: SessionUser;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

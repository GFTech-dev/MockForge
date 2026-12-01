import '@fastify/jwt';
import 'fastify';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user' | string;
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

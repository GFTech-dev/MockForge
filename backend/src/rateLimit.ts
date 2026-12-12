import type { FastifyRequest } from 'fastify';
import { clientKey, isSharedIp } from './net';

/**
 * Quantas vezes o limite por IP é afrouxado quando o IP visto é privado/loopback. Atrás do ingress sem TRUST_PROXY
 * (ou com o Service do Traefik em externalTrafficPolicy=Cluster) todos os clientes chegam com o IP do proxy/nó:
 * o limite normal viraria um limite global e derrubaria o painel e os mocks de todo mundo. O teto por conta do
 * login (auth/loginThrottle.ts) não depende de IP e continua valendo.
 */
const SHARED_IP_FACTOR = 10;

let warned = false;

/** Chave do limite por cliente: IPv4 inteiro ou o /64 do IPv6. */
export const rateLimitKey = (request: FastifyRequest) => clientKey(request.ip);

/** Limite por cliente que folga quando o IP é compartilhado (avisa no log uma vez). */
export function perClientMax(max: number) {
  return (request: FastifyRequest) => {
    if (!isSharedIp(request.ip)) return max;
    if (!warned) {
      warned = true;
      request.log.warn(
        { ip: request.ip },
        'Requisição com IP privado: se o MockForge está atrás de um proxy, ele pode estar vendo o IP do proxy/nó para todos. ' +
          `Os limites por IP ficam ${SHARED_IP_FACTOR}x mais folgados nesse caso. Confira TRUST_PROXY e o externalTrafficPolicy do ingress.`
      );
    }
    return max * SHARED_IP_FACTOR;
  };
}

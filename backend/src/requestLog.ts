import type { FastifyRequest } from 'fastify';

/**
 * A URL como vai para o log: os valores da query string saem redigidos. Ficam o caminho e os nomes dos parâmetros
 * (bastam para depurar um mock); o que alguém manda como valor (token de link antigo, `code` da volta do SSO, chave
 * passada na URL de um mock) não fica gravado no log.
 */
export function redactQuery(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  const query = url
    .slice(start + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      return eq === -1 ? pair : `${pair.slice(0, eq)}=[redigido]`;
    })
    .join('&');
  return `${url.slice(0, start)}?${query}`;
}

/** Opções do logger do Fastify: o mesmo registro de requisição do padrão, com a query string redigida. */
export const requestLogOptions = {
  serializers: {
    req(request: FastifyRequest) {
      return {
        method: request.method,
        url: redactQuery(request.url),
        version: request.headers?.['accept-version']?.toString(),
        host: request.host,
        remoteAddress: request.ip,
        remotePort: request.socket?.remotePort
      };
    }
  }
};

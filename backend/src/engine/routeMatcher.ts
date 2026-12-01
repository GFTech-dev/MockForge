/**
 * Casamento de rotas dos mocks.
 *
 * Caminho cadastrado: "/api/v1/usuarios/:userId/pedidos" (parâmetros com ":"), podendo terminar
 * com uma query obrigatória, ex.: "/api/v1/usuarios?status=ativo" (ou "?status" para só exigir a chave).
 *
 * Regras:
 * - o texto fixo é escapado (nada de expressão regular vinda do usuário);
 * - endpoints stateful respondem também em "<caminho>/:id" (item da coleção);
 * - quando várias rotas casam, vence a mais específica (mais trechos fixos, mais condições de query).
 */

export interface MatchableEndpoint {
  id: string;
  path: string;
  method: string;
  mode: string;
  workspaceId?: string | null;
}

export interface CompiledRoute {
  pathSegments: string[];
  paramNames: string[];
  query: Array<[string, string | null]>;
  base: RegExp;
  item: RegExp | null;
  staticSegments: number;
  lastSegmentIsParam: boolean;
}

export interface RouteMatch<T extends MatchableEndpoint = MatchableEndpoint> {
  endpoint: T;
  params: Record<string, string>;
  /** Valor do segmento extra quando a requisição veio em "<caminho>/:id" de um endpoint stateful. */
  itemId?: string;
  score: number;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PARAM = /^:[a-zA-Z0-9_]+$/;
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function compileRoute(ep: MatchableEndpoint): CompiledRoute {
  const [rawPath, rawQuery = ''] = ep.path.trim().split('?');
  const pathSegments = rawPath.split('/').filter(Boolean);
  const paramNames: string[] = [];

  const pattern = pathSegments
    .map((seg) => {
      if (PARAM.test(seg)) {
        paramNames.push(seg.slice(1));
        return '([^/]+)';
      }
      return escapeRegex(seg);
    })
    .join('/');

  const query: Array<[string, string | null]> = [];
  for (const pair of rawQuery.split('&').filter(Boolean)) {
    const [k, v] = pair.split('=');
    query.push([decode(k), v === undefined ? null : decode(v)]);
  }

  const prefix = pattern ? `^/${pattern}` : '^';
  return {
    pathSegments,
    paramNames,
    query,
    base: new RegExp(`${prefix}/?$`),
    item: ep.mode === 'stateful' ? new RegExp(`${prefix}/([^/]+)/?$`) : null,
    staticSegments: pathSegments.filter((s) => !PARAM.test(s)).length,
    lastSegmentIsParam: pathSegments.length > 0 && PARAM.test(pathSegments[pathSegments.length - 1])
  };
}

const STATEFUL_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

function methodAccepts(ep: MatchableEndpoint, method: string): boolean {
  if (ep.method === 'ALL' || ep.method === method) return true;
  return ep.mode === 'stateful' && STATEFUL_METHODS.has(method);
}

function queryAccepts(route: CompiledRoute, query: URLSearchParams): boolean {
  return route.query.every(([key, expected]) => {
    if (!query.has(key)) return false;
    return expected === null || query.getAll(key).includes(expected);
  });
}

const cache = new Map<string, { path: string; mode: string; route: CompiledRoute }>();

function routeFor(ep: MatchableEndpoint): CompiledRoute {
  const hit = cache.get(ep.id);
  if (hit && hit.path === ep.path && hit.mode === ep.mode) return hit.route;
  const route = compileRoute(ep);
  cache.set(ep.id, { path: ep.path, mode: ep.mode, route });
  return route;
}

export function findBestMatch<T extends MatchableEndpoint>(
  endpoints: T[],
  method: string,
  pathname: string,
  query: URLSearchParams,
  preferWorkspaceIds: Set<string> = new Set()
): RouteMatch<T> | null {
  let best: RouteMatch<T> | null = null;

  for (const ep of endpoints) {
    if (!methodAccepts(ep, method)) continue;
    const route = routeFor(ep);
    if (!queryAccepts(route, query)) continue;

    let params: Record<string, string> | null = null;
    let itemId: string | undefined;

    const baseMatch = pathname.match(route.base);
    if (baseMatch) {
      params = Object.fromEntries(route.paramNames.map((n, i) => [n, decode(baseMatch[i + 1])]));
    } else if (route.item) {
      const itemMatch = pathname.match(route.item);
      if (itemMatch) {
        params = Object.fromEntries(route.paramNames.map((n, i) => [n, decode(itemMatch[i + 1])]));
        itemId = decode(itemMatch[route.paramNames.length + 1]);
      }
    }
    if (!params) continue;

    let score = route.staticSegments * 100 + route.query.length * 10;
    if (ep.method === method) score += 5; // método exato vence ALL / stateful genérico
    if (itemId === undefined) score += 2; // rota explícita vence item implícito
    if (ep.workspaceId && preferWorkspaceIds.has(ep.workspaceId)) score += 1; // desempate pela API key enviada

    if (!best || score > best.score) {
      best = { endpoint: ep, params, itemId, score };
    }
  }

  return best;
}

/** Limpa o cache de rotas compiladas (endpoint removido/alterado). */
export function forgetRoute(endpointId: string) {
  cache.delete(endpointId);
}

export function describeStatefulTarget(ep: MatchableEndpoint, match: RouteMatch): { resourceId?: string; scope: Record<string, string> } {
  const route = routeFor(ep);
  if (match.itemId !== undefined) {
    return { resourceId: match.itemId, scope: match.params };
  }
  if (route.lastSegmentIsParam) {
    const lastName = route.paramNames[route.paramNames.length - 1];
    const { [lastName]: resourceId, ...scope } = match.params;
    return { resourceId, scope };
  }
  return { scope: match.params };
}

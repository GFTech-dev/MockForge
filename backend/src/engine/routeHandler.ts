import { FastifyRequest, FastifyReply } from 'fastify';
import { getDb } from '../db/database';
import { generateMockFromTemplate, parseUserSchema, TemplateTooLargeError } from './mockGenerator';
import { findBestMatch, describeStatefulTarget, type MatchableEndpoint } from './routeMatcher';
import { randomUUID } from 'crypto';
import { hashApiKey, sameHash } from '../db/chaves';
import { isAllowedResponseHeader } from '../validation';
import { WORKSPACE_PREFIX } from '../auth/accounts';
import { allowMockRequest, pruneLogs, quotas, restrictedAccount, unrestrictedLogsPerEndpoint } from '../quotas';

function parseJsonObject(text: string | null | undefined): Record<string, any> {
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** O que o casamento de rotas usa de cada mock concorrente (consulta com a tabela como `e`). */
const ROUTE_COLUMNS = 'e.id as id, e.path as path, e.method as method, e.mode as mode, e.workspaceId as workspaceId';

/** O mock que vai responder, com o que a resposta usa, mais a chave (hash) do workspace e a situação do dono. */
interface ServedEndpoint {
  id: string;
  workspaceId: string;
  mode: string;
  statusCode: number;
  delayMs: number;
  errorRate: number;
  schema: string;
  staticResponse: string | null;
  fieldOverrides: string | null;
  responseHeaders: string | null;
  apiKeyHash: string | null;
  ownerRole: string | null;
  ownerSelfSignup: number | null;
  ownerDisabledAt: string | null;
}

const SERVED_ENDPOINT_SQL = `
  SELECT e.id as id, e.workspaceId as workspaceId, e.mode as mode, e.statusCode as statusCode, e.delayMs as delayMs,
         e.errorRate as errorRate, e.schema as schema, e.staticResponse as staticResponse,
         e.fieldOverrides as fieldOverrides, e.responseHeaders as responseHeaders,
         w.apiKeyHash as apiKeyHash, u.role as ownerRole, u.selfSignup as ownerSelfSignup, u.disabledAt as ownerDisabledAt
  FROM endpoints e JOIN workspaces w ON w.id = e.workspaceId LEFT JOIN users u ON u.id = w.ownerId
  WHERE e.id = ?`;

function providedApiKey(request: FastifyRequest): string | undefined {
  const header = request.headers['x-api-key'];
  if (typeof header === 'string' && header) return header;
  const auth = request.headers['authorization'];
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7);
  return undefined;
}

function scopeKeyOf(scope: Record<string, string>): string {
  const keys = Object.keys(scope).sort();
  return keys.length ? JSON.stringify(keys.map((k) => [k, scope[k]])) : '';
}

/**
 * CSP de toda resposta do motor (inclusive 401/404/erro simulado). Os mocks saem no mesmo host do painel: com
 * `sandbox` o navegador trata a resposta como origem opaca e sem scripts, então um mock com HTML/JS não alcança o
 * /_admin com o cookie da sessão. Sobrescreve a CSP do painel, que o helmet aplica antes.
 */
export const MOCK_CSP = "sandbox; default-src 'none'; frame-ancestors 'none'";

export async function handleMockRequest(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Content-Security-Policy', MOCK_CSP);
  reply.header('X-Content-Type-Options', 'nosniff');
  const db = await getDb();
  const reqMethod = request.method.toUpperCase();
  const url = new URL(request.url, 'http://mockforge.local');
  const pathname = url.pathname;

  // Cada workspace tem o próprio endereço: /w/<id do workspace>/<caminho do mock>, onde só os mocks dele concorrem.
  // Na raiz do host só respondem os workspaces marcados para isso (rootPaths: os que já existiam e os de
  // administrador). Assim o mock de uma conta nunca toma o lugar, nem passa na frente, do mock de outra.
  let routePath = pathname;
  let scopedWorkspace: string | null = null;
  if (pathname.startsWith(WORKSPACE_PREFIX)) {
    const rest = pathname.slice(WORKSPACE_PREFIX.length);
    const slash = rest.indexOf('/');
    const wsId = slash === -1 ? rest : rest.slice(0, slash);
    if (wsId && (await db.get('SELECT id FROM workspaces WHERE id = ?', [wsId]))) {
      scopedWorkspace = wsId;
      routePath = slash === -1 ? '/' : rest.slice(slash);
    }
  }

  // Para escolher a rota bastam estas colunas: o modelo, a resposta fixa e os cabeçalhos (os campos grandes) são
  // lidos depois, só do mock que vai responder. Antes vinham de todos os mocks concorrentes, a cada requisição.
  // Ordem fixa: no empate de pontuação vence sempre o mock mais antigo (antes dependia da ordem do banco).
  const candidates = scopedWorkspace
    ? await db.all<MatchableEndpoint>(
        `SELECT ${ROUTE_COLUMNS} FROM endpoints e WHERE e.workspaceId = ? ORDER BY e.createdAt ASC, e.id ASC`,
        [scopedWorkspace]
      )
    : await db.all<MatchableEndpoint>(
        `SELECT ${ROUTE_COLUMNS} FROM endpoints e JOIN workspaces w ON w.id = e.workspaceId WHERE w.rootPaths = 1 ORDER BY e.createdAt ASC, e.id ASC`
      );

  // Se a requisição traz uma API key, workspaces com essa chave ganham o desempate em rotas iguais. A busca é pelo
  // hash (o banco não guarda a chave), numa coluna com índice.
  const apiKey = providedApiKey(request);
  const apiKeyHash = apiKey ? hashApiKey(apiKey) : null;
  const preferred = new Set<string>();
  if (apiKeyHash) {
    const owners = await db.all<{ id: string }>('SELECT id FROM workspaces WHERE apiKeyHash = ?', [apiKeyHash]);
    owners.forEach((w) => preferred.add(w.id));
  }

  const notFound = () =>
    reply.status(404).send({
      error: 'Mock Endpoint Not Found',
      message: `Nenhum mock configurado para [${reqMethod}] ${pathname}. Acesse o painel do MockForge para cadastrar esta rota.`,
      path: pathname,
      method: reqMethod
    });

  const match = findBestMatch(candidates, reqMethod, routePath, url.searchParams, preferred);
  if (!match) return notFound();

  // O mock escolhido, com o que a resposta usa, e o workspace dele, numa consulta só (pela chave primária).
  // Workspace protegido por API key. Mock cujo workspace não existe mais (órfão) não é servido: sem o workspace
  // não há como conferir a chave de API que o protegia. O da conta desativada pelo administrador também não.
  const endpoint = await db.get<ServedEndpoint>(SERVED_ENDPOINT_SQL, [match.endpoint.id]);
  if (!endpoint || endpoint.ownerDisabledAt) return notFound();
  const workspace = endpoint;

  // Os workspaces das contas públicas têm cotas (veja quotas.ts); os do administrador, não (só o teto de logs).
  const limits = restrictedAccount({ role: workspace.ownerRole, selfSignup: workspace.ownerSelfSignup }) ? quotas() : null;
  if (limits && !allowMockRequest(endpoint.workspaceId, limits.mockRequestsPerMinute)) {
    reply.header('Retry-After', '60');
    return reply.status(429).send({
      error: 'Too Many Requests',
      message: `Este workspace passou de ${limits.mockRequestsPerMinute} chamadas por minuto. Tente de novo em instantes.`
    });
  }
  if (workspace.apiKeyHash && !(apiKeyHash && sameHash(apiKeyHash, workspace.apiKeyHash))) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Este endpoint pertence a um Workspace protegido. Uma chave de API válida é necessária (X-Api-Key ou Authorization: Bearer).'
    });
  }

  const shouldSimulateError = endpoint.errorRate > 0 && Math.random() * 100 < endpoint.errorRate;

  const delayMs = Math.min(endpoint.delayMs, limits ? limits.delayMs : 60_000);
  if (delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  const logRequest = async (statusCode: number) => {
    await db.run(
      `INSERT INTO request_logs (id, endpointId, path, method, statusCode, responseDelay, isSimulatedError)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), endpoint.id, pathname, reqMethod, statusCode, delayMs, shouldSimulateError ? 1 : 0]
    );
    // Com cota, o teto é o da cota; sem cota, um teto maior (LOGS_PER_ENDPOINT; 0 = sem poda).
    const keepLogs = limits ? limits.logsPerEndpoint : unrestrictedLogsPerEndpoint();
    if (limits || keepLogs > 0) await pruneLogs(db, endpoint.id, keepLogs);
  };

  if (shouldSimulateError) {
    await logRequest(500);
    return reply.status(500).send({
      error: 'Simulated Server Error (Chaos)',
      message: `Esta falha foi gerada artificialmente devido à taxa de erro configurada (${endpoint.errorRate}%).`,
      statusCode: 500
    });
  }

  // Filtra também na leitura: cabeçalhos gravados antes da lista de proibidos existir não chegam à resposta.
  const customHeaders = Object.entries(parseJsonObject(endpoint.responseHeaders)).filter(([name, value]) => isAllowedResponseHeader(name, String(value)));
  const send = async (status: number, body?: unknown) => {
    await logRequest(status);
    for (const [name, value] of customHeaders) {
      reply.header(name, String(value));
    }
    reply.status(status);
    return body === undefined || status === 204 ? reply.send() : reply.send(body);
  };

  const schemaObj = parseUserSchema(endpoint.schema);
  const fieldOverrides = parseJsonObject(endpoint.fieldOverrides);

  if (endpoint.mode === 'static') {
    let staticBody: unknown;
    try {
      staticBody = JSON.parse(endpoint.staticResponse || '{}');
    } catch {
      staticBody = { message: endpoint.staticResponse || 'Static mock response' };
    }
    return send(endpoint.statusCode, staticBody);
  }

  // Modelo que pediria valores demais: responde um erro claro em vez de travar o processo.
  const tooLarge = (err: unknown) => {
    if (!(err instanceof TemplateTooLargeError)) throw err;
    return send(500, { error: 'Mock Generation Error', message: err.message });
  };

  if (endpoint.mode !== 'stateful') {
    let generated: unknown;
    try {
      generated = generateMockFromTemplate(schemaObj, fieldOverrides);
    } catch (err) {
      return tooLarge(err);
    }
    return send(endpoint.statusCode, generated);
  }

  // ---------- MODO STATEFUL ----------
  // Os registros ficam separados por "escopo": os parâmetros do caminho que não são o id do item.
  // Ex.: /usuarios/:userId/pedidos → pedidos do usuário 1 e do usuário 2 não se misturam.
  const { resourceId, scope } = describeStatefulTarget(match.endpoint, match);
  const scopeKey = scopeKeyOf(scope);
  const itemTemplate = Array.isArray(schemaObj) ? schemaObj[0] : schemaObj;
  const body = request.body;
  const isObjectBody = body !== null && typeof body === 'object' && !Array.isArray(body);

  // Cotas do que os mocks stateful guardam (qualquer visitante grava neles): registros por workspace e tamanho.
  const tooBig = (data: string) => Boolean(limits && data.length > limits.recordChars);
  const recordTooLarge = () =>
    send(413, { error: 'Payload Too Large', message: `Cada registro pode ter até ${limits!.recordChars} caracteres neste workspace.` });
  const roomFor = async (adding: number) => {
    if (!limits) return true;
    const { count } = (await db.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM records WHERE endpointId IN (SELECT id FROM endpoints WHERE workspaceId = ?)',
      [endpoint.workspaceId]
    ))!;
    return count + adding <= limits.recordsPerWorkspace;
  };

  if (reqMethod === 'POST') {
    if (body !== undefined && !isObjectBody) {
      return send(400, { error: 'Bad Request', message: 'O corpo do POST deve ser um objeto JSON.' });
    }
    const payload = (body as Record<string, any>) || {};
    const newId = String(resourceId ?? payload.id ?? payload.uuid ?? randomUUID());
    const exists = await db.get('SELECT id FROM records WHERE endpointId = ? AND scopeKey = ? AND recordId = ?', [endpoint.id, scopeKey, newId]);
    if (exists) {
      return send(409, { error: 'Conflict', message: `Já existe um registro com ID ${newId}.` });
    }
    const record = { ...payload, id: payload.id ?? newId };
    const data = JSON.stringify(record);
    if (tooBig(data)) return recordTooLarge();
    if (!(await roomFor(1))) {
      return send(507, {
        error: 'Insufficient Storage',
        message: `Este workspace chegou ao limite de ${limits!.recordsPerWorkspace} registros guardados. Apague registros ou resete a massa de dados do mock.`
      });
    }
    await db.run('INSERT INTO records (id, endpointId, scopeKey, recordId, data) VALUES (?, ?, ?, ?, ?)', [
      randomUUID(), endpoint.id, scopeKey, newId, data
    ]);
    return send(201, record);
  }

  if (reqMethod === 'GET' && resourceId !== undefined) {
    const row = await db.get<{ data: string }>('SELECT data FROM records WHERE endpointId = ? AND scopeKey = ? AND recordId = ?', [endpoint.id, scopeKey, resourceId]);
    if (!row) {
      return send(404, { error: 'Not Found', message: `Registro ID ${resourceId} não encontrado no Mock Stateful.` });
    }
    return send(200, JSON.parse(row.data));
  }

  if (reqMethod === 'GET') {
    const rows = await db.all<{ data: string }>('SELECT data FROM records WHERE endpointId = ? AND scopeKey = ? ORDER BY createdAt DESC', [endpoint.id, scopeKey]);
    if (rows.length > 0) {
      return send(200, rows.map((r) => JSON.parse(r.data)));
    }
    // Coleção vazia: gera uma massa inicial de 5 itens e a persiste.
    let generated: any[];
    try {
      generated = Array.from({ length: 5 }, () => generateMockFromTemplate(itemTemplate, fieldOverrides));
    } catch (err) {
      return tooLarge(err);
    }
    const items: any[] = [];
    // Sem espaço na cota, a massa inicial é devolvida sem ser guardada.
    const persist = await roomFor(generated.length);
    for (const item of generated) {
      if (item.id === undefined || item.id === null) item.id = randomUUID();
      if (!persist) {
        items.push(item);
        continue;
      }
      await db.run('INSERT INTO records (id, endpointId, scopeKey, recordId, data) VALUES (?, ?, ?, ?, ?)', [
        randomUUID(), endpoint.id, scopeKey, String(item.id), JSON.stringify(item)
      ]);
      items.push(item);
    }
    return send(200, items);
  }

  if ((reqMethod === 'PUT' || reqMethod === 'PATCH') && resourceId !== undefined) {
    if (!isObjectBody) {
      return send(400, { error: 'Bad Request', message: 'O corpo deve ser um objeto JSON.' });
    }
    const row = await db.get<{ id: string; data: string }>('SELECT id, data FROM records WHERE endpointId = ? AND scopeKey = ? AND recordId = ?', [endpoint.id, scopeKey, resourceId]);
    if (!row) {
      return send(404, { error: 'Not Found', message: `Registro ID ${resourceId} não encontrado para atualização.` });
    }
    const current = JSON.parse(row.data);
    // PUT substitui o registro (mantendo o id); PATCH mescla os campos enviados.
    const updated = reqMethod === 'PUT'
      ? { ...(body as Record<string, any>), id: current.id }
      : { ...current, ...(body as Record<string, any>), id: current.id };
    const data = JSON.stringify(updated);
    if (tooBig(data)) return recordTooLarge();
    await db.run('UPDATE records SET data = ? WHERE id = ?', [data, row.id]);
    return send(200, updated);
  }

  if (reqMethod === 'DELETE' && resourceId !== undefined) {
    const result = await db.run('DELETE FROM records WHERE endpointId = ? AND scopeKey = ? AND recordId = ?', [endpoint.id, scopeKey, resourceId]);
    if (result.changes === 0) {
      return send(404, { error: 'Not Found', message: `Registro ID ${resourceId} não encontrado para exclusão.` });
    }
    return send(200, { success: true, message: `Registro ID ${resourceId} removido.` });
  }

  reply.header('Allow', resourceId === undefined ? 'GET, POST' : 'GET, PUT, PATCH, DELETE');
  return send(405, { error: 'Method Not Allowed', message: `${reqMethod} não é suportado ${resourceId === undefined ? 'na coleção' : 'no item'} de um mock stateful.` });
}

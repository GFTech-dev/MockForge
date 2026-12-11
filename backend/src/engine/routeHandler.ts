import { FastifyRequest, FastifyReply } from 'fastify';
import { getDb } from '../db/database';
import { generateMockFromTemplate, parseUserSchema, TemplateTooLargeError } from './mockGenerator';
import { findBestMatch, describeStatefulTarget } from './routeMatcher';
import { randomUUID, timingSafeEqual } from 'crypto';
import { isAllowedResponseHeader } from '../validation';

function parseJsonObject(text: string | null | undefined): Record<string, any> {
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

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

  // Ordem fixa: no empate de pontuação vence sempre o mock mais antigo (antes dependia da ordem do banco).
  const allEndpoints = await db.all('SELECT * FROM endpoints ORDER BY createdAt ASC, id ASC');

  // Se a requisição traz uma API key, workspaces com essa chave ganham o desempate em rotas iguais.
  const apiKey = providedApiKey(request);
  const preferred = new Set<string>();
  if (apiKey) {
    const owners = await db.all<{ id: string }>('SELECT id FROM workspaces WHERE apiKey = ?', [apiKey]);
    owners.forEach((w) => preferred.add(w.id));
  }

  const notFound = () =>
    reply.status(404).send({
      error: 'Mock Endpoint Not Found',
      message: `Nenhum mock configurado para [${reqMethod}] ${pathname}. Acesse o painel do MockForge para cadastrar esta rota.`,
      path: pathname,
      method: reqMethod
    });

  const match = findBestMatch(allEndpoints, reqMethod, pathname, url.searchParams, preferred);
  if (!match) return notFound();

  const endpoint = match.endpoint;

  // Workspace protegido por API key. Mock cujo workspace não existe mais (órfão) não é servido: sem o workspace
  // não há como conferir a chave de API que o protegia.
  const workspace = await db.get<{ apiKey: string | null }>('SELECT apiKey FROM workspaces WHERE id = ?', [endpoint.workspaceId]);
  if (!workspace) return notFound();
  if (workspace.apiKey && !(apiKey && safeEqual(apiKey, workspace.apiKey))) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Este endpoint pertence a um Workspace protegido. Uma chave de API válida é necessária (X-Api-Key ou Authorization: Bearer).'
    });
  }

  const shouldSimulateError = endpoint.errorRate > 0 && Math.random() * 100 < endpoint.errorRate;

  if (endpoint.delayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(endpoint.delayMs, 60_000)));
  }

  const logRequest = (statusCode: number) =>
    db.run(
      `INSERT INTO request_logs (id, endpointId, path, method, statusCode, responseDelay, isSimulatedError)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), endpoint.id, pathname, reqMethod, statusCode, endpoint.delayMs, shouldSimulateError ? 1 : 0]
    );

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
  const { resourceId, scope } = describeStatefulTarget(endpoint, match);
  const scopeKey = scopeKeyOf(scope);
  const itemTemplate = Array.isArray(schemaObj) ? schemaObj[0] : schemaObj;
  const body = request.body;
  const isObjectBody = body !== null && typeof body === 'object' && !Array.isArray(body);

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
    await db.run('INSERT INTO records (id, endpointId, scopeKey, recordId, data) VALUES (?, ?, ?, ?, ?)', [
      randomUUID(), endpoint.id, scopeKey, newId, JSON.stringify(record)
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
    for (const item of generated) {
      if (item.id === undefined || item.id === null) item.id = randomUUID();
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
    await db.run('UPDATE records SET data = ? WHERE id = ?', [JSON.stringify(updated), row.id]);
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

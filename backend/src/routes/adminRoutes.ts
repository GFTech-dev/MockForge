import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import { getDb, type Db } from '../db/database';
import { ENDPOINT_COLUMNS, ENDPOINT_VERSION_COLUMNS, REQUEST_LOG_COLUMNS, SESSION_USER_COLUMNS } from '../db/colunas';
import {
  extractFieldsFromSchema,
  generateMockFromTemplate,
  MAX_GENERATED_VALUES,
  newGenerationBudget,
  parseUserSchema,
  TemplateTooLargeError
} from '../engine/mockGenerator';
import { forgetRoute } from '../engine/routeMatcher';
import { loadEndpointWithAccess, requireWorkspaceAccess } from '../auth/access';
import { createOwnWorkspace, deleteWorkspaceData, WORKSPACE_COLUMNS, workspacesOf, workspaceView } from '../auth/accounts';
import { newApiKey } from '../db/chaves';
import { accountRestricted, publicMode, quotas, workspaceLimited } from '../quotas';
import { passwordClosed } from '../auth/sso';
import { issueSession, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '../auth/session';
import { perClientMax } from '../rateLimit';
import {
  accountLocked,
  clearAccountFailures,
  clearFailures,
  lockedFor,
  recordAccountFailure,
  recordFailure
} from '../auth/loginThrottle';
import {
  apiKeyBody,
  changePasswordBody,
  createEndpointBody,
  createUserBody,
  createWorkspaceBody,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  importBody,
  loginBody,
  logsQuery,
  parseOr400,
  schemaOnlyBody,
  updateEndpointBody,
  userStatusBody
} from '../validation';

const MAX_ENDPOINT_VERSIONS = 20;
export { SESSION_COOKIE };

// Hash fixo usado para gastar o mesmo tempo quando o e-mail não existe (evita descobrir e-mails pelo tempo de resposta).
const DUMMY_HASH = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

const toJsonText = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2));

async function snapshotEndpointVersion(db: Db, endpoint: any, changedBy: string | null) {
  const { version } = (await db.get<{ version: number }>(
    'SELECT COALESCE(MAX(version), 0) + 1 as version FROM endpoint_versions WHERE endpointId = ?',
    [endpoint.id]
  ))!;

  await db.run(`
    INSERT INTO endpoint_versions (id, endpointId, version, name, path, method, mode, statusCode, delayMs, errorRate, schema, staticResponse, fieldOverrides, responseHeaders, changedBy)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    randomUUID(), endpoint.id, version, endpoint.name, endpoint.path, endpoint.method, endpoint.mode,
    endpoint.statusCode, endpoint.delayMs, endpoint.errorRate, endpoint.schema, endpoint.staticResponse,
    endpoint.fieldOverrides, endpoint.responseHeaders, changedBy
  ]);

  await db.run(`
    DELETE FROM endpoint_versions
    WHERE endpointId = ? AND id NOT IN (
      SELECT id FROM endpoint_versions WHERE endpointId = ? ORDER BY version DESC LIMIT ?
    )
  `, [endpoint.id, endpoint.id, MAX_ENDPOINT_VERSIONS]);
}

/** Colunas da conta que o painel recebe (nunca o hash da senha nem o `sub` do SSO). */
const ACCOUNT_COLUMNS = `id, name, email, role, createdAt, emailVerified, disabledAt,
  CASE WHEN ssoSub IS NULL THEN 0 ELSE 1 END as ssoLinked,
  CASE WHEN password = '' THEN 0 ELSE 1 END as hasPassword`;

/**
 * Cotas do workspace de uma conta pública (veja quotas.ts): quantidade de mocks e tamanho do modelo. Devolve a mensagem do limite estourado, ou null quando cabe.
 */
async function endpointQuotaError(db: Db, workspaceId: string, adding: number, texts: Array<string | null | undefined>): Promise<string | null> {
  if (!(await workspaceLimited(db, workspaceId))) return null;
  const q = quotas();
  if (texts.some((t) => (t?.length ?? 0) > q.schemaChars)) {
    return `O modelo JSON e a resposta estática de um mock podem ter até ${q.schemaChars} caracteres nesta instância.`;
  }
  if (adding > 0) {
    const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM endpoints WHERE workspaceId = ?', [workspaceId]))!;
    if (count + adding > q.endpointsPerWorkspace) {
      return `Limite de ${q.endpointsPerWorkspace} mocks por workspace atingido nesta instância.`;
    }
  }
  return null;
}

function isSecureRequest(request: FastifyRequest, forceSecure: boolean) {
  return forceSecure || request.protocol === 'https';
}

const normalizePath = (p: string) => (p.startsWith('/') ? p : `/${p}`);

export async function adminRoutes(fastify: FastifyInstance, opts: { cookieSecure: boolean }) {
  const auth = { preHandler: [fastify.authenticate] };
  // Rotas que criam coisas: limite próprio por cliente, além do geral.
  const creating = (max: number) => ({ ...auth, config: { rateLimit: { max: perClientMax(max), timeWindow: '1 minute' } } });
  const requireAdmin = (request: FastifyRequest, reply: FastifyReply) => {
    if (request.user.role !== 'admin') {
      reply.status(403).send({ error: 'Acesso negado. Requer perfil de Administrador.' });
      return false;
    }
    return true;
  };

  fastify.get('/_admin/health', async () => ({ status: 'ok' }));

  // ---------- 1. Autenticação ----------
  fastify.post('/_admin/auth/login', {
    config: { rateLimit: { max: perClientMax(10), timeWindow: '1 minute' } }
  }, async (request, reply) => {
    if (passwordClosed()) return reply.status(403).send({ error: 'Entre pelo SSO.' });
    const body = parseOr400(loginBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    // Duas camadas (ver auth/loginThrottle.ts): bloqueio do par (e-mail, cliente), igual para e-mail existente ou
    // não, e teto por conta no banco, que não depende do IP. Conta bloqueada responde o mesmo 401 de senha errada.
    const tooMany = (ms: number) =>
      reply.status(429).send({ error: `Muitas tentativas de login. Tente de novo em ${Math.ceil(ms / 60_000)} min.` });
    const locked = lockedFor(body.email, request.ip);
    if (locked > 0) return tooMany(locked);

    const user = await db.get(`SELECT ${SESSION_USER_COLUMNS}, password, failedLoginAttempts, lockedUntil FROM users WHERE email = ?`, [body.email]);
    // Conta desativada e conta sem senha (só SSO) respondem o mesmo 401 de senha errada.
    const usable = user && !accountLocked(user) && !user.disabledAt && Boolean(user.password);
    let passwordOk = false;
    if (usable) passwordOk = await bcrypt.compare(body.password, user.password);
    else await bcrypt.compare(body.password, DUMMY_HASH);
    if (!usable || !passwordOk) {
      if (usable) await recordAccountFailure(db, user.id);
      const lockedNow = recordFailure(body.email, request.ip);
      if (lockedNow > 0) return tooMany(lockedNow);
      return reply.status(401).send({ error: 'Credenciais inválidas.' });
    }

    clearFailures(body.email, request.ip);
    if (user.failedLoginAttempts || user.lockedUntil) await clearAccountFailures(db, user.id);

    issueSession(fastify, reply, user, { secure: isSecureRequest(request, opts.cookieSecure), maxAgeSeconds: SESSION_MAX_AGE_SECONDS.password });

    return reply.send({
      user: await db.get(`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE id = ?`, [user.id]),
      workspaces: await workspacesOf(db, user.id)
    });
  });

  fastify.post('/_admin/auth/logout', async (request, reply) => {
    // Sair invalida o token (inclusive cópias dele): sobe a versão das sessões do usuário. Só conta se o token
    // ainda for o atual, para um token antigo não derrubar as sessões novas.
    try {
      await request.jwtVerify();
      const db = await getDb();
      await db.run('UPDATE users SET tokenVersion = tokenVersion + 1 WHERE id = ? AND tokenVersion = ?', [request.user.id, Number(request.user.tv ?? 0)]);
    } catch {
      // sem sessão válida: só limpa o cookie
    }
    reply.clearCookie(SESSION_COOKIE, { path: '/_admin', httpOnly: true, sameSite: 'strict', secure: isSecureRequest(request, opts.cookieSecure) });
    return reply.send({ success: true });
  });

  fastify.get('/_admin/auth/me', auth, async (request, reply) => {
    const db = await getDb();
    const user = await db.get(`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE id = ?`, [request.user.id]);
    if (!user) return reply.status(401).send({ error: 'Sessão inválida.' });
    return reply.send({ user, workspaces: await workspacesOf(db, user.id) });
  });

  fastify.post('/_admin/auth/change-password', auth, async (request, reply) => {
    const body = parseOr400(changePasswordBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    const user = await db.get('SELECT id, password FROM users WHERE id = ?', [request.user.id]);
    if (user && !user.password) {
      return reply.status(400).send({ error: 'Esta conta entra pelo SSO e ainda não tem senha. Saia e use "Esqueci minha senha" para criar uma.' });
    }
    if (!user || !(await bcrypt.compare(body.currentPassword, user.password))) {
      return reply.status(400).send({ error: 'Senha atual incorreta.' });
    }

    // A troca derruba as outras sessões (tokenVersion) e emite um token novo para esta.
    await db.run('UPDATE users SET password = ?, tokenVersion = tokenVersion + 1, updatedAt = CURRENT_TIMESTAMP WHERE id = ?', [await bcrypt.hash(body.newPassword, 10), user.id]);
    const updated = await db.get('SELECT id, email, name, role, tokenVersion FROM users WHERE id = ?', [user.id]);
    issueSession(fastify, reply, updated, { secure: isSecureRequest(request, opts.cookieSecure), maxAgeSeconds: SESSION_MAX_AGE_SECONDS.password });
    return reply.send({ success: true, message: 'Senha alterada com sucesso.' });
  });

  // ---------- 2. Usuários (apenas admin) ----------
  fastify.get('/_admin/users', auth, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const db = await getDb();
    // Com o que o administrador precisa para moderar: estado da conta e quanto ela ocupa.
    return db.all(`
      SELECT ${ACCOUNT_COLUMNS},
        (SELECT COUNT(*) FROM workspaces w WHERE w.ownerId = users.id) as workspaceCount,
        (SELECT COUNT(*) FROM endpoints e JOIN workspaces w ON w.id = e.workspaceId WHERE w.ownerId = users.id) as endpointCount
      FROM users ORDER BY createdAt DESC
    `);
  });

  // Moderação: desativar (ou reativar) uma conta. Desativada, ela não entra por nenhum caminho, as sessões abertas
  // caem e os mocks dos workspaces dela param de responder. Nada é apagado.
  fastify.put('/_admin/users/:id/status', auth, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    const body = parseOr400(userStatusBody, request.body, reply);
    if (!body) return;
    if (id === request.user.id) {
      return reply.status(400).send({ error: 'Não é possível desativar o próprio usuário conectado.' });
    }
    const db = await getDb();
    const result = await db.run(
      'UPDATE users SET disabledAt = ?, tokenVersion = tokenVersion + 1, updatedAt = CURRENT_TIMESTAMP WHERE id = ?',
      [body.disabled ? new Date().toISOString() : null, id]
    );
    if (result.changes === 0) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    return reply.send({ success: true, message: body.disabled ? 'Conta desativada.' : 'Conta reativada.' });
  });

  fastify.post('/_admin/users', auth, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const body = parseOr400(createUserBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    if (await db.get('SELECT id FROM users WHERE email = ?', [body.email])) {
      return reply.status(400).send({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    const userId = randomUUID();
    const passwordHash = await bcrypt.hash(body.password, 10);
    await db.transaction(async (tx) => {
      // emailVerified = 1: o endereço foi informado pelo administrador, que responde por ele.
      await tx.run('INSERT INTO users (id, name, email, password, role, emailVerified) VALUES (?, ?, ?, ?, ?, 1)', [
        userId, body.name, body.email, passwordHash, body.role
      ]);
      await tx.run("DELETE FROM auth_tokens WHERE email = ? AND kind = 'confirm'", [body.email]);

      // Entra no workspace mais antigo de quem o criou (antes era o mais antigo da instância, de quem quer que
      // fosse). Se o administrador não é dono de nenhum, o usuário novo ganha o próprio workspace.
      const adminWs = await tx.get<{ id: string }>('SELECT id FROM workspaces WHERE ownerId = ? ORDER BY createdAt ASC LIMIT 1', [request.user.id]);
      if (adminWs) {
        await tx.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [randomUUID(), adminWs.id, userId, 'member']);
      } else {
        await createOwnWorkspace(tx, userId, body.name, body.role === 'admin' || !publicMode());
      }
    });

    return reply.status(201).send(await db.get(`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE id = ?`, [userId]));
  });

  fastify.delete('/_admin/users/:id', auth, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (id === request.user.id) {
      return reply.status(400).send({ error: 'Não é possível remover o próprio usuário conectado.' });
    }
    const db = await getDb();
    // Os workspaces de que ele é dono vão junto (no Postgres a chave estrangeira já os apagava, deixando os mocks
    // órfãos; no SQLite ficavam sem dono). Numa transação só.
    const removed: string[] = [];
    await db.transaction(async (tx) => {
      const owned = await tx.all<{ id: string }>('SELECT id FROM workspaces WHERE ownerId = ?', [id]);
      for (const ws of owned) removed.push(...(await deleteWorkspaceData(tx, ws.id)));
      await tx.run('DELETE FROM workspace_members WHERE userId = ?', [id]);
      await tx.run('DELETE FROM auth_tokens WHERE userId = ?', [id]);
      await tx.run('DELETE FROM users WHERE id = ?', [id]);
    });
    removed.forEach(forgetRoute);
    return reply.send({ success: true, message: 'Usuário removido.' });
  });

  // ---------- 3. Workspaces ----------
  fastify.get('/_admin/workspaces', auth, async (request) => {
    const db = await getDb();
    return workspacesOf(db, request.user.id);
  });

  fastify.post('/_admin/workspaces', creating(30), async (request, reply) => {
    const body = parseOr400(createWorkspaceBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    const restricted = await accountRestricted(db, request.user.id);
    if (restricted) {
      const max = quotas().workspacesPerUser;
      const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM workspaces WHERE ownerId = ?', [request.user.id]))!;
      if (count >= max) return reply.status(403).send({ error: `Limite de ${max} workspaces por conta atingido nesta instância.` });
    }

    // O workspace de uma conta pública só responde em /w/<id>/...: os caminhos da raiz do host são de todos, e quem
    // chegasse primeiro ficaria com eles (ou passaria na frente do mock de outra pessoa).
    const wsId = randomUUID();
    await db.run('INSERT INTO workspaces (id, name, description, ownerId, rootPaths) VALUES (?, ?, ?, ?, ?)', [
      wsId, body.name, body.description, request.user.id, restricted ? 0 : 1
    ]);
    await db.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [randomUUID(), wsId, request.user.id, 'owner']);

    return reply.status(201).send(workspaceView((await db.get(`SELECT ${WORKSPACE_COLUMNS} FROM workspaces w WHERE w.id = ?`, [wsId]))!));
  });

  fastify.delete('/_admin/workspaces/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await requireWorkspaceAccess(request, reply, id, { ownerOnly: true, message: 'Acesso negado. Apenas o dono do workspace ou um Admin podem excluí-lo.' }))) return;
    const db = await getDb();

    // O administrador não apaga o último workspace da instância; a conta comum não apaga o último dela (a conta
    // de quantos workspaces existem na instância não diz respeito a ela).
    if (request.user.role === 'admin') {
      const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM workspaces'))!;
      if (count <= 1) {
        return reply.status(400).send({ error: 'Não é possível excluir o único workspace restante no sistema.' });
      }
    } else {
      const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM workspace_members WHERE userId = ?', [request.user.id]))!;
      if (count <= 1) {
        return reply.status(400).send({ error: 'Não é possível excluir o seu único workspace.' });
      }
    }

    // Numa transação só: uma falha no meio não deixa o workspace pela metade.
    const endpointIds = await db.transaction((tx) => deleteWorkspaceData(tx, id));
    endpointIds.forEach(forgetRoute);
    return reply.send({ success: true, message: 'Workspace excluído com sucesso.' });
  });

  fastify.post('/_admin/workspaces/:id/apikey', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = parseOr400(apiKeyBody, request.body, reply);
    if (!body) return;
    if (!(await requireWorkspaceAccess(request, reply, id, { ownerOnly: true, message: 'Acesso negado.' }))) return;
    const db = await getDb();
    // O administrador passa pela checagem de acesso mesmo com um id que não existe: sem isto, receberia uma chave que não protege nada.
    if (!(await db.get('SELECT id FROM workspaces WHERE id = ?', [id]))) return reply.status(404).send({ error: 'Workspace não encontrado.' });

    if (body.action === 'revoke') {
      await db.run('UPDATE workspaces SET apiKey = NULL, apiKeyHash = NULL, apiKeyPrefix = NULL WHERE id = ?', [id]);
      return reply.send({ success: true, apiKey: null, apiKeyPrefix: null });
    }
    // O banco guarda só o hash: a chave inteira existe apenas nesta resposta, e não há como relê-la depois.
    const created = newApiKey();
    await db.run('UPDATE workspaces SET apiKey = NULL, apiKeyHash = ?, apiKeyPrefix = ? WHERE id = ?', [created.hash, created.prefix, id]);
    reply.header('Cache-Control', 'no-store');
    return reply.send({ success: true, apiKey: created.key, apiKeyPrefix: created.prefix });
  });

  // ---------- 4. Endpoints ----------
  fastify.get('/_admin/endpoints', auth, async (request, reply) => {
    const { workspaceId } = request.query as { workspaceId?: string };
    if (!workspaceId) return reply.status(400).send({ error: 'workspaceId é obrigatório' });
    if (!(await requireWorkspaceAccess(request, reply, workspaceId))) return;
    const db = await getDb();
    return db.all(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE workspaceId = ? ORDER BY createdAt DESC`, [workspaceId]);
  });

  fastify.get('/_admin/endpoints/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    const endpoint = await loadEndpointWithAccess(request, reply, id);
    if (!endpoint) return;
    return endpoint;
  });

  fastify.post('/_admin/endpoints', creating(60), async (request, reply) => {
    const body = parseOr400(createEndpointBody, request.body, reply);
    if (!body) return;
    if (!(await requireWorkspaceAccess(request, reply, body.workspaceId))) return;
    const db = await getDb();
    const overQuota = await endpointQuotaError(db, body.workspaceId, 1, [toJsonText(body.schema), body.staticResponse == null ? '' : toJsonText(body.staticResponse)]);
    if (overQuota) return reply.status(403).send({ error: overQuota });

    const id = randomUUID();
    await db.run(`
      INSERT INTO endpoints (id, name, path, method, mode, statusCode, delayMs, errorRate, schema, staticResponse, fieldOverrides, responseHeaders, workspaceId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      id, body.name, normalizePath(body.path), body.method, body.mode, body.statusCode, body.delayMs, body.errorRate,
      toJsonText(body.schema),
      body.staticResponse == null ? '' : toJsonText(body.staticResponse),
      body.fieldOverrides == null ? '{}' : toJsonText(body.fieldOverrides),
      body.responseHeaders == null ? '{}' : JSON.stringify(body.responseHeaders),
      body.workspaceId
    ]);

    return reply.status(201).send(await db.get(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE id = ?`, [id]));
  });

  fastify.put('/_admin/endpoints/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await loadEndpointWithAccess(request, reply, id);
    if (!existing) return;
    const body = parseOr400(updateEndpointBody, request.body, reply);
    if (!body) return;

    const workspaceId = body.workspaceId ?? existing.workspaceId;
    if (workspaceId !== existing.workspaceId) {
      if (!(await requireWorkspaceAccess(request, reply, workspaceId, { message: 'Acesso negado ao novo workspace de destino.' }))) return;
    }

    const db = await getDb();
    const overQuota = await endpointQuotaError(db, workspaceId, workspaceId !== existing.workspaceId ? 1 : 0, [
      body.schema !== undefined ? toJsonText(body.schema) : '',
      body.staticResponse != null ? toJsonText(body.staticResponse) : ''
    ]);
    if (overQuota) return reply.status(403).send({ error: overQuota });
    await snapshotEndpointVersion(db, existing, request.user.id);

    await db.run(`
      UPDATE endpoints
      SET name = ?, path = ?, method = ?, mode = ?, statusCode = ?, delayMs = ?, errorRate = ?, schema = ?,
          staticResponse = ?, fieldOverrides = ?, responseHeaders = ?, workspaceId = ?, updatedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      body.name ?? existing.name,
      normalizePath(body.path ?? existing.path),
      body.method ?? existing.method,
      body.mode ?? existing.mode,
      body.statusCode ?? existing.statusCode,
      body.delayMs ?? existing.delayMs,
      body.errorRate ?? existing.errorRate,
      body.schema !== undefined ? toJsonText(body.schema) : existing.schema,
      body.staticResponse !== undefined ? (body.staticResponse === null ? '' : toJsonText(body.staticResponse)) : existing.staticResponse,
      body.fieldOverrides !== undefined ? (body.fieldOverrides === null ? '{}' : toJsonText(body.fieldOverrides)) : existing.fieldOverrides,
      body.responseHeaders !== undefined ? JSON.stringify(body.responseHeaders ?? {}) : existing.responseHeaders,
      workspaceId,
      id
    ]);
    forgetRoute(id);

    return reply.send(await db.get(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE id = ?`, [id]));
  });

  fastify.delete('/_admin/endpoints/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await loadEndpointWithAccess(request, reply, id))) return;
    const db = await getDb();
    await db.transaction(async (tx) => {
      await tx.run('DELETE FROM records WHERE endpointId = ?', [id]);
      await tx.run('DELETE FROM endpoint_versions WHERE endpointId = ?', [id]);
      await tx.run('DELETE FROM request_logs WHERE endpointId = ?', [id]); // os logs não têm chave estrangeira
      await tx.run('DELETE FROM endpoints WHERE id = ?', [id]);
    });
    forgetRoute(id);
    return reply.send({ success: true, message: 'Endpoint removido.' });
  });

  // ---------- 4b. Exportar / importar os mocks de um workspace (#27) ----------
  const EXPORTED_FIELDS = ['name', 'path', 'method', 'mode', 'statusCode', 'delayMs', 'errorRate', 'schema', 'staticResponse', 'fieldOverrides', 'responseHeaders'] as const;

  fastify.get('/_admin/workspaces/:wsId/export', auth, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const db = await getDb();
    const workspace = await db.get<{ name: string; description: string | null }>('SELECT name, description FROM workspaces WHERE id = ?', [wsId]);
    if (!workspace) return reply.status(404).send({ error: 'Workspace não encontrado.' });
    if (!(await requireWorkspaceAccess(request, reply, wsId))) return;

    const rows = await db.all<Record<string, unknown>>(`SELECT ${EXPORTED_FIELDS.join(', ')} FROM endpoints WHERE workspaceId = ? ORDER BY createdAt ASC`, [wsId]);
    const endpoints = rows.map((row) => Object.fromEntries(EXPORTED_FIELDS.map((field) => [field, row[field] ?? null])));
    const fileName = `mockforge-${workspace.name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'workspace'}.json`;

    reply.header('Content-Disposition', `attachment; filename="${fileName}"`);
    return reply.send({
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      workspace: { name: workspace.name, description: workspace.description ?? '' },
      endpoints
    });
  });

  fastify.post('/_admin/workspaces/:wsId/import', { ...creating(10), bodyLimit: 20 * 1024 * 1024 }, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const db = await getDb();
    if (!(await db.get('SELECT id FROM workspaces WHERE id = ?', [wsId]))) return reply.status(404).send({ error: 'Workspace não encontrado.' });
    if (!(await requireWorkspaceAccess(request, reply, wsId))) return;
    const body = parseOr400(importBody, request.body, reply);
    if (!body) return;

    const existing = await db.all<any>(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE workspaceId = ?`, [wsId]);
    const byRoute = new Map(existing.map((ep) => [`${ep.method} ${ep.path}`, ep]));

    // Cota: conta os mocks que a importação vai criar (os que substituem ou são ignorados não somam). Ou a
    // importação cabe inteira, ou não entra.
    const known = new Set(byRoute.keys());
    let adding = 0;
    for (const ep of body.endpoints) {
      const key = `${ep.method} ${normalizePath(ep.path)}`;
      if (body.onConflict === 'duplicate' || !known.has(key)) adding++;
      known.add(key);
    }
    const overQuota = await endpointQuotaError(
      db, wsId, adding,
      body.endpoints.flatMap((ep) => [toJsonText(ep.schema), ep.staticResponse == null ? '' : toJsonText(ep.staticResponse)])
    );
    if (overQuota) return reply.status(403).send({ error: overQuota });
    const result = { created: 0, replaced: 0, skipped: 0 };
    const touched: string[] = [];
    const createdHere = new Set<string>();

    await db.transaction(async (tx) => {
      for (const ep of body.endpoints) {
        const path = normalizePath(ep.path);
        const values = [
          ep.name, path, ep.method, ep.mode, ep.statusCode, ep.delayMs, ep.errorRate,
          toJsonText(ep.schema),
          ep.staticResponse == null ? '' : toJsonText(ep.staticResponse),
          ep.fieldOverrides == null ? '{}' : toJsonText(ep.fieldOverrides),
          ep.responseHeaders == null ? '{}' : JSON.stringify(ep.responseHeaders)
        ];
        const routeKey = `${ep.method} ${path}`;
        const current = byRoute.get(routeKey);

        if (current && body.onConflict === 'skip') {
          result.skipped++;
          continue;
        }
        if (current && body.onConflict === 'replace') {
          // Só guarda versão de mocks que já existiam antes desta importação.
          if (!createdHere.has(current.id)) await snapshotEndpointVersion(tx, current, request.user.id);
          await tx.run(`
            UPDATE endpoints
            SET name = ?, path = ?, method = ?, mode = ?, statusCode = ?, delayMs = ?, errorRate = ?, schema = ?,
                staticResponse = ?, fieldOverrides = ?, responseHeaders = ?, updatedAt = CURRENT_TIMESTAMP
            WHERE id = ?
          `, [...values, current.id]);
          touched.push(current.id);
          result.replaced++;
          continue;
        }

        const id = randomUUID();
        await tx.run(`
          INSERT INTO endpoints (id, name, path, method, mode, statusCode, delayMs, errorRate, schema, staticResponse, fieldOverrides, responseHeaders, workspaceId)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [id, ...values, wsId]);
        // Duas entradas iguais no mesmo arquivo: a segunda conta como conflito da primeira.
        if (!current) byRoute.set(routeKey, { id, method: ep.method, path });
        createdHere.add(id);
        result.created++;
      }
    });
    touched.forEach(forgetRoute);

    return reply.send(result);
  });

  fastify.get('/_admin/endpoints/:id/versions', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await loadEndpointWithAccess(request, reply, id))) return;
    const db = await getDb();
    return db.all(`
      SELECT ev.id, ev.version, ev.changedAt, ev.changedBy, u.name as changedByName
      FROM endpoint_versions ev
      LEFT JOIN users u ON ev.changedBy = u.id
      WHERE ev.endpointId = ?
      ORDER BY ev.version DESC
    `, [id]);
  });

  fastify.get('/_admin/endpoints/:id/versions/:versionId', auth, async (request, reply) => {
    const { id, versionId } = request.params as { id: string; versionId: string };
    if (!(await loadEndpointWithAccess(request, reply, id))) return;
    const db = await getDb();
    const version = await db.get(`SELECT ${ENDPOINT_VERSION_COLUMNS} FROM endpoint_versions WHERE id = ? AND endpointId = ?`, [versionId, id]);
    if (!version) return reply.status(404).send({ error: 'Versão não encontrada.' });
    return version;
  });

  fastify.post('/_admin/endpoints/:id/versions/:versionId/restore', auth, async (request, reply) => {
    const { id, versionId } = request.params as { id: string; versionId: string };
    const existing = await loadEndpointWithAccess(request, reply, id);
    if (!existing) return;
    const db = await getDb();

    const version = await db.get(`SELECT ${ENDPOINT_VERSION_COLUMNS} FROM endpoint_versions WHERE id = ? AND endpointId = ?`, [versionId, id]);
    if (!version) return reply.status(404).send({ error: 'Versão não encontrada.' });

    // O estado atual também vira versão, para que o restore possa ser desfeito.
    await snapshotEndpointVersion(db, existing, request.user.id);

    await db.run(`
      UPDATE endpoints
      SET name = ?, path = ?, method = ?, mode = ?, statusCode = ?, delayMs = ?, errorRate = ?, schema = ?,
          staticResponse = ?, fieldOverrides = ?, responseHeaders = ?, updatedAt = CURRENT_TIMESTAMP
      WHERE id = ?
    `, [
      version.name, version.path, version.method, version.mode, version.statusCode, version.delayMs, version.errorRate,
      version.schema, version.staticResponse, version.fieldOverrides, version.responseHeaders ?? existing.responseHeaders, id
    ]);
    forgetRoute(id);

    return reply.send(await db.get(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE id = ?`, [id]));
  });

  fastify.post('/_admin/endpoints/:id/reset-state', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await loadEndpointWithAccess(request, reply, id))) return;
    const db = await getDb();
    await db.run('DELETE FROM records WHERE endpointId = ?', [id]);
    return reply.send({ success: true, message: 'Massa de dados persistida foi resetada com sucesso.' });
  });

  // ---------- 5. Ferramentas do editor ----------
  fastify.post('/_admin/extract-fields', auth, async (request, reply) => {
    const body = parseOr400(schemaOnlyBody, request.body, reply);
    if (!body) return;
    return reply.send(extractFieldsFromSchema(parseUserSchema(body.schema)));
  });

  fastify.post('/_admin/preview', auth, async (request, reply) => {
    const body = parseOr400(schemaOnlyBody, request.body, reply);
    if (!body) return;
    const parsed = parseUserSchema(body.schema);
    const overrides = typeof body.fieldOverrides === 'string' ? parseUserSchema(body.fieldOverrides) : body.fieldOverrides ?? {};

    // Um orçamento só para todas as cópias do preview (até 100): o total de valores gerados fica limitado.
    const budget = newGenerationBudget(MAX_GENERATED_VALUES * 5);
    try {
      if (body.count > 1) {
        return reply.send(Array.from({ length: body.count }, () => generateMockFromTemplate(parsed, overrides, '', budget)));
      }
      return reply.send(generateMockFromTemplate(parsed, overrides, '', budget));
    } catch (err) {
      if (err instanceof TemplateTooLargeError) return reply.status(422).send({ error: err.message });
      throw err;
    }
  });

  // ---------- 6. Telemetria ----------
  fastify.get('/_admin/stats', auth, async (request, reply) => {
    const { workspaceId } = request.query as { workspaceId?: string };
    if (!workspaceId) return reply.status(400).send({ error: 'workspaceId é obrigatório' });
    if (!(await requireWorkspaceAccess(request, reply, workspaceId))) return;
    const db = await getDb();

    const totalEndpoints = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM endpoints WHERE workspaceId = ?', [workspaceId]))!.count;
    const totals = (await db.get<{ total: number; errors: number; avgDelay: number | null }>(`
      SELECT COUNT(*) as total, COALESCE(SUM(r.isSimulatedError), 0) as errors, AVG(r.responseDelay) as avgDelay
      FROM request_logs r JOIN endpoints e ON r.endpointId = e.id
      WHERE e.workspaceId = ?
    `, [workspaceId]))!;

    return {
      totalEndpoints,
      totalRequests: totals.total,
      simulatedErrors: totals.errors,
      avgDelayMs: Math.round(totals.avgDelay || 0)
    };
  });

  fastify.get('/_admin/logs', auth, async (request, reply) => {
    const query = parseOr400(logsQuery, request.query, reply);
    if (!query) return;
    const db = await getDb();

    let where: string;
    let params: unknown[];
    if (query.endpointId) {
      if (!(await loadEndpointWithAccess(request, reply, query.endpointId))) return;
      where = 'WHERE r.endpointId = ?';
      params = [query.endpointId];
    } else if (query.workspaceId) {
      if (!(await requireWorkspaceAccess(request, reply, query.workspaceId))) return;
      where = 'WHERE e.workspaceId = ?';
      params = [query.workspaceId];
    } else {
      return reply.status(400).send({ error: 'Informe endpointId ou workspaceId.' });
    }

    const { total } = (await db.get<{ total: number }>(
      `SELECT COUNT(*) as total FROM request_logs r JOIN endpoints e ON r.endpointId = e.id ${where}`, params
    ))!;
    const logs = await db.all(
      `SELECT ${REQUEST_LOG_COLUMNS} FROM request_logs r JOIN endpoints e ON r.endpointId = e.id ${where} ORDER BY r.timestamp DESC LIMIT ? OFFSET ?`,
      [...params, query.limit, query.offset]
    );
    reply.header('X-Total-Count', String(total));
    return logs;
  });

  fastify.delete('/_admin/logs', auth, async (request, reply) => {
    const { endpointId, workspaceId } = request.query as { endpointId?: string; workspaceId?: string };
    const db = await getDb();

    if (endpointId) {
      if (!(await loadEndpointWithAccess(request, reply, endpointId))) return;
      await db.run('DELETE FROM request_logs WHERE endpointId = ?', [endpointId]);
      return reply.send({ success: true, message: 'Logs do endpoint limpos com sucesso.' });
    }

    if (workspaceId) {
      if (!(await requireWorkspaceAccess(request, reply, workspaceId))) return;
      await db.run('DELETE FROM request_logs WHERE endpointId IN (SELECT id FROM endpoints WHERE workspaceId = ?)', [workspaceId]);
      return reply.send({ success: true, message: 'Logs do workspace limpos com sucesso.' });
    }

    return reply.status(400).send({ error: 'Informe endpointId ou workspaceId.' });
  });
}

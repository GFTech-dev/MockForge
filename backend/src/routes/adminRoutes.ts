import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import { getDb, type Db } from '../db/database';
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
  updateEndpointBody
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

async function workspacesOf(db: Db, userId: string) {
  return db.all(`
    SELECT w.*, wm.role as memberRole
    FROM workspaces w
    JOIN workspace_members wm ON w.id = wm.workspaceId
    WHERE wm.userId = ?
    ORDER BY w.createdAt ASC
  `, [userId]);
}

function isSecureRequest(request: FastifyRequest, forceSecure: boolean) {
  return forceSecure || request.protocol === 'https';
}

const normalizePath = (p: string) => (p.startsWith('/') ? p : `/${p}`);

export async function adminRoutes(fastify: FastifyInstance, opts: { cookieSecure: boolean }) {
  const auth = { preHandler: [fastify.authenticate] };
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

    const user = await db.get('SELECT * FROM users WHERE email = ?', [body.email]);
    const usable = user && !accountLocked(user);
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
      user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt },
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
    const user = await db.get('SELECT id, name, email, role, createdAt FROM users WHERE id = ?', [request.user.id]);
    if (!user) return reply.status(401).send({ error: 'Sessão inválida.' });
    return reply.send({ user, workspaces: await workspacesOf(db, user.id) });
  });

  fastify.post('/_admin/auth/change-password', auth, async (request, reply) => {
    const body = parseOr400(changePasswordBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    const user = await db.get('SELECT * FROM users WHERE id = ?', [request.user.id]);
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
    return db.all('SELECT id, name, email, role, createdAt FROM users ORDER BY createdAt DESC');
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
    await db.run('INSERT INTO users (id, name, email, password, role) VALUES (?, ?, ?, ?, ?)', [
      userId, body.name, body.email, await bcrypt.hash(body.password, 10), body.role
    ]);

    const defaultWs = await db.get('SELECT id FROM workspaces ORDER BY createdAt ASC LIMIT 1');
    if (defaultWs) {
      await db.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', [
        randomUUID(), defaultWs.id, userId, 'member'
      ]);
    }

    return reply.status(201).send(await db.get('SELECT id, name, email, role, createdAt FROM users WHERE id = ?', [userId]));
  });

  fastify.delete('/_admin/users/:id', auth, async (request, reply) => {
    if (!requireAdmin(request, reply)) return;
    const { id } = request.params as { id: string };
    if (id === request.user.id) {
      return reply.status(400).send({ error: 'Não é possível remover o próprio usuário conectado.' });
    }
    const db = await getDb();
    await db.run('DELETE FROM workspace_members WHERE userId = ?', [id]);
    await db.run('DELETE FROM users WHERE id = ?', [id]);
    return reply.send({ success: true, message: 'Usuário removido.' });
  });

  // ---------- 3. Workspaces ----------
  fastify.get('/_admin/workspaces', auth, async (request) => {
    const db = await getDb();
    return workspacesOf(db, request.user.id);
  });

  fastify.post('/_admin/workspaces', auth, async (request, reply) => {
    const body = parseOr400(createWorkspaceBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    const wsId = randomUUID();
    await db.run('INSERT INTO workspaces (id, name, description, ownerId) VALUES (?, ?, ?, ?)', [wsId, body.name, body.description, request.user.id]);
    await db.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [randomUUID(), wsId, request.user.id, 'owner']);

    return reply.status(201).send(await db.get('SELECT * FROM workspaces WHERE id = ?', [wsId]));
  });

  fastify.delete('/_admin/workspaces/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await requireWorkspaceAccess(request, reply, id, { ownerOnly: true, message: 'Acesso negado. Apenas o dono do workspace ou um Admin podem excluí-lo.' }))) return;
    const db = await getDb();

    const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM workspaces'))!;
    if (count <= 1) {
      return reply.status(400).send({ error: 'Não é possível excluir o único workspace restante no sistema.' });
    }

    // Numa transação só: uma falha no meio não deixa o workspace pela metade.
    const endpointIds = (await db.all<{ id: string }>('SELECT id FROM endpoints WHERE workspaceId = ?', [id])).map((e) => e.id);
    const ofWorkspace = 'SELECT id FROM endpoints WHERE workspaceId = ?';
    await db.transaction(async (tx) => {
      await tx.run(`DELETE FROM records WHERE endpointId IN (${ofWorkspace})`, [id]);
      await tx.run(`DELETE FROM endpoint_versions WHERE endpointId IN (${ofWorkspace})`, [id]);
      await tx.run(`DELETE FROM request_logs WHERE endpointId IN (${ofWorkspace})`, [id]);
      await tx.run('DELETE FROM endpoints WHERE workspaceId = ?', [id]);
      await tx.run('DELETE FROM workspace_members WHERE workspaceId = ?', [id]);
      await tx.run('DELETE FROM workspaces WHERE id = ?', [id]);
    });
    endpointIds.forEach(forgetRoute);
    return reply.send({ success: true, message: 'Workspace excluído com sucesso.' });
  });

  fastify.post('/_admin/workspaces/:id/apikey', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = parseOr400(apiKeyBody, request.body, reply);
    if (!body) return;
    if (!(await requireWorkspaceAccess(request, reply, id, { ownerOnly: true, message: 'Acesso negado.' }))) return;
    const db = await getDb();

    if (body.action === 'revoke') {
      await db.run('UPDATE workspaces SET apiKey = NULL WHERE id = ?', [id]);
      return reply.send({ success: true, apiKey: null });
    }
    const newApiKey = 'mf_wk_' + randomBytes(24).toString('hex');
    await db.run('UPDATE workspaces SET apiKey = ? WHERE id = ?', [newApiKey, id]);
    return reply.send({ success: true, apiKey: newApiKey });
  });

  // ---------- 4. Endpoints ----------
  fastify.get('/_admin/endpoints', auth, async (request, reply) => {
    const { workspaceId } = request.query as { workspaceId?: string };
    if (!workspaceId) return reply.status(400).send({ error: 'workspaceId é obrigatório' });
    if (!(await requireWorkspaceAccess(request, reply, workspaceId))) return;
    const db = await getDb();
    return db.all('SELECT * FROM endpoints WHERE workspaceId = ? ORDER BY createdAt DESC', [workspaceId]);
  });

  fastify.get('/_admin/endpoints/:id', auth, async (request, reply) => {
    const { id } = request.params as { id: string };
    const endpoint = await loadEndpointWithAccess(request, reply, id);
    if (!endpoint) return;
    return endpoint;
  });

  fastify.post('/_admin/endpoints', auth, async (request, reply) => {
    const body = parseOr400(createEndpointBody, request.body, reply);
    if (!body) return;
    if (!(await requireWorkspaceAccess(request, reply, body.workspaceId))) return;
    const db = await getDb();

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

    return reply.status(201).send(await db.get('SELECT * FROM endpoints WHERE id = ?', [id]));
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

    return reply.send(await db.get('SELECT * FROM endpoints WHERE id = ?', [id]));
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

    const rows = await db.all<Record<string, unknown>>('SELECT * FROM endpoints WHERE workspaceId = ? ORDER BY createdAt ASC', [wsId]);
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

  fastify.post('/_admin/workspaces/:wsId/import', { ...auth, bodyLimit: 20 * 1024 * 1024 }, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const db = await getDb();
    if (!(await db.get('SELECT id FROM workspaces WHERE id = ?', [wsId]))) return reply.status(404).send({ error: 'Workspace não encontrado.' });
    if (!(await requireWorkspaceAccess(request, reply, wsId))) return;
    const body = parseOr400(importBody, request.body, reply);
    if (!body) return;

    const existing = await db.all<any>('SELECT * FROM endpoints WHERE workspaceId = ?', [wsId]);
    const byRoute = new Map(existing.map((ep) => [`${ep.method} ${ep.path}`, ep]));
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
    const version = await db.get('SELECT * FROM endpoint_versions WHERE id = ? AND endpointId = ?', [versionId, id]);
    if (!version) return reply.status(404).send({ error: 'Versão não encontrada.' });
    return version;
  });

  fastify.post('/_admin/endpoints/:id/versions/:versionId/restore', auth, async (request, reply) => {
    const { id, versionId } = request.params as { id: string; versionId: string };
    const existing = await loadEndpointWithAccess(request, reply, id);
    if (!existing) return;
    const db = await getDb();

    const version = await db.get('SELECT * FROM endpoint_versions WHERE id = ? AND endpointId = ?', [versionId, id]);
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

    return reply.send(await db.get('SELECT * FROM endpoints WHERE id = ?', [id]));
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
      `SELECT r.* FROM request_logs r JOIN endpoints e ON r.endpointId = e.id ${where} ORDER BY r.timestamp DESC LIMIT ? OFFSET ?`,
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

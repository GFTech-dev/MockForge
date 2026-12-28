import { FastifyInstance } from 'fastify';
import { randomUUID } from 'crypto';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/database';
import { ENDPOINT_COLUMNS } from '../db/colunas';
import { buildOpenApiSpec } from '../engine/openapiGenerator';
import { requireWorkspaceAccess } from '../auth/access';
import { addMemberBody, parseOr400, resetPasswordBody } from '../validation';
import { clearFailures } from '../auth/loginThrottle';
import { mockBasePath } from '../auth/accounts';
import { publicBaseUrl } from '../publicUrl';
import { accountRestricted } from '../quotas';
import { perClientMax } from '../rateLimit';

export async function workspaceRoutes(fastify: FastifyInstance) {
  const auth = { preHandler: [fastify.authenticate] };

  // Especificação OpenAPI gerada a partir dos endpoints do workspace
  fastify.get('/_admin/workspaces/:wsId/openapi.json', auth, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const db = await getDb();

    const workspace = await db.get('SELECT id, name, rootPaths, CASE WHEN apiKeyHash IS NULL THEN 0 ELSE 1 END as hasApiKey FROM workspaces WHERE id = ?', [wsId]);
    if (!workspace) return reply.status(404).send({ error: 'Workspace não encontrado.' });
    if (!(await requireWorkspaceAccess(request, reply, wsId))) return;

    const endpoints = await db.all(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE workspaceId = ?`, [wsId]);
    // Com PUBLIC_URL, o endereço do servidor na especificação sai dela, e não do cabeçalho Host de quem pediu.
    const origin = publicBaseUrl() ?? `${request.protocol}://${request.host}`;
    return reply.send(buildOpenApiSpec(workspace, endpoints, `${origin}${mockBasePath(workspace)}`));
  });

  fastify.get('/_admin/workspaces/:wsId/members', auth, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    if (!(await requireWorkspaceAccess(request, reply, wsId))) return;
    const db = await getDb();
    return db.all(`
      SELECT u.id, u.name, u.email, wm.role, wm.createdAt
      FROM workspace_members wm
      JOIN users u ON wm.userId = u.id
      WHERE wm.workspaceId = ?
    `, [wsId]);
  });

  fastify.post('/_admin/workspaces/:wsId/members', { ...auth, config: { rateLimit: { max: perClientMax(20), timeWindow: '1 minute' } } }, async (request, reply) => {
    const { wsId } = request.params as { wsId: string };
    const body = parseOr400(addMemberBody, request.body, reply);
    if (!body) return;
    // A conta pública não põe ninguém num workspace: sem convite com aceite, a rota deixaria qualquer conta
    // descobrir quais e-mails têm cadastro e pôr outra pessoa num workspace sem ela pedir.
    if (await accountRestricted(await getDb(), request.user.id)) {
      return reply.status(403).send({ error: 'Nesta instância, só o administrador adiciona membros a um workspace.' });
    }
    if (!(await requireWorkspaceAccess(request, reply, wsId, { ownerOnly: true, message: 'Apenas donos do workspace ou administradores podem adicionar membros.' }))) return;
    const db = await getDb();

    const user = await db.get('SELECT id FROM users WHERE email = ?', [body.email]);
    if (!user) {
      return reply.status(404).send({ error: 'Usuário não encontrado com este e-mail. Cadastre-o primeiro.' });
    }
    if (await db.get('SELECT id FROM workspace_members WHERE workspaceId = ? AND userId = ?', [wsId, user.id])) {
      return reply.status(400).send({ error: 'Usuário já é membro deste workspace.' });
    }

    await db.run('INSERT INTO workspace_members (id, workspaceId, userId, role) VALUES (?, ?, ?, ?)', [randomUUID(), wsId, user.id, body.role]);
    return reply.send({ success: true, message: 'Membro adicionado com sucesso.' });
  });

  fastify.delete('/_admin/workspaces/:wsId/members/:userId', auth, async (request, reply) => {
    const { wsId, userId } = request.params as { wsId: string; userId: string };
    if (!(await requireWorkspaceAccess(request, reply, wsId, { ownerOnly: true, message: 'Apenas donos do workspace podem remover membros.' }))) return;

    if (userId === request.user.id && request.user.role !== 'admin') {
      return reply.status(400).send({ error: 'Você não pode remover a si próprio.' });
    }

    const db = await getDb();
    const memberToRemove = await db.get('SELECT role FROM workspace_members WHERE workspaceId = ? AND userId = ?', [wsId, userId]);
    if (memberToRemove?.role === 'owner') {
      return reply.status(400).send({ error: 'Não é possível remover o dono do workspace.' });
    }

    await db.run('DELETE FROM workspace_members WHERE workspaceId = ? AND userId = ?', [wsId, userId]);
    return reply.send({ success: true, message: 'Membro removido.' });
  });

  // Admin redefine a senha de um usuário (e desbloqueia a conta)
  fastify.put('/_admin/users/:id/password', auth, async (request, reply) => {
    if (request.user.role !== 'admin') {
      return reply.status(403).send({ error: 'Apenas administradores podem redefinir senhas.' });
    }
    const { id } = request.params as { id: string };
    const body = parseOr400(resetPasswordBody, request.body, reply);
    if (!body) return;
    const db = await getDb();

    const result = await db.run(
      // tokenVersion + 1: as sessões abertas do usuário caem junto com a senha antiga.
      'UPDATE users SET password = ?, failedLoginAttempts = 0, failedLoginSince = NULL, lockedUntil = NULL, tokenVersion = tokenVersion + 1, updatedAt = CURRENT_TIMESTAMP WHERE id = ?',
      [await bcrypt.hash(body.newPassword, 10), id]
    );
    if (result.changes === 0) return reply.status(404).send({ error: 'Usuário não encontrado.' });
    const target = await db.get<{ email: string }>('SELECT email FROM users WHERE id = ?', [id]);
    if (target) clearFailures(target.email); // desbloqueia o login do usuário em todos os IPs
    return reply.send({ success: true, message: 'Senha do usuário atualizada com sucesso.' });
  });
}

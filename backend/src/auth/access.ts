import type { FastifyReply, FastifyRequest } from 'fastify';
import { getDb } from '../db/database';
import { ENDPOINT_COLUMNS } from '../db/colunas';

export type WorkspaceRole = 'owner' | 'member' | 'admin';

/**
 * Papel do usuário logado no workspace. Administradores do sistema têm acesso a todos.
 * Retorna null quando o usuário não tem vínculo.
 */
export async function getWorkspaceRole(request: FastifyRequest, workspaceId: string | null | undefined): Promise<WorkspaceRole | null> {
  if (!workspaceId) return request.user.role === 'admin' ? 'admin' : null;
  if (request.user.role === 'admin') return 'admin';
  const db = await getDb();
  const membership = await db.get<{ role: string }>(
    'SELECT role FROM workspace_members WHERE workspaceId = ? AND userId = ?',
    [workspaceId, request.user.id]
  );
  if (!membership) return null;
  return membership.role === 'owner' ? 'owner' : 'member';
}

/** Garante acesso ao workspace; responde 403 e retorna false quando não há vínculo. */
export async function requireWorkspaceAccess(
  request: FastifyRequest,
  reply: FastifyReply,
  workspaceId: string | null | undefined,
  options: { ownerOnly?: boolean; message?: string } = {}
): Promise<boolean> {
  const role = await getWorkspaceRole(request, workspaceId);
  const allowed = role !== null && (!options.ownerOnly || role === 'owner' || role === 'admin');
  if (!allowed) {
    reply.status(403).send({ error: options.message || 'Acesso negado a este workspace.' });
    return false;
  }
  return true;
}

/**
 * Carrega um endpoint garantindo que o usuário logado pertence ao workspace dele.
 * Responde 404 (não existe) ou 403 (sem acesso) e retorna null nesses casos.
 */
export async function loadEndpointWithAccess(request: FastifyRequest, reply: FastifyReply, endpointId: string): Promise<any | null> {
  const db = await getDb();
  const endpoint = await db.get(`SELECT ${ENDPOINT_COLUMNS} FROM endpoints WHERE id = ?`, [endpointId]);
  if (!endpoint) {
    reply.status(404).send({ error: 'Endpoint não encontrado.' });
    return null;
  }
  if (!(await requireWorkspaceAccess(request, reply, endpoint.workspaceId))) return null;
  return endpoint;
}

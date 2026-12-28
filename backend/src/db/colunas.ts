/**
 * Listas de colunas das consultas cujo resultado vira objeto ou sai pela API. Com a lista explícita, uma coluna
 * criada depois (um segredo, um campo interno) não aparece numa resposta por acidente: quem precisa dela acrescenta
 * aqui, de propósito.
 */

/** O mock como o painel recebe e como as versões são gravadas. */
export const ENDPOINT_COLUMNS =
  'id, name, path, method, mode, statusCode, delayMs, errorRate, schema, staticResponse, fieldOverrides, ' +
  'responseHeaders, workspaceId, createdAt, updatedAt';

/** Uma versão guardada de um mock, como o painel recebe e como a restauração lê. */
export const ENDPOINT_VERSION_COLUMNS =
  'id, endpointId, version, name, path, method, mode, statusCode, delayMs, errorRate, schema, staticResponse, ' +
  'fieldOverrides, responseHeaders, changedBy, changedAt';

/** O que os fluxos de entrada leem da conta para decidir e abrir a sessão. Sem o hash da senha. */
export const SESSION_USER_COLUMNS = 'id, name, email, role, tokenVersion, emailVerified, ssoSub, disabledAt';

/** O link de uso único (auth/accounts.ts, TokenRow). O hash do token não sai do banco. */
export const TOKEN_COLUMNS = 'id, kind, email, userId, expiresAt, usedAt';

/** Um registro de requisição como o painel recebe (consulta com a tabela como `r`). */
export const REQUEST_LOG_COLUMNS =
  'r.id, r.endpointId, r.path, r.method, r.statusCode, r.responseDelay, r.isSimulatedError, r.timestamp';

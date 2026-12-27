import { z } from 'zod';
import type { FastifyReply } from 'fastify';

const email = z.string().trim().toLowerCase().max(255).pipe(z.email('E-mail inválido.'));
const name = z.string().trim().min(1, 'Nome é obrigatório.').max(255);
const password = z.string().min(6, 'A senha deve possuir no mínimo 6 caracteres.').max(200);

export const loginBody = z.object({
  email: z.string().trim().toLowerCase().min(1, 'E-mail e senha são obrigatórios.').max(255),
  password: z.string().min(1, 'E-mail e senha são obrigatórios.').max(200)
});

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: password
});

export const createUserBody = z.object({
  name,
  email,
  password,
  role: z.enum(['user', 'admin']).default('user')
});

export const createWorkspaceBody = z.object({
  name: z.string().trim().min(1, 'O nome do workspace é obrigatório.').max(255),
  description: z.string().trim().max(1000).optional().default('')
});

export const apiKeyBody = z.object({
  action: z.enum(['generate', 'revoke'])
});

export const addMemberBody = z.object({
  email,
  role: z.enum(['member', 'owner']).default('member')
});

export const resetPasswordBody = z.object({
  newPassword: password
});

// --- Cadastro público ---

/** Senha escolhida no cadastro e na redefinição por e-mail (mais longa que o mínimo antigo do painel). */
const publicPassword = z.string().min(8, 'A senha deve ter no mínimo 8 caracteres.').max(200);
const linkToken = z.string().min(20, 'Link inválido.').max(200, 'Link inválido.');

export const signupBody = z.object({ email });
export const checkLinkBody = z.object({ kind: z.enum(['confirm', 'reset']), token: linkToken });
export const confirmSignupBody = z.object({ token: linkToken, name, password: publicPassword });
export const forgotPasswordBody = z.object({ email });
export const resetWithTokenBody = z.object({ token: linkToken, newPassword: publicPassword });
export const unlinkSsoBody = z.object({ currentPassword: z.string().min(1, 'Informe a senha atual.').max(200) });
export const userStatusBody = z.object({ disabled: z.boolean() });

// --- Endpoints de mock ---

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ALL'] as const;

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/**
 * Cabeçalhos que um mock não pode definir: os de transporte e os que mexem na segurança da origem do painel
 * (os mocks são servidos no mesmo host do /_admin: cookie, CSP, sniffing, HSTS, service worker...).
 */
const FORBIDDEN_HEADERS = new Set([
  'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'upgrade', 'host',
  'set-cookie', 'set-cookie2', 'content-security-policy', 'content-security-policy-report-only',
  'x-content-type-options', 'clear-site-data', 'strict-transport-security', 'x-frame-options', 'refresh',
  'service-worker-allowed', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy',
  // Valem para a origem inteira: coletor de relatórios (receberia URLs e erros do painel), Alt-Svc, políticas...
  'nel', 'report-to', 'reporting-endpoints', 'alt-svc', 'origin-agent-cluster', 'permissions-policy',
  'document-policy', 'accept-ch', 'critical-ch', 'x-xss-protection'
]);

/**
 * Cabeçalho que um mock pode devolver (também usado na leitura, para o que já estiver gravado no banco).
 * WWW-Authenticate só com o esquema Bearer: Basic/Digest fariam o navegador abrir a caixa de usuário e senha com o
 * nome do host do MockForge.
 */
export const isAllowedResponseHeader = (name: string, value?: string) => {
  if (!HEADER_NAME.test(name)) return false;
  const lower = name.toLowerCase();
  if (FORBIDDEN_HEADERS.has(lower)) return false;
  if (lower === 'www-authenticate') return /^\s*Bearer(\s|$)/i.test(value ?? '');
  return true;
};

/** Headers customizados da resposta: objeto { nome: valor } ou string JSON desse objeto. */
export const responseHeadersField = z
  .union([z.string(), z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))])
  .transform((value, ctx) => {
    let obj: Record<string, unknown>;
    if (typeof value === 'string') {
      if (!value.trim()) return {};
      try {
        obj = JSON.parse(value);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'responseHeaders deve ser um JSON de objeto.' });
        return z.NEVER;
      }
    } else {
      obj = value;
    }
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
      ctx.addIssue({ code: 'custom', message: 'responseHeaders deve ser um objeto { "Nome": "valor" }.' });
      return z.NEVER;
    }
    const out: Record<string, string> = {};
    for (const [key, raw] of Object.entries(obj)) {
      const headerName = key.trim();
      const headerValue = String(raw);
      if (!isAllowedResponseHeader(headerName, headerValue)) {
        ctx.addIssue({ code: 'custom', message: `Header não permitido: "${key}".` });
        return z.NEVER;
      }
      if (/[\r\n]/.test(headerValue) || headerValue.length > 2000) {
        ctx.addIssue({ code: 'custom', message: `Valor inválido no header "${key}".` });
        return z.NEVER;
      }
      out[headerName] = headerValue;
    }
    if (Object.keys(out).length > 50) {
      ctx.addIssue({ code: 'custom', message: 'Máximo de 50 headers por endpoint.' });
      return z.NEVER;
    }
    return out;
  });

const jsonText = (max: number) => z.union([z.string().max(max), z.record(z.string(), z.any()), z.array(z.any())]);

const endpointFields = {
  name: z.string().trim().min(1).max(200),
  path: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((p) => !/\s/.test(p), 'O caminho não pode conter espaços.'),
  method: z.string().transform((m) => m.toUpperCase()).pipe(z.enum(HTTP_METHODS)),
  mode: z.enum(['dynamic', 'stateful', 'static']),
  statusCode: z.coerce.number().int().min(100).max(599),
  delayMs: z.coerce.number().int().min(0).max(60_000),
  errorRate: z.coerce.number().min(0).max(100),
  schema: jsonText(500_000),
  staticResponse: z.union([jsonText(500_000), z.null()]),
  fieldOverrides: z.union([z.string().max(100_000), z.record(z.string(), z.string()), z.null()]),
  responseHeaders: z.union([responseHeadersField, z.null()]),
  workspaceId: z.string().min(1).max(100)
};

export const createEndpointBody = z.object({
  ...endpointFields,
  method: endpointFields.method.default('GET'),
  mode: endpointFields.mode.default('dynamic'),
  statusCode: endpointFields.statusCode.default(200),
  delayMs: endpointFields.delayMs.default(0),
  errorRate: endpointFields.errorRate.default(0),
  staticResponse: endpointFields.staticResponse.optional(),
  fieldOverrides: endpointFields.fieldOverrides.optional(),
  responseHeaders: endpointFields.responseHeaders.optional()
});

export const updateEndpointBody = z.object(endpointFields).partial();

// --- Exportação / importação de workspace (#27) ---

export const EXPORT_FORMAT = 'mockforge-workspace';
export const EXPORT_VERSION = 1;

/** Um endpoint no arquivo exportado: os mesmos campos da criação, sem id nem workspace. */
export const importEndpoint = createEndpointBody.omit({ workspaceId: true });

export const importBody = z.object({
  format: z.literal(EXPORT_FORMAT, { message: 'Arquivo não reconhecido: use um JSON exportado pelo MockForge.' }),
  version: z.coerce.number().int().min(1).max(EXPORT_VERSION, { message: 'Este arquivo foi gerado por uma versão mais nova do MockForge.' }),
  endpoints: z.array(importEndpoint).min(1, 'O arquivo não contém endpoints.').max(1000, 'Máximo de 1000 endpoints por importação.'),
  onConflict: z.enum(['skip', 'replace', 'duplicate']).default('skip')
});

export const schemaOnlyBody = z.object({
  schema: jsonText(500_000),
  count: z.coerce.number().int().min(1).max(100).optional().default(1),
  fieldOverrides: z.union([z.string(), z.record(z.string(), z.string())]).optional()
});

export const logsQuery = z.object({
  endpointId: z.string().min(1).optional(),
  workspaceId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0)
});

/**
 * Valida request.body (ou outra fonte) com o schema; responde 400 com mensagem clara e retorna null se inválido.
 */
export function parseOr400<T extends z.ZodTypeAny>(
  schema: T,
  data: unknown,
  reply: FastifyReply
): z.infer<T> | null {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const first = result.error.issues[0];
    const field = first?.path?.length ? `${first.path.join('.')}: ` : '';
    reply.status(400).send({ error: `${field}${first?.message || 'Dados inválidos.'}` });
    return null;
  }
  return result.data;
}

import { generateMockFromTemplate, parseUserSchema, TemplateTooLargeError } from './mockGenerator';

export interface WorkspaceForSpec {
  id: string;
  name: string;
  /** O workspace exige chave de API (a chave em si não está guardada, só o hash). */
  hasApiKey?: boolean | number | null;
}

export interface EndpointForSpec {
  name: string;
  path: string;
  method: string;
  mode: string;
  statusCode: number;
  schema: string;
  staticResponse?: string | null;
  fieldOverrides?: string | null;
  responseHeaders?: string | null;
  errorRate: number;
}

function parseHeaders(text?: string | null): Record<string, string> {
  if (!text) return {};
  try {
    const obj = JSON.parse(text);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch {
    return {};
  }
}

const ALL_METHOD_VERBS = ['get', 'post', 'put', 'patch', 'delete'];

/**
 * Infere um JSON Schema (subset OpenAPI 3.0) recursivamente a partir de um valor de exemplo.
 */
export function inferJsonSchema(value: any): any {
  if (value === null || value === undefined) {
    return { nullable: true };
  }
  if (Array.isArray(value)) {
    return { type: 'array', items: value.length > 0 ? inferJsonSchema(value[0]) : {} };
  }
  if (typeof value === 'object') {
    const properties: Record<string, any> = {};
    for (const [key, val] of Object.entries(value)) {
      properties[key] = inferJsonSchema(val);
    }
    return { type: 'object', properties };
  }
  if (typeof value === 'number') {
    return { type: Number.isInteger(value) ? 'integer' : 'number' };
  }
  if (typeof value === 'boolean') {
    return { type: 'boolean' };
  }
  return { type: 'string' };
}

function resolveSchemaAndExample(ep: EndpointForSpec): { schemaSource: any; example: any } {
  if (ep.mode === 'static') {
    let staticBody: any;
    try {
      staticBody = JSON.parse(ep.staticResponse || '{}');
    } catch {
      staticBody = { message: ep.staticResponse || 'Static mock response' };
    }
    return { schemaSource: staticBody, example: staticBody };
  }

  const schemaObj = parseUserSchema(ep.schema);
  let fieldOverrides = {};
  try {
    if (ep.fieldOverrides) fieldOverrides = JSON.parse(ep.fieldOverrides);
  } catch {}

  let example: any;
  try {
    example = generateMockFromTemplate(schemaObj, fieldOverrides);
  } catch (err) {
    // Modelo grande demais: a especificação sai sem exemplo para este endpoint, sem derrubar a exportação.
    if (!(err instanceof TemplateTooLargeError)) throw err;
    example = undefined;
  }
  return { schemaSource: schemaObj, example };
}

function buildOperation(ep: EndpointForSpec, parameters: any[]): any {
  const { schemaSource, example } = resolveSchemaAndExample(ep);

  const headers = parseHeaders(ep.responseHeaders);
  const responses: Record<string, any> = {
    [String(ep.statusCode)]: {
      description: ep.name || 'Resposta mockada',
      ...(Object.keys(headers).length > 0 && {
        headers: Object.fromEntries(
          Object.entries(headers).map(([name, value]) => [name, { schema: { type: 'string' }, example: String(value) }])
        )
      }),
      content: {
        'application/json': { schema: inferJsonSchema(schemaSource), example }
      }
    }
  };

  if (ep.errorRate > 0) {
    responses['500'] = {
      description: 'Erro simulado (Chaos Engineering)',
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              error: { type: 'string' },
              message: { type: 'string' },
              statusCode: { type: 'integer' }
            }
          },
          example: {
            error: 'Simulated Server Error (Chaos)',
            message: `Esta falha foi gerada artificialmente devido à taxa de erro configurada (${ep.errorRate}%).`,
            statusCode: 500
          }
        }
      }
    };
  }

  const operation: any = { summary: ep.name, responses };
  if (parameters.length > 0) operation.parameters = parameters;
  return operation;
}

/**
 * Monta um documento OpenAPI 3.0.3 a partir dos endpoints cadastrados em um workspace.
 */
export function buildOpenApiSpec(workspace: WorkspaceForSpec, endpoints: EndpointForSpec[], baseUrl: string): any {
  const paths: Record<string, any> = {};

  for (const ep of endpoints) {
    const [rawPath, rawQuery = ''] = ep.path.trim().split('?');
    const openApiPath = rawPath.replace(/:([a-zA-Z0-9_]+)/g, '{$1}') || '/';
    const paramNames = (rawPath.match(/:[a-zA-Z0-9_]+/g) || []).map((p: string) => p.substring(1));
    const pathParams = paramNames.map((name: string) => ({
      name,
      in: 'path',
      required: true,
      schema: { type: 'string' }
    }));
    const queryParams = rawQuery.split('&').filter(Boolean).map((pair) => {
      const [name, value] = pair.split('=');
      return {
        name,
        in: 'query',
        required: true,
        schema: value === undefined ? { type: 'string' } : { type: 'string', enum: [value] }
      };
    });
    const parameters = [...pathParams, ...queryParams];

    const operation = buildOperation(ep, parameters);
    // Stateful: a coleção aceita GET/POST e o item ("/{id}") aceita GET/PUT/PATCH/DELETE.
    const verbs = ep.mode === 'stateful'
      ? ['get', 'post']
      : ep.method === 'ALL' ? ALL_METHOD_VERBS : [ep.method.toLowerCase()];

    if (!paths[openApiPath]) paths[openApiPath] = {};
    for (const verb of verbs) {
      paths[openApiPath][verb] = operation;
    }

    if (ep.mode === 'stateful' && !/\}$/.test(openApiPath)) {
      const itemPath = `${openApiPath.replace(/\/$/, '')}/{id}`;
      const itemOperation = buildOperation(ep, [...pathParams, { name: 'id', in: 'path', required: true, schema: { type: 'string' } }]);
      if (!paths[itemPath]) paths[itemPath] = {};
      for (const verb of ['get', 'put', 'patch', 'delete']) {
        paths[itemPath][verb] = itemOperation;
      }
    }
  }

  const spec: any = {
    openapi: '3.0.3',
    info: { title: workspace.name, version: '1.0.0' },
    servers: [{ url: baseUrl }],
    paths
  };

  if (workspace.hasApiKey) {
    spec.components = {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-Api-Key' }
      }
    };
    spec.security = [{ ApiKeyAuth: [] }];
  }

  return spec;
}

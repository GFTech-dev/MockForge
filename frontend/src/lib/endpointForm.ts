import type { EndpointForm, FieldOverrides, HeaderRow } from '../types';

export const headersToRows = (raw?: string): HeaderRow[] => {
  try {
    const obj = raw ? JSON.parse(raw) : {};
    return Object.entries(obj).map(([name, value]) => ({ name, value: String(value) }));
  } catch {
    return [];
  }
};

export const rowsToHeaders = (rows: HeaderRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((r) => r.name.trim()).map((r) => [r.name.trim(), r.value]));

export const parseOverrides = (raw?: string): FieldOverrides => {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/** Modelo de um mock novo. */
export function newEndpointTemplate(): EndpointForm {
  return {
    name: 'Novo Mock API',
    path: `/api/v1/mock-${Math.floor(Math.random() * 1000)}`,
    method: 'GET',
    mode: 'dynamic',
    statusCode: 200,
    delayMs: 150,
    errorRate: 0,
    schema: JSON.stringify(
      {
        id: 'uuid',
        titulo: 'Exemplo de Modelo',
        usuario: 'Nome do Usuário',
        email: 'usuario@dominio.com',
        valor: 150.75,
        ativo: true
      },
      null,
      2
    ),
    staticResponse: '{\n  "status": "success"\n}',
    fieldOverrides: '{}'
  };
}

const EDITABLE_FIELDS = ['name', 'path', 'method', 'mode', 'statusCode', 'delayMs', 'errorRate', 'schema', 'staticResponse', 'workspaceId'] as const;

/**
 * Representação canônica do que o usuário pode editar, usada para detectar alterações não salvas (#22).
 * Overrides "auto" equivalem a não ter override; headers sem nome são ignorados.
 */
export function editorSnapshot(form: EndpointForm, overrides: FieldOverrides, headers: HeaderRow[], fallbackWorkspaceId?: string): string {
  const fields = Object.fromEntries(
    EDITABLE_FIELDS.map((key) => {
      const value = key === 'workspaceId' ? form.workspaceId || fallbackWorkspaceId || '' : form[key];
      return [key, value ?? ''];
    })
  );
  const cleanOverrides = Object.fromEntries(
    Object.entries(overrides)
      .filter(([, preset]) => preset && preset !== 'auto')
      .sort(([a], [b]) => a.localeCompare(b))
  );
  const cleanHeaders = Object.entries(rowsToHeaders(headers)).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([fields, cleanOverrides, cleanHeaders]);
}

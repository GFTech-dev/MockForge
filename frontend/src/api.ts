/**
 * Cliente da API administrativa. A sessão fica num cookie httpOnly (o JavaScript não vê o token);
 * quando o backend responde 401, avisamos a aplicação para voltar à tela de login.
 */
let onUnauthorized: () => void = () => {};

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

export async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...options, credentials: 'same-origin' });
  if (res.status === 401) onUnauthorized();
  return res;
}

/** POST/PUT com corpo JSON. */
export function apiSend(url: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<Response> {
  return apiFetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

/** Lê a mensagem de erro que o backend devolve em { error }. */
export async function errorMessage(res: Response, fallback: string): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return data?.error || fallback;
}

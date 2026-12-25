/**
 * Endereço público do painel (PUBLIC_URL), sem barra no fim; null quando falta ou não é só esquema + host.
 * Os links dos e-mails, o retorno do SSO e a especificação OpenAPI saem daqui, nunca do cabeçalho Host da requisição.
 */
export function publicBaseUrl(): string | null {
  const value = process.env.PUBLIC_URL?.trim().replace(/\/$/, '');
  return value && /^https?:\/\/[^/\s]+$/.test(value) ? value : null;
}

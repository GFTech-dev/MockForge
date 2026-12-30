/**
 * E-mail de suporte da instância (SUPPORT_EMAIL), opcional e sem valor padrão. Com ele, as mensagens da tela de entrar
 * que mandam falar com alguém (conta desativada, sem permissão, sem usuário) mostram o endereço como link mailto:.
 * Sem ele, ou com um valor que não parece e-mail, as mensagens ficam como sempre foram.
 */

/** Formato simples: algo@domínio.tld, sem espaço, aspas, sinais de tag nem caracteres que mudam um link mailto:. */
const SIMPLE_EMAIL = /^[^\s@<>"'`()\\,;:?&#%/]+@[^\s@<>"'`()\\,;:?&#%/]+\.[^\s@<>"'`()\\,;:?&#%/.]+$/;

/** O e-mail aceito para o texto, ou null quando ele não serve. */
export function validSupportEmail(raw: string | undefined | null): string | null {
  const value = raw?.trim();
  if (!value || value.length > 254) return null;
  return SIMPLE_EMAIL.test(value) ? value : null;
}

/** O e-mail de suporte da instância (lido a cada chamada, como as outras variáveis), ou null. */
export function supportEmail(): string | null {
  return validSupportEmail(process.env.SUPPORT_EMAIL);
}

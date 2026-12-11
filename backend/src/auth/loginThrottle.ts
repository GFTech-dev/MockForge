/**
 * Limite de tentativas de login por senha.
 *
 * O bloqueio é por par (e-mail, IP): 5 senhas erradas seguram aquele par por 15 min, sem travar a conta para quem
 * entra de outro lugar (antes, 5 tentativas de qualquer origem bloqueavam o administrador). Conta também e-mails
 * que não existem, para a resposta não revelar quais existem. Acima de 50 falhas por e-mail em 1 h, vindas de
 * qualquer IP, cada nova tentativa daquele e-mail espera alguns segundos (atraso, não bloqueio).
 *
 * Fica na memória do processo (com teto de entradas): com várias réplicas o limite vale por réplica.
 */
const MAX_FAILURES_PER_PAIR = 5;
const LOCK_MS = 15 * 60_000;
const PAIR_WINDOW_MS = 15 * 60_000;
const EMAIL_SOFT_LIMIT = 50;
const EMAIL_WINDOW_MS = 60 * 60_000;
const EMAIL_DELAY_MS = 2_000;
const MAX_ENTRIES = 10_000;

interface Counter {
  failures: number;
  since: number;
  lockedUntil: number;
}

const pairs = new Map<string, Counter>();
const emails = new Map<string, Counter>();

const pairKey = (email: string, ip: string) => `${email.toLowerCase()}|${ip}`;

function current(map: Map<string, Counter>, key: string, windowMs: number, now: number): Counter | undefined {
  const c = map.get(key);
  if (!c) return undefined;
  if (c.lockedUntil <= now && now - c.since > windowMs) {
    map.delete(key);
    return undefined;
  }
  return c;
}

function prune(map: Map<string, Counter>, windowMs: number, now: number) {
  if (map.size < MAX_ENTRIES) return;
  for (const [key, c] of map) {
    if (c.lockedUntil <= now && now - c.since > windowMs) map.delete(key);
  }
  // Ainda cheio: descarta os mais antigos (o Map guarda a ordem de inserção).
  for (const key of map.keys()) {
    if (map.size < MAX_ENTRIES) break;
    map.delete(key);
  }
}

function bump(map: Map<string, Counter>, key: string, windowMs: number, now: number): Counter {
  let c = current(map, key, windowMs, now);
  if (!c) {
    prune(map, windowMs, now);
    c = { failures: 0, since: now, lockedUntil: 0 };
    map.set(key, c);
  }
  c.failures++;
  return c;
}

/** Milissegundos que faltam para o par (e-mail, IP) poder tentar de novo; 0 quando liberado. */
export function lockedFor(email: string, ip: string, now = Date.now()): number {
  const c = current(pairs, pairKey(email, ip), PAIR_WINDOW_MS, now);
  return c && c.lockedUntil > now ? c.lockedUntil - now : 0;
}

/** Atraso a aplicar antes de conferir a senha, quando o e-mail está sob ataque distribuído. */
export function emailDelayMs(email: string, now = Date.now()): number {
  const c = current(emails, email.toLowerCase(), EMAIL_WINDOW_MS, now);
  return c && c.failures >= EMAIL_SOFT_LIMIT ? EMAIL_DELAY_MS : 0;
}

/** Registra uma senha errada. Devolve os milissegundos de bloqueio quando o par acabou de ser bloqueado. */
export function recordFailure(email: string, ip: string, now = Date.now()): number {
  bump(emails, email.toLowerCase(), EMAIL_WINDOW_MS, now);
  const c = bump(pairs, pairKey(email, ip), PAIR_WINDOW_MS, now);
  if (c.failures >= MAX_FAILURES_PER_PAIR) {
    c.failures = 0;
    c.since = now;
    c.lockedUntil = now + LOCK_MS;
    return LOCK_MS;
  }
  return 0;
}

/** Login certo (no par) ou senha redefinida/SSO (todos os pares do e-mail): zera os contadores. */
export function clearFailures(email: string, ip?: string) {
  const e = email.toLowerCase();
  if (ip !== undefined) {
    pairs.delete(pairKey(e, ip));
    return;
  }
  emails.delete(e);
  for (const key of pairs.keys()) {
    if (key.startsWith(`${e}|`)) pairs.delete(key);
  }
}

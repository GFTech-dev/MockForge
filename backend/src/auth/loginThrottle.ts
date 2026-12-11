import type { Db } from '../db/database';
import { clientKey } from '../net';

/**
 * Limites do login por senha, em duas camadas:
 *
 * 1. Teto por conta, no banco (vale para todas as réplicas e sobrevive a deploy): 10 senhas erradas em 15 min,
 *    vindas de qualquer IP, bloqueiam o login por senha da conta por 15 min. Não depende do IP, então segura
 *    também o ataque distribuído e o caso em que o app só enxerga o IP do proxy. A redefinição de senha pelo
 *    administrador e o login pelo SSO desbloqueiam.
 * 2. Par (e-mail, cliente), em memória: 5 senhas erradas do mesmo cliente (IPv4, ou o /64 do IPv6) seguram aquele
 *    par por 15 min. Conta também e-mails que não existem, para a resposta não revelar quais existem.
 *
 * A conta bloqueada responde o mesmo 401 genérico de senha errada.
 */
export const ACCOUNT_MAX_FAILURES = 10;
const ACCOUNT_WINDOW_MS = 15 * 60_000;
const ACCOUNT_LOCK_MS = 15 * 60_000;

const MAX_FAILURES_PER_PAIR = 5;
const LOCK_MS = 15 * 60_000;
const PAIR_WINDOW_MS = 15 * 60_000;
const MAX_ENTRIES = 10_000;

// ---------- 1. Teto por conta (banco) ----------

interface AccountRow {
  lockedUntil?: string | null;
}

/** A conta está com o login por senha bloqueado agora? */
export function accountLocked(user: AccountRow, now = Date.now()): boolean {
  return Boolean(user.lockedUntil && Date.parse(user.lockedUntil) > now);
}

/** Registra uma senha errada na conta; ao chegar no teto, bloqueia e zera a contagem. */
export async function recordAccountFailure(db: Db, userId: string, now = Date.now()) {
  const windowStart = new Date(now - ACCOUNT_WINDOW_MS).toISOString();
  const nowIso = new Date(now).toISOString();
  // Uma instrução só para a contagem: réplicas diferentes somam na mesma linha sem perder tentativas.
  await db.run(
    `UPDATE users SET
       failedLoginAttempts = CASE WHEN failedLoginSince IS NULL OR failedLoginSince < ? THEN 1 ELSE failedLoginAttempts + 1 END,
       failedLoginSince = CASE WHEN failedLoginSince IS NULL OR failedLoginSince < ? THEN ? ELSE failedLoginSince END
     WHERE id = ?`,
    [windowStart, windowStart, nowIso, userId]
  );
  await db.run(
    'UPDATE users SET lockedUntil = ?, failedLoginAttempts = 0, failedLoginSince = NULL WHERE id = ? AND failedLoginAttempts >= ?',
    [new Date(now + ACCOUNT_LOCK_MS).toISOString(), userId, ACCOUNT_MAX_FAILURES]
  );
}

/** Login certo, redefinição de senha ou SSO: zera a contagem e o bloqueio da conta. */
export async function clearAccountFailures(db: Db, userId: string) {
  await db.run('UPDATE users SET failedLoginAttempts = 0, failedLoginSince = NULL, lockedUntil = NULL WHERE id = ?', [userId]);
}

// ---------- 2. Par (e-mail, cliente), em memória ----------

interface Counter {
  failures: number;
  since: number;
  lockedUntil: number;
}

const pairs = new Map<string, Counter>();

const pairKey = (email: string, ip: string) => `${email.toLowerCase()}|${clientKey(ip)}`;

function current(key: string, now: number): Counter | undefined {
  const c = pairs.get(key);
  if (!c) return undefined;
  if (c.lockedUntil <= now && now - c.since > PAIR_WINDOW_MS) {
    pairs.delete(key);
    return undefined;
  }
  return c;
}

function prune(now: number) {
  if (pairs.size < MAX_ENTRIES) return;
  for (const [key, c] of pairs) {
    if (c.lockedUntil <= now && now - c.since > PAIR_WINDOW_MS) pairs.delete(key);
  }
  // Ainda cheio: descarta os mais antigos (o Map guarda a ordem de inserção).
  for (const key of pairs.keys()) {
    if (pairs.size < MAX_ENTRIES) break;
    pairs.delete(key);
  }
}

/** Milissegundos que faltam para o par (e-mail, cliente) poder tentar de novo; 0 quando liberado. */
export function lockedFor(email: string, ip: string, now = Date.now()): number {
  const c = current(pairKey(email, ip), now);
  return c && c.lockedUntil > now ? c.lockedUntil - now : 0;
}

/** Registra uma senha errada no par. Devolve os milissegundos de bloqueio quando o par acabou de ser bloqueado. */
export function recordFailure(email: string, ip: string, now = Date.now()): number {
  const key = pairKey(email, ip);
  let c = current(key, now);
  if (!c) {
    prune(now);
    c = { failures: 0, since: now, lockedUntil: 0 };
    pairs.set(key, c);
  }
  c.failures++;
  if (c.failures >= MAX_FAILURES_PER_PAIR) {
    c.failures = 0;
    c.since = now;
    c.lockedUntil = now + LOCK_MS;
    return LOCK_MS;
  }
  return 0;
}

/** Login certo (só o par) ou senha redefinida/SSO (todos os pares do e-mail): zera os contadores em memória. */
export function clearFailures(email: string, ip?: string) {
  const e = email.toLowerCase();
  if (ip !== undefined) {
    pairs.delete(pairKey(e, ip));
    return;
  }
  for (const key of pairs.keys()) {
    if (key.startsWith(`${e}|`)) pairs.delete(key);
  }
}

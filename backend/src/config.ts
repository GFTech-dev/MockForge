import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { resolveDbPath, usesPostgres } from './db/database';

export interface AppConfig {
  port: number;
  jwtSecret: string;
  /** Origens liberadas por CORS nas rotas /_admin (vazio = nenhuma origem cross-site). */
  adminAllowedOrigins: string[];
  /** Força o cookie de sessão como Secure mesmo atrás de proxy sem X-Forwarded-Proto. */
  cookieSecure: boolean;
  trustProxy: boolean;
}

/**
 * Segredo do JWT: usa JWT_SECRET quando definido. Sem ele, gera um segredo aleatório e o guarda
 * em <pasta do banco>/.jwt-secret (permissão 600), para que as sessões sobrevivam a reinícios.
 * Nunca existe um segredo fixo no código.
 */
function resolveJwtSecret(): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv) {
    if (fromEnv.length < 32) {
      console.warn('⚠️  JWT_SECRET tem menos de 32 caracteres. Use um valor longo e aleatório.');
    }
    return fromEnv;
  }

  // No Postgres o segredo fica no banco (tabela settings), igual para todas as réplicas: veja buildApp.
  if (usesPostgres()) return '';

  const dbPath = resolveDbPath();
  if (dbPath === ':memory:') return randomBytes(48).toString('hex');

  const secretFile = path.join(path.dirname(dbPath), '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // arquivo ainda não existe
  }

  const generated = randomBytes(48).toString('hex');
  fs.mkdirSync(path.dirname(secretFile), { recursive: true });
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  console.log(`🔑 JWT_SECRET não definido: segredo aleatório gerado e salvo em ${secretFile}.`);
  return generated;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT || 3001),
    jwtSecret: resolveJwtSecret(),
    adminAllowedOrigins: (process.env.ALLOWED_ORIGIN || '')
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    trustProxy: process.env.TRUST_PROXY === 'true'
  };
}

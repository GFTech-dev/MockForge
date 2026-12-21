import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import { resolveDbPath, usesPostgres } from './db/database';
import { parseLandingPage } from './landing';

export interface AppConfig {
  port: number;
  jwtSecret: string;
  /** Origens liberadas por CORS nas rotas /_admin (vazio = nenhuma origem cross-site). */
  adminAllowedOrigins: string[];
  /** Força o cookie de sessão como Secure mesmo atrás de proxy sem X-Forwarded-Proto. */
  cookieSecure: boolean;
  /** Redes de onde o X-Forwarded-For é aceito (opção trustProxy do Fastify); `false` = nunca. */
  trustProxy: string[] | false;
  /** LANDING_PAGE=true: a raiz mostra a página de apresentação antes do login (padrão: desligada). */
  landingPage: boolean;
  /** PUBLIC_URL: endereço público do painel (og:url e og:image da landing; também usado pelo SSO). */
  publicUrl?: string;
}

/**
 * Redes confiáveis por padrão: loopback e a rede de pods do k3s (10.42.0.0/16), de onde o Traefik do cluster
 * conecta. Confiar na rede de pods inteira é aceitável por ora (não há NetworkPolicy; outro pod do cluster poderia
 * mandar um X-Forwarded-For inventado), mas nunca "qualquer origem".
 */
export const DEFAULT_TRUSTED_PROXIES = ['loopback', '10.42.0.0/16'];

/**
 * TRUST_PROXY: vazio ou "true" = redes padrão; "false" = não confia em proxy nenhum (o IP é o do socket);
 * senão, lista de IPs/CIDRs separados por vírgula (aceita também loopback, linklocal e uniquelocal).
 * "true" antes confiava em qualquer origem, o que deixava qualquer cliente que chegasse direto no app escolher o
 * próprio IP pelo cabeçalho.
 */
export function parseTrustProxy(value: string | undefined): string[] | false {
  const v = (value ?? '').trim();
  if (!v || v.toLowerCase() === 'true') return [...DEFAULT_TRUSTED_PROXIES];
  if (v.toLowerCase() === 'false') return false;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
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
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    landingPage: parseLandingPage(process.env.LANDING_PAGE),
    publicUrl: process.env.PUBLIC_URL?.trim() || undefined
  };
}

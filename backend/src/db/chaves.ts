import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { Db } from './database';

/**
 * Chave de API de um workspace. O banco guarda só o SHA-256 dela (workspaces.apiKeyHash) e o começo, para o painel
 * mostrar qual chave está em uso (workspaces.apiKeyPrefix); o valor inteiro só existe na resposta de quem a gerou.
 * A chave tem 192 bits aleatórios: um hash simples, sem sal nem custo, basta (não há o que adivinhar por dicionário).
 *
 * A coluna antiga, workspaces.apiKey, guardava a chave em claro. Ela continua existindo, sempre vazia: a migração
 * abaixo troca o que houver nela pelo hash, e quem já tinha a chave continua autenticando com a mesma.
 * Não há volta: a versão anterior do MockForge lê workspaces.apiKey, e depois da migração veria os workspaces sem
 * chave (abertos). Antes de voltar de versão, gere chaves novas ou restaure a cópia do banco.
 */
const KEY_PREFIX = 'mf_wk_';
const SHOWN_CHARS = KEY_PREFIX.length + 4;

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** Começo da chave que o painel exibe. De uma chave curta (que o MockForge nunca gerou) nada é exibido. */
export const apiKeyPrefixOf = (key: string) => (key.length >= SHOWN_CHARS * 2 ? key.slice(0, SHOWN_CHARS) : '');

export function newApiKey() {
  const key = KEY_PREFIX + randomBytes(24).toString('hex');
  return { key, hash: hashApiKey(key), prefix: apiKeyPrefixOf(key) };
}

/** Compara dois hashes em tempo constante. */
export function sameHash(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Troca as chaves em claro (workspaces.apiKey, de versões anteriores ou de um arquivo importado) pelo hash.
 * Roda em toda subida, dentro da transação do esquema; sem chave em claro no banco, não altera nada.
 */
export async function hashStoredApiKeys(db: Db): Promise<number> {
  const rows = await db.all<{ id: string; apiKey: string }>("SELECT id, apiKey FROM workspaces WHERE apiKey IS NOT NULL AND apiKey <> ''");
  for (const row of rows) {
    await db.run('UPDATE workspaces SET apiKeyHash = ?, apiKeyPrefix = ?, apiKey = NULL WHERE id = ?', [
      hashApiKey(row.apiKey), apiKeyPrefixOf(row.apiKey), row.id
    ]);
  }
  // Chave vazia nunca protegeu nada (o motor a tratava como "sem chave").
  await db.run("UPDATE workspaces SET apiKey = NULL WHERE apiKey = ''");
  return rows.length;
}

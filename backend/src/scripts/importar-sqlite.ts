/**
 * Leva os dados de um banco SQLite do MockForge para o Postgres de DATABASE_URL (a transição entre os dois drivers).
 *
 *   DATABASE_URL=postgres://... node dist/scripts/importar-sqlite.js caminho/mockforge.db [--substituir]
 *
 * O Postgres de destino sai do primeiro boot com o administrador e os exemplos; esses dados são trocados pelos do
 * arquivo. Se o destino já tiver mais usuários (já está em uso), só importa com --substituir.
 * Linhas órfãs (o SQLite roda sem checar chave estrangeira) ficam de fora e são contadas.
 * O segredo do JWT (.jwt-secret) não é copiado: quem estiver logado entra de novo.
 */
import { DatabaseSync } from 'node:sqlite';
import { closeDb, getDb, usesPostgres } from '../db/database';
import { markExistingRows } from '../db/contas';
import { hashStoredApiKeys } from '../db/chaves';

// Ordem das chaves estrangeiras: quem é referenciado entra primeiro.
const TABLES = ['users', 'workspaces', 'workspace_members', 'endpoints', 'endpoint_versions', 'records', 'request_logs'];

/** Coluna → tabela que ela referencia (só as que o Postgres checa). */
const REFERENCES: Record<string, Record<string, string>> = {
  workspaces: { ownerId: 'users' },
  workspace_members: { workspaceId: 'workspaces', userId: 'users' },
  endpoint_versions: { endpointId: 'endpoints' },
  records: { endpointId: 'endpoints' },
};

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--'));
  const replace = args.includes('--substituir');
  if (!file || !usesPostgres()) {
    console.error('Uso: DATABASE_URL=postgres://... importar-sqlite <arquivo.db> [--substituir]');
    process.exit(2);
  }

  const source = new DatabaseSync(file, { readOnly: true });
  const db = await getDb();
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM users'))!;
  if (count > 1 && !replace) {
    console.error(`O Postgres de destino já tem ${count} usuários. Use --substituir para apagar e importar mesmo assim.`);
    process.exit(1);
  }

  const report: string[] = [];
  await db.transaction(async (tx) => {
    for (const table of [...TABLES].reverse()) await tx.run(`DELETE FROM ${table}`);

    const ids: Record<string, Set<string>> = {};
    for (const table of TABLES) {
      ids[table] = new Set();
      const exists = source.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
      if (!exists) continue;
      const target = new Set((await tx.all<{ column_name: string }>(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?', [table]
      )).map((c) => c.column_name));

      let copied = 0;
      let orphans = 0;
      for (const row of source.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[]) {
        const refs = Object.entries(REFERENCES[table] ?? {});
        if (refs.some(([col, ref]) => !ids[ref].has(String(row[col])))) {
          orphans++;
          continue;
        }
        const cols = Object.keys(row).filter((c) => target.has(c));
        await tx.run(
          `INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          cols.map((c) => (typeof row[c] === 'bigint' ? Number(row[c]) : row[c]))
        );
        ids[table].add(String(row.id));
        copied++;
      }
      report.push(`${table} ${copied}` + (orphans ? ` (${orphans} órfãs puladas)` : ''));
    }

    // Arquivo de uma versão anterior ao cadastro público: as linhas chegam sem as colunas novas e recebem o mesmo
    // tratamento da migração (e-mails confirmados por quem operava a instância, workspaces respondendo na raiz).
    const sourceHas = (table: string, column: string) =>
      (source.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
    await markExistingRows(tx, {
      users: !sourceHas('users', 'emailVerified'),
      workspaces: !sourceHas('workspaces', 'rootPaths')
    });
    // Arquivo de uma versão que guardava a chave de API em claro: no destino fica só o hash (a chave continua valendo).
    await hashStoredApiKeys(tx);
    // Links de confirmação e de redefinição do destino apontavam para os usuários que acabaram de ser trocados.
    await tx.run('DELETE FROM auth_tokens');
  });

  source.close();
  await closeDb();
  console.log('Importado:', report.join(', '));
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});

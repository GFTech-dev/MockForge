/**
 * Datas do banco: SQLite e Postgres gravam "AAAA-MM-DD HH:MM:SS" em UTC, sem fuso. `new Date()` leria esse texto
 * como hora local (no Brasil, 3 h adiantado); aqui ele é lido como UTC. Valores com fuso explícito passam direto.
 */
export function parseDbDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Data e hora do banco no fuso do navegador, em pt-BR; o texto original se não der para ler. */
export function formatDbDateTime(value?: string | null): string {
  const date = parseDbDate(value);
  return date ? date.toLocaleString('pt-BR') : value || '—';
}

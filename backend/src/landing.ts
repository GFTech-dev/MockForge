/**
 * Página de apresentação do MockForge na raiz do painel, só quando LANDING_PAGE=true.
 *
 * Quem sobe a própria instância continua indo direto ao login: desligada (o padrão), nada aqui é registrado e o
 * index.html sai exatamente como antes. Ligada, o backend serve o mesmo index.html com uma meta que o painel lê ao
 * abrir (sem chamada à API) e com título e Open Graph da página. Assim a mesma imagem Docker serve aos dois casos,
 * sem rebuild.
 */

/** LANDING_PAGE: "true" ou "1" ligam; qualquer outro valor (ou nenhum) deixa desligada. */
export function parseLandingPage(value: string | undefined): boolean {
  const v = (value ?? '').trim().toLowerCase();
  return v === 'true' || v === '1';
}

export const LANDING_TITLE = 'MockForge: mocks de API a partir de um JSON';
export const LANDING_DESCRIPTION =
  'Servidor de mocks de API com painel visual, código aberto e self-hosted. Cole um JSON de exemplo e a rota responde com dados realistas, inclusive CPF e CNPJ válidos.';

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * index.html com a landing ligada: meta `mockforge-landing`, título e descrição da página e Open Graph.
 * `publicUrl` (PUBLIC_URL) dá os endereços absolutos de og:url e og:image; sem ele, essas duas ficam de fora.
 */
export function landingHtml(indexHtml: string, publicUrl?: string): string {
  const base = publicUrl?.trim().replace(/\/$/, '');
  const metas = [
    '<meta name="mockforge-landing" content="on" />',
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="MockForge" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:title" content="${escapeAttr(LANDING_TITLE)}" />`,
    `<meta property="og:description" content="${escapeAttr(LANDING_DESCRIPTION)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`
  ];
  if (base) {
    metas.push(`<meta property="og:url" content="${escapeAttr(base)}/" />`);
    metas.push(`<meta property="og:image" content="${escapeAttr(base)}/og.png" />`);
    metas.push(`<link rel="canonical" href="${escapeAttr(base)}/" />`);
  }

  return indexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${LANDING_TITLE}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeAttr(LANDING_DESCRIPTION)}" />`)
    .replace(/<\/head>/i, `    ${metas.join('\n    ')}\n  </head>`);
}

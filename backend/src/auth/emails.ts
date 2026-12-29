import { createHash } from 'crypto';
import type { MailMessage } from '../mail';

/**
 * E-mails do cadastro: texto simples e um HTML sóbrio, sem imagem externa nem rastreamento. O link sempre começa
 * pelo endereço público configurado (PUBLIC_URL).
 *
 * O token vai no fragmento (#confirmar=..., #redefinir=...): o navegador não manda o fragmento ao servidor, então o
 * token não passa por log de requisição, de proxy nem pelo cabeçalho Referer. O painel lê o fragmento e manda o token
 * no corpo de um POST. (Os links antigos, com o token na query string, continuam abrindo a mesma tela.)
 */
/**
 * Chave de idempotência do e-mail de um link: sai do token, então identifica aquele link e nada mais (o token não
 * dá para recuperar a partir dela). Pedir o link de novo gera outro token e, com ele, outra chave.
 */
const linkKey = (kind: 'confirm' | 'reset', token: string) =>
  `mockforge-${kind}-${createHash('sha256').update(`mail:${kind}:${token}`).digest('hex')}`;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, paragraphs: string[], link: { label: string; url: string }, footer: string): string {
  const p = (text: string) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(text)}</p>`;
  return [
    '<!doctype html>',
    '<html lang="pt-BR"><body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">',
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;padding:24px">',
    `<h1 style="margin:0 0 16px;font-size:18px">${escapeHtml(title)}</h1>`,
    ...paragraphs.map(p),
    `<p style="margin:0 0 16px"><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:10px 16px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(link.label)}</a></p>`,
    `<p style="margin:0 0 16px;line-height:1.5;font-size:13px;color:#52525b">Se o botão não abrir, copie este endereço no navegador:<br>${escapeHtml(link.url)}</p>`,
    `<p style="margin:0;line-height:1.5;font-size:13px;color:#52525b">${escapeHtml(footer)}</p>`,
    '</div></body></html>'
  ].join('\n');
}

/** Sem nome nem outro texto vindo do pedido: quem pede o cadastro não escreve nada no e-mail que outra pessoa recebe. */
export function confirmationEmail(to: string, baseUrl: string, token: string): MailMessage {
  const url = `${baseUrl}/#confirmar=${encodeURIComponent(token)}`;
  const intro = 'Recebemos um pedido de cadastro no MockForge com este e-mail.';
  const action = 'Para criar a conta, abra o link abaixo e escolha o seu nome e a sua senha. Ele vale por 24 horas e só pode ser usado uma vez.';
  const footer = 'Se não foi você que pediu, ignore esta mensagem: nenhuma conta é criada sem a confirmação.';
  return {
    to,
    subject: 'Confirme o seu cadastro no MockForge',
    text: [intro, '', action, '', url, '', footer].join('\n'),
    html: layout('Confirme o seu cadastro', [intro, action], { label: 'Confirmar cadastro', url }, footer),
    idempotencyKey: linkKey('confirm', token)
  };
}

export function resetEmail(to: string, name: string, baseUrl: string, token: string): MailMessage {
  const url = `${baseUrl}/#redefinir=${encodeURIComponent(token)}`;
  const intro = `Olá, ${name}. Recebemos um pedido para redefinir a senha da sua conta no MockForge.`;
  const action = 'Use o link abaixo para escolher uma senha nova. Ele vale por 1 hora e só pode ser usado uma vez.';
  const footer = 'Se não foi você que pediu, ignore esta mensagem: a senha atual continua valendo.';
  return {
    to,
    subject: 'Redefinição de senha do MockForge',
    text: [intro, '', action, '', url, '', footer].join('\n'),
    html: layout('Redefinição de senha', [intro, action], { label: 'Escolher senha nova', url }, footer),
    idempotencyKey: linkKey('reset', token)
  };
}

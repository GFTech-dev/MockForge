import nodemailer from 'nodemailer';
import { randomUUID } from 'crypto';
import type { Db } from './db/database';
import { emailMaxPerHour } from './quotas';
import { notifierConfig, notifierSender } from './notifier';

/**
 * Envio de e-mail (confirmação de cadastro e redefinição de senha), configurado só por variáveis de ambiente. Há
 * dois caminhos:
 *
 * - Um serviço de envio compatível com a API do Notifier (veja notifier.ts): NOTIFIER_URL e NOTIFIER_KEY (segredo).
 *   Com as duas definidas é o caminho usado, e o SMTP abaixo é ignorado.
 * - SMTP direto, quando o serviço não está configurado: SMTP_HOST, SMTP_PORT (padrão 587), SMTP_USER, SMTP_PASSWORD
 *   (segredo), SMTP_FROM e SMTP_TLS. SMTP_TLS: "starttls" (padrão: a conexão só segue se o servidor aceitar
 *   STARTTLS), "ssl" (TLS desde o início; padrão na porta 465) ou "none" (sem TLS: só para um servidor falso local,
 *   em desenvolvimento e teste).
 *
 * Sem nenhum dos dois (sem SMTP_HOST ou sem remetente) não há envio, e o que depende de e-mail (cadastro por senha,
 * redefinição) fica desligado. O serviço configurado pela metade (só a URL, só a chave, endereço que não é https)
 * é erro de configuração: também não há envio, e o SMTP não entra no lugar em silêncio (veja mailConfigError).
 * O link de um e-mail nunca vai para o log.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /**
   * Chave estável do fato que gerou a mensagem (o link do e-mail), para o Idempotency-Key do serviço de envio: a
   * mesma mensagem entregue duas vezes sai uma só. O SMTP não usa.
   */
  idempotencyKey?: string;
}

export type MailSender = (message: MailMessage) => Promise<void>;

export interface SmtpConfig {
  host: string;
  port: number;
  user: string | null;
  password: string | null;
  from: string;
  tls: 'starttls' | 'ssl' | 'none';
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function smtpConfig(): SmtpConfig | null {
  const host = opt(process.env.SMTP_HOST);
  if (!host) return null;
  const port = Number(opt(process.env.SMTP_PORT) ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const user = opt(process.env.SMTP_USER);
  // Sem SMTP_FROM, o remetente é o próprio usuário da caixa (quando ele é um endereço).
  const from = opt(process.env.SMTP_FROM) ?? (user && user.includes('@') ? `MockForge <${user}>` : null);
  if (!from) return null;
  const mode = opt(process.env.SMTP_TLS)?.toLowerCase();
  const tls = mode === 'ssl' || mode === 'none' || mode === 'starttls' ? mode : port === 465 ? 'ssl' : 'starttls';
  return { host, port, user, password: opt(process.env.SMTP_PASSWORD), from, tls };
}

function smtpSender(cfg: SmtpConfig): MailSender {
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.tls === 'ssl',
    requireTLS: cfg.tls === 'starttls',
    ignoreTLS: cfg.tls === 'none',
    auth: cfg.user ? { user: cfg.user, pass: cfg.password ?? '' } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000
  });
  return async (message) => {
    await transport.sendMail({ from: cfg.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
  };
}

let testSender: MailSender | null = null;
let cached: { key: string; sender: MailSender } | null = null;

/** Testes: troca o envio por uma função (null devolve ao caminho das variáveis: serviço de envio ou SMTP). */
export function setMailSender(sender: MailSender | null) {
  testSender = sender;
}

/**
 * O que está errado na configuração do envio (hoje: o serviço de envio definido pela metade ou com endereço que não
 * serve); null quando não há erro. Com erro, nada é enviado.
 */
export function mailConfigError(): string | null {
  const notifier = notifierConfig();
  return notifier && 'error' in notifier ? notifier.error : null;
}

function currentSender(): MailSender | null {
  if (testSender) return testSender;
  const notifier = notifierConfig();
  if (notifier) return 'error' in notifier ? null : notifierSender(notifier);
  const cfg = smtpConfig();
  if (!cfg) return null;
  const key = JSON.stringify(cfg);
  if (!cached || cached.key !== key) cached = { key, sender: smtpSender(cfg) };
  return cached.sender;
}

/** Há como enviar e-mail agora? */
export const mailConfigured = () => currentSender() !== null;

const RECIPIENT_INTERVAL_MS = 60_000;
const HOUR_MS = 3_600_000;
const pending = new Set<Promise<void>>();

/** Testes: espera os envios em andamento (o envio não segura a resposta da rota). */
export const mailIdle = () => Promise.allSettled([...pending]);

/** A instância já enviou o teto de e-mails desta hora? As rotas conferem antes de olhar se o e-mail existe. */
export async function emailCapReached(db: Db, now = Date.now()): Promise<boolean> {
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM email_log WHERE sentAt > ?', [
    new Date(now - HOUR_MS).toISOString()
  ]))!;
  return count >= emailMaxPerHour();
}

export type Reservation = 'ok' | 'recipient-limit' | 'cap' | 'off';

/**
 * Reserva um envio dentro dos limites: um e-mail por minuto para o mesmo destinatário e o teto por hora da
 * instância. Só com 'ok' a rota cria o link e chama dispatchEmail; o registro entra no banco já na reserva.
 */
export async function reserveEmail(db: Db, to: string, kind: string, now = Date.now()): Promise<Reservation> {
  if (!currentSender()) return 'off';
  const recipient = to.toLowerCase();
  const recent = await db.get('SELECT id FROM email_log WHERE recipient = ? AND sentAt > ? LIMIT 1', [
    recipient, new Date(now - RECIPIENT_INTERVAL_MS).toISOString()
  ]);
  if (recent) return 'recipient-limit';
  if (await emailCapReached(db, now)) return 'cap';

  await db.run('DELETE FROM email_log WHERE sentAt < ?', [new Date(now - 24 * HOUR_MS).toISOString()]);
  await db.run('INSERT INTO email_log (id, recipient, kind, sentAt) VALUES (?, ?, ?, ?)', [
    randomUUID(), recipient, kind, new Date(now).toISOString()
  ]);
  return 'ok';
}

/**
 * Envia em segundo plano: o tempo de resposta da rota não revela se houve e-mail (e assim se a conta existe).
 * A falha vai para onError, que registra o erro sem o conteúdo da mensagem.
 */
export function dispatchEmail(message: MailMessage, onError: (err: unknown) => void) {
  const sender = currentSender();
  if (!sender) return;
  const job: Promise<void> = sender(message)
    .catch(onError)
    .finally(() => pending.delete(job));
  pending.add(job);
}

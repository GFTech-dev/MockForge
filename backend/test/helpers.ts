// Cada arquivo de teste roda em um processo separado (node --test). Sem TEST_DATABASE_URL: SQLite em memória.
// Com ela: o mesmo Postgres, num esquema novo por processo (o driver Postgres passa pelos mesmos testes).
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.MOCKFORGE_DB_SCHEMA = `teste_${process.pid}_${Date.now()}`;
} else {
  delete process.env.DATABASE_URL;
  process.env.DB_PATH = ':memory:';
}
process.env.ADMIN_PASSWORD = 'senha-de-teste-123';
process.env.ALLOWED_ORIGIN = 'https://painel.exemplo.com';
// Sem ADMIN_EMAIL nenhum administrador é criado no primeiro boot (não existe mais e-mail padrão). O teste que quer
// outro endereço, ou nenhum, define a variável (ou a deixa vazia) antes de importar este arquivo.
process.env.ADMIN_EMAIL ??= 'admin@exemplo.com';

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';

export const ADMIN = { email: 'admin@exemplo.com', password: 'senha-de-teste-123' };

export async function startApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

let loginCount = 0;

/**
 * Faz login e devolve o header Cookie da sessão. Cada chamada vem de um IP diferente, para os testes não
 * esbarrarem no limite de logins por IP (10/min).
 */
export async function login(app: FastifyInstance, email: string, password: string): Promise<string> {
  loginCount++;
  const remoteAddress = `10.99.${loginCount >> 8}.${loginCount & 255}`;
  const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email, password }, remoteAddress });
  if (res.statusCode !== 200) throw new Error(`login falhou (${res.statusCode}): ${res.body}`);
  const cookie = res.cookies.find((c) => c.name === 'mf_session');
  if (!cookie) throw new Error('login não devolveu o cookie de sessão');
  return `mf_session=${cookie.value}`;
}

export async function defaultWorkspaceId(app: FastifyInstance, cookie: string): Promise<string> {
  const res = await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie } });
  return res.json().workspaces[0].id;
}

export async function createEndpoint(app: FastifyInstance, cookie: string, data: Record<string, unknown>) {
  const res = await app.inject({ method: 'POST', url: '/_admin/endpoints', headers: { cookie }, payload: data });
  if (res.statusCode !== 201) throw new Error(`criação de endpoint falhou (${res.statusCode}): ${res.body}`);
  return res.json();
}

// ---------- Cadastro público ----------

import { mailIdle, setMailSender, type MailMessage } from '../src/mail';
import { getDb } from '../src/db/database';

/** E-mails que o app "enviou" neste processo (o envio de verdade é trocado por esta lista). */
export const caixa: MailMessage[] = [];

/** Liga o envio de e-mail falso (em memória). Sem isto, o app se comporta como uma instância sem SMTP. */
export function ligarEmailFalso() {
  setMailSender(async (message) => {
    caixa.push(message);
  });
}

/** O token do link (#confirmar= ou #redefinir=) do último e-mail enviado para o endereço. */
export async function tokenDoEmail(para: string, parametro: 'confirmar' | 'redefinir'): Promise<string> {
  await mailIdle();
  const mensagem = [...caixa].reverse().find((m) => m.to === para && m.text.includes(`#${parametro}=`));
  if (!mensagem) throw new Error(`nenhum e-mail com #${parametro}= para ${para}`);
  return new URLSearchParams(new URL(/https?:\/\/\S+/.exec(mensagem.text)![0]).hash.slice(1)).get(parametro)!;
}

let ipCount = 0;
/** Um IP público diferente a cada chamada, para os testes não esbarrarem nos limites por cliente. */
export const outroIp = () => `198.51.${(++ipCount >> 8) & 255}.${ipCount & 255}`;

/**
 * Libera o limite de um e-mail por minuto para o destinatário (como se o minuto tivesse passado), sem tirar os
 * envios da conta do teto por hora.
 */
export async function passarUmMinuto(para: string) {
  const db = await getDb();
  await db.run('UPDATE email_log SET sentAt = ? WHERE recipient = ?', [new Date(Date.now() - 120_000).toISOString(), para]);
}

/** Cadastro completo de uma conta comum: pedido, link do e-mail, nome e senha. Devolve o cookie da sessão. */
export async function cadastrar(app: FastifyInstance, email: string, password: string, name = 'Pessoa Teste'): Promise<string> {
  const pedido = await app.inject({ method: 'POST', url: '/_admin/auth/signup', payload: { email }, remoteAddress: outroIp() });
  if (pedido.statusCode !== 202) throw new Error(`cadastro falhou (${pedido.statusCode}): ${pedido.body}`);
  const token = await tokenDoEmail(email, 'confirmar');
  const confirmado = await app.inject({ method: 'POST', url: '/_admin/auth/confirm', payload: { token, name, password }, remoteAddress: outroIp() });
  if (confirmado.statusCode !== 201) throw new Error(`confirmação falhou (${confirmado.statusCode}): ${confirmado.body}`);
  return login(app, email, password);
}

export async function eu(app: FastifyInstance, cookie: string) {
  return (await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie } })).json();
}

process.env.SIGNUP_ENABLED = 'true';
process.env.PUBLIC_URL = 'https://mock.exemplo';

import { test, after, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import './helpers';
import { outroIp } from './helpers';
import { buildApp } from '../src/app';
import { dispatchEmail, mailConfigError, mailConfigured, mailIdle, setMailSender, type MailMessage } from '../src/mail';
import { notifierConfig } from '../src/notifier';
import { confirmationEmail, resetEmail } from '../src/auth/emails';
import { signupBlockedReason } from '../src/routes/accountRoutes';

// Envio por um serviço compatível com a API do Notifier. O serviço aqui é um servidor HTTP falso local, que guarda
// cada pedido e responde o que o teste mandar (por padrão, 202 como o de verdade). Nada sai da máquina.

const CHAVE = 'ntf_chave-de-teste-que-nao-pode-vazar';
const VARS = ['NOTIFIER_URL', 'NOTIFIER_KEY', 'NOTIFIER_TIMEOUT_SECONDS', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_TLS'] as const;

interface Pedido {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}
interface Resposta {
  status?: number;
  json?: unknown;
  headers?: Record<string, string>;
  /** Deixa o pedido sem resposta, para o tempo de quem chamou esgotar. */
  pendurar?: boolean;
}

const pedidos: Pedido[] = [];
let fila: Resposta[] = [];
const responder = (...r: Resposta[]) => {
  fila = r;
};
const servico = http.createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on('data', (c: Buffer) => partes.push(c));
  req.on('end', () => {
    pedidos.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: Buffer.concat(partes).toString('utf8') });
    const r = fila.shift() ?? {};
    if (r.pendurar) return;
    const status = r.status ?? 202;
    res.writeHead(status, { 'content-type': status === 202 ? 'application/json' : 'application/problem+json', ...r.headers });
    res.end(JSON.stringify(r.json ?? (status === 202 ? { id: '01a2c2fc-6614-7ffb-8df7-7555219cd197', estado: 'na_fila', repetida: false } : { title: 'erro', status })));
  });
});

let base = '';
let app: FastifyInstance;
/** Tudo o que o app escreveu no log. */
const log: string[] = [];

before(async () => {
  await new Promise<void>((ok) => servico.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(servico.address() as AddressInfo).port}`;
  setMailSender(null);
  for (const k of VARS) delete process.env[k];
  app = await buildApp({ logStream: { write: (line) => void log.push(line) } });
  await app.ready();
});
beforeEach(() => {
  for (const k of VARS) delete process.env[k];
  process.env.NOTIFIER_URL = base;
  process.env.NOTIFIER_KEY = CHAVE;
  pedidos.length = 0;
  log.length = 0;
  responder();
});
afterEach(async () => {
  await mailIdle();
  assert.ok(!log.join('\n').includes('ntf_'), 'a chave do serviço de envio foi parar no log');
});
after(async () => {
  for (const k of VARS) delete process.env[k];
  await app.close();
  servico.closeAllConnections();
  await new Promise<void>((ok) => servico.close(() => ok()));
});

let n = 0;
const endereco = () => `ntf-${Date.now()}-${++n}@exemplo.com`;
const mensagem = (to: string, token = `token-${++n}`) => confirmationEmail(to, 'https://mock.exemplo', token);
const semChave = (to: string): MailMessage => ({ to, subject: 'Aviso', text: 'Um aviso.', html: '<p>Um aviso.</p>' });
/** Envia como as rotas enviam (em segundo plano) e devolve a mensagem do erro, ou null quando o envio deu certo. */
async function enviar(m: MailMessage): Promise<string | null> {
  let erro: string | null = null;
  dispatchEmail(m, (err) => {
    erro = err instanceof Error ? err.message : String(err);
  });
  await mailIdle();
  return erro;
}

test('com URL e chave, o cadastro manda o e-mail pelo serviço: POST com a chave, a idempotência, o texto e o HTML', async () => {
  // O SMTP também está configurado (num endereço em que ninguém escuta): com o serviço ligado ele não é usado.
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_FROM: 'MockForge <contato@exemplo.com>', SMTP_TLS: 'none' });
  assert.equal(mailConfigured(), true);
  const cfg = (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
  assert.equal(cfg.signup, true);
  assert.equal(cfg.passwordReset, true);

  const email = endereco();
  const res = await app.inject({ method: 'POST', url: '/_admin/auth/signup', payload: { email }, remoteAddress: outroIp() });
  assert.equal(res.statusCode, 202, res.body);
  await mailIdle();

  assert.equal(pedidos.length, 1);
  const p = pedidos[0];
  assert.equal(p.method, 'POST');
  assert.equal(p.url, '/api/v1/mensagens');
  assert.equal(p.headers.authorization, `Bearer ${CHAVE}`);
  assert.match(String(p.headers['content-type']), /^application\/json/);
  assert.match(String(p.headers['idempotency-key']), /^mockforge-confirm-[0-9a-f]{64}$/);
  assert.equal(p.headers.from, undefined);
  assert.equal(p.headers['reply-to'], undefined);
  const corpo = JSON.parse(p.body);
  assert.deepEqual(Object.keys(corpo).sort(), ['assunto', 'html', 'para', 'texto'], 'nada de remetente nem de campo a mais');
  assert.deepEqual(corpo.para, [email]);
  assert.equal(corpo.assunto, 'Confirme o seu cadastro no MockForge');
  assert.match(corpo.texto, /https:\/\/mock\.exemplo\/#confirmar=\S+/);
  assert.ok(corpo.html.includes('https://mock.exemplo/#confirmar='));
  const token = new URLSearchParams(new URL(/https:\/\/mock\.exemplo\/#confirmar=\S+/.exec(corpo.texto)![0]).hash.slice(1)).get('confirmar')!;
  assert.ok(!String(p.headers['idempotency-key']).includes(token), 'o token do link não vai no cabeçalho');
  assert.ok(!log.join('\n').includes('envio falhou'), 'o SMTP configurado não foi tentado');

  // O link que saiu pelo serviço cria a conta.
  const confirmado = await app.inject({ method: 'POST', url: '/_admin/auth/confirm', payload: { token, name: 'Pelo Serviço', password: 'senha-servico-123' }, remoteAddress: outroIp() });
  assert.equal(confirmado.statusCode, 201, confirmado.body);
});

test('a chave de idempotência é a do link: igual para o mesmo token, outra para um link novo ou de outro tipo', async () => {
  const chave = async (m: MailMessage) => {
    assert.equal(await enviar(m), null);
    return String(pedidos.at(-1)!.headers['idempotency-key']);
  };
  const a = await chave(mensagem(endereco(), 'token-a'));
  assert.equal(await chave(mensagem(endereco(), 'token-a')), a);
  assert.notEqual(await chave(mensagem(endereco(), 'token-b')), a, 'pedir o link de novo gera token novo e chave nova');
  assert.notEqual(await chave(resetEmail(endereco(), 'Ana', 'https://mock.exemplo', 'token-a')), a);
});

test('mensagem sem chave de idempotência vai sem o cabeçalho; o endereço base pode ter barra no fim ou caminho', async () => {
  assert.equal(await enviar(semChave(endereco())), null);
  assert.equal(pedidos[0].headers['idempotency-key'], undefined);
  process.env.NOTIFIER_URL = `${base}/`;
  assert.equal(await enviar(mensagem(endereco())), null);
  assert.equal(pedidos.at(-1)!.url, '/api/v1/mensagens');
  process.env.NOTIFIER_URL = `${base}/base/`;
  assert.equal(await enviar(mensagem(endereco())), null);
  assert.equal(pedidos.at(-1)!.url, '/base/api/v1/mensagens');
});

test('sem NOTIFIER_URL e NOTIFIER_KEY o envio continua pelo SMTP', async () => {
  delete process.env.NOTIFIER_URL;
  delete process.env.NOTIFIER_KEY;
  assert.equal(mailConfigError(), null);
  assert.equal(mailConfigured(), false, 'sem o serviço e sem SMTP não há envio');
  // Um SMTP em que ninguém escuta: o erro de conexão prova que o caminho tentado foi o SMTP, e não o serviço.
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_FROM: 'MockForge <contato@exemplo.com>', SMTP_TLS: 'none' });
  assert.equal(mailConfigured(), true);
  const erro = await enviar(mensagem(endereco()));
  assert.match(erro ?? '', /ECONNREFUSED|connect/i);
  assert.equal(pedidos.length, 0);
});

test('429: falha sem tentar de novo, e o erro diz o limite e o prazo', async () => {
  responder({ status: 429, headers: { 'retry-after': '1800' }, json: { title: 'limite', status: 429, codigo: 'limite-aplicacao' } });
  const erro = await enviar(mensagem(endereco()));
  assert.match(erro ?? '', /limite de envios atingido \(limite-aplicacao\), tente de novo em 1800 s/);
  assert.equal(pedidos.length, 1);
});

for (const [status, codigo] of [[400, 'pedido-invalido'], [401, 'chave'], [409, 'idempotencia'], [413, 'grande-demais']] as const) {
  test(`${status}: falha sem tentar de novo`, async () => {
    responder({ status, json: { title: 'recusado', status, codigo } });
    assert.match((await enviar(mensagem(endereco()))) ?? '', new RegExp(`recusou o pedido: ${status} \\(${codigo}\\)`));
    assert.equal(pedidos.length, 1);
  });
}

test('5xx com chave de idempotência: uma nova tentativa imediata, com a mesma chave e o mesmo corpo', async () => {
  responder({ status: 503 });
  assert.equal(await enviar(mensagem(endereco())), null);
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[0].headers['idempotency-key'], pedidos[1].headers['idempotency-key']);
  assert.equal(pedidos[0].body, pedidos[1].body);
});

test('5xx duas vezes: falha depois de uma única nova tentativa', async () => {
  responder({ status: 500 }, { status: 502 });
  assert.match((await enviar(mensagem(endereco()))) ?? '', /respondeu 502/);
  assert.equal(pedidos.length, 2);
});

test('5xx sem chave de idempotência: não tenta de novo (o primeiro pedido pode ter sido aceito)', async () => {
  responder({ status: 503 });
  assert.match((await enviar(semChave(endereco()))) ?? '', /respondeu 503/);
  assert.equal(pedidos.length, 1);
});

test('serviço que não responde: desiste no tempo de NOTIFIER_TIMEOUT_SECONDS', async () => {
  process.env.NOTIFIER_TIMEOUT_SECONDS = '1';
  responder({ pendurar: true }, { pendurar: true });
  const inicio = Date.now();
  assert.match((await enviar(mensagem(endereco()))) ?? '', /não respondeu em 1 s/);
  assert.ok(Date.now() - inicio < 6000, 'não esperou além do tempo configurado (duas tentativas de 1 s)');
  assert.equal(pedidos.length, 2);
});

test('serviço fora do ar: falha com motivo claro', async () => {
  process.env.NOTIFIER_URL = 'http://127.0.0.1:1'; // ninguém escuta
  assert.match((await enviar(mensagem(endereco()))) ?? '', /não foi possível falar com o serviço de envio/);
});

test('falha do serviço numa rota: a resposta é a mesma, e o log não leva a chave, o endereço nem o conteúdo', async () => {
  responder({ status: 400, json: { title: 'recusado', status: 400, codigo: 'pedido-invalido', erros: ['para: endereço inválido'] } });
  const email = endereco();
  const res = await app.inject({ method: 'POST', url: '/_admin/auth/signup', payload: { email }, remoteAddress: outroIp() });
  assert.equal(res.statusCode, 202, 'a resposta não revela se o envio deu certo');
  await mailIdle();
  const tudo = log.join('\n');
  assert.match(tudo, /e-mail: envio falhou/);
  assert.match(tudo, /recusou o pedido: 400 \(pedido-invalido\)/);
  assert.ok(!tudo.includes(CHAVE));
  assert.ok(!tudo.includes(email));
  assert.ok(!tudo.includes('#confirmar='), 'o link nunca vai para o log');
  assert.ok(!tudo.includes('endereço inválido'), 'o corpo da resposta do serviço não é copiado para o log');
});

const METADE: [string, () => void, RegExp][] = [
  ['só a URL', () => delete process.env.NOTIFIER_KEY, /falta NOTIFIER_KEY/],
  ['só a chave', () => delete process.env.NOTIFIER_URL, /falta NOTIFIER_URL/],
  ['URL http que não é local', () => (process.env.NOTIFIER_URL = 'http://notifier.example.com'), /precisa ser https/],
  ['URL que não é endereço', () => (process.env.NOTIFIER_URL = 'notifier'), /não é um endereço válido/],
  ['URL com credenciais', () => (process.env.NOTIFIER_URL = 'https://usuario:senha@notifier.example.com'), /só o endereço base/],
  ['tempo inválido', () => (process.env.NOTIFIER_TIMEOUT_SECONDS = 'muito'), /NOTIFIER_TIMEOUT_SECONDS/]
];
for (const [nome, preparar, motivo] of METADE) {
  test(`configuração pela metade (${nome}): erro claro, cadastro e redefinição desligados, e o SMTP não entra no lugar`, async () => {
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_FROM: 'MockForge <contato@exemplo.com>', SMTP_TLS: 'none' });
    preparar();
    assert.match(mailConfigError() ?? '', motivo);
    assert.equal(mailConfigured(), false);
    assert.match(signupBlockedReason() ?? '', /a configuração do envio de e-mail está errada/);
    assert.match(signupBlockedReason() ?? '', motivo);
    assert.ok(!(signupBlockedReason() ?? '').includes(CHAVE));
    const cfg = (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
    assert.equal(cfg.signup, false);
    assert.equal(cfg.passwordReset, false);
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/signup', payload: { email: endereco() }, remoteAddress: outroIp() });
    assert.equal(res.statusCode, 403);
    assert.equal(await enviar(mensagem(endereco())), null, 'sem caminho de envio nada é tentado');
    assert.equal(pedidos.length, 0);
    assert.ok(!log.join('\n').includes('envio falhou'), 'o SMTP não foi tentado');
  });
}

test('configuração pela metade: a subida do servidor registra o erro, sem a chave', async () => {
  delete process.env.NOTIFIER_URL;
  const linhas: string[] = [];
  const outro = await buildApp({ logStream: { write: (line) => void linhas.push(line) } });
  try {
    const tudo = linhas.join('\n');
    assert.match(tudo, /Configuração do envio de e-mail errada, nenhum e-mail será enviado: NOTIFIER_KEY está definida, mas falta NOTIFIER_URL/);
    assert.match(tudo, /SIGNUP_ENABLED=true, mas o cadastro por e-mail e senha fica desligado: a configuração do envio de e-mail está errada/);
    assert.ok(!tudo.includes(CHAVE));
  } finally {
    await outro.close();
  }
});

test('https é aceito; http só em localhost e 127.0.0.1', () => {
  const com = (url: string) => {
    process.env.NOTIFIER_URL = url;
    const cfg = notifierConfig();
    return cfg !== null && !('error' in cfg);
  };
  assert.equal(com('https://notifier.example.com'), true);
  assert.equal(com('http://localhost:8080'), true);
  assert.equal(com('http://127.0.0.1:8080'), true);
  assert.equal(com('http://127.0.0.1.example.com'), false);
  assert.equal(com('http://localhost.example.com'), false);
  assert.equal(com('ftp://notifier.example.com'), false);
});

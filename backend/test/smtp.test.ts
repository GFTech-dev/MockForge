import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { login, outroIp, startApp } from './helpers';
import { mailConfigured, mailIdle, smtpConfig } from '../src/mail';

const VARS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_TLS'] as const;

function comSmtp<T>(env: Partial<Record<(typeof VARS)[number], string>>, fn: () => T): T {
  const salvo = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
  for (const k of VARS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const k of VARS) {
      if (salvo[k] === undefined) delete process.env[k];
      else process.env[k] = salvo[k];
    }
  }
}

test('SMTP: configuração só por variáveis; sem servidor ou sem remetente não há envio', () => {
  comSmtp({}, () => {
    assert.equal(smtpConfig(), null);
    assert.equal(mailConfigured(), false);
  });
  comSmtp({ SMTP_HOST: 'smtp.exemplo.com' }, () => assert.equal(smtpConfig(), null, 'sem remetente'));
  comSmtp({ SMTP_HOST: 'smtp.exemplo.com', SMTP_USER: 'contato@exemplo.com', SMTP_PASSWORD: 's' }, () => {
    assert.deepEqual(smtpConfig(), {
      host: 'smtp.exemplo.com', port: 587, user: 'contato@exemplo.com', password: 's', from: 'MockForge <contato@exemplo.com>', tls: 'starttls'
    });
  });
  comSmtp({ SMTP_HOST: 'smtp.exemplo.com', SMTP_PORT: '465', SMTP_FROM: 'Casa <contato@exemplo.com>' }, () => {
    const cfg = smtpConfig()!;
    assert.equal(cfg.tls, 'ssl');
    assert.equal(cfg.from, 'Casa <contato@exemplo.com>');
  });
  comSmtp({ SMTP_HOST: 'smtp.exemplo.com', SMTP_PORT: 'abc', SMTP_FROM: 'a@exemplo.com' }, () => assert.equal(smtpConfig(), null));
  comSmtp({ SMTP_HOST: 'localhost', SMTP_PORT: '1025', SMTP_FROM: 'a@exemplo.com', SMTP_TLS: 'none' }, () => assert.equal(smtpConfig()!.tls, 'none'));
});

// Envio de verdade, por SMTP, para um servidor falso (Mailpit) num contêiner. Sem TEST_SMTP_HOST o teste é pulado:
//   TEST_SMTP_HOST=<host do Mailpit> TEST_MAILPIT_API=http://<host>:8025 npm test
const smtpHost = process.env.TEST_SMTP_HOST;
const mailpit = process.env.TEST_MAILPIT_API;
let app: FastifyInstance | undefined;
after(async () => app?.close());

test('SMTP: cadastro de ponta a ponta com o e-mail saindo por SMTP', { skip: !smtpHost || !mailpit ? 'defina TEST_SMTP_HOST e TEST_MAILPIT_API' : false }, async () => {
  Object.assign(process.env, {
    SMTP_HOST: smtpHost, SMTP_PORT: '1025', SMTP_TLS: 'none', SMTP_FROM: 'MockForge <contato@exemplo.com>',
    SIGNUP_ENABLED: 'true', PUBLIC_URL: 'https://mock.exemplo'
  });
  app = await startApp();
  const email = `smtp-${Date.now()}@exemplo.com`;
  const pedido = await app.inject({ method: 'POST', url: '/_admin/auth/signup', payload: { email }, remoteAddress: outroIp() });
  assert.equal(pedido.statusCode, 202, pedido.body);
  await mailIdle();

  let recebida: any;
  for (let i = 0; i < 20 && !recebida; i++) {
    const lista = (await (await fetch(`${mailpit}/api/v1/messages`)).json()) as { messages: any[] };
    recebida = lista.messages.find((m) => m.To.some((t: any) => t.Address === email));
    if (!recebida) await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(recebida, 'o servidor SMTP recebeu a mensagem');
  const mensagem = (await (await fetch(`${mailpit}/api/v1/message/${recebida.ID}`)).json()) as any;
  assert.equal(mensagem.From.Address, 'contato@exemplo.com');
  assert.equal(mensagem.From.Name, 'MockForge');
  assert.equal(mensagem.Subject, 'Confirme o seu cadastro no MockForge');
  assert.ok(mensagem.HTML.includes('https://mock.exemplo/#confirmar='), 'tem a parte em HTML');
  const token = new URLSearchParams(new URL(/https:\/\/mock\.exemplo\/#confirmar=\S+/.exec(mensagem.Text)![0]).hash.slice(1)).get('confirmar')!;

  const confirmado = await app.inject({ method: 'POST', url: '/_admin/auth/confirm', payload: { token, name: 'Pelo SMTP', password: 'senha-smtp-123' }, remoteAddress: outroIp() });
  assert.equal(confirmado.statusCode, 201, confirmado.body);
  await login(app, email, 'senha-smtp-123');
});

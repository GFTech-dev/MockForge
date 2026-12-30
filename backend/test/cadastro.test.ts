process.env.SIGNUP_ENABLED = 'true';

import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import type { FastifyInstance } from 'fastify';
import { entrarPeloSso, motivoDe, papeis, sessaoDe } from './oidc';
import { ADMIN, cadastrar, caixa, eu, ligarEmailFalso, login, outroIp, passarUmMinuto, startApp, tokenDoEmail } from './helpers';
import { getDb } from '../src/db/database';
import { mailIdle, setMailSender } from '../src/mail';
import { hashToken } from '../src/auth/accounts';

// Instância aberta: cadastro por e-mail e senha, entrada de qualquer conta do SSO e vínculo entre os dois.
let app: FastifyInstance;
before(async () => {
  ligarEmailFalso();
  app = await startApp();
});
after(async () => app.close());

const post = (url: string, payload: unknown, extra: { cookie?: string; ip?: string; host?: string } = {}) =>
  app.inject({
    method: 'POST', url, payload: payload as object, remoteAddress: extra.ip ?? outroIp(),
    headers: { ...(extra.cookie ? { cookie: extra.cookie } : {}), ...(extra.host ? { host: extra.host } : {}) }
  });

const usuario = async (email: string) => (await getDb()).get('SELECT * FROM users WHERE email = ?', [email]);

test('configuração pública: cadastro e redefinição ligados com SMTP e PUBLIC_URL', async () => {
  const cfg = (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
  assert.deepEqual(cfg, { sso: { enabled: true, only: false, name: 'SSO' }, signup: true, passwordReset: true });
});

test('cadastro: o pedido não cria conta; o link do e-mail usa PUBLIC_URL e a conta nasce na confirmação', async () => {
  const pedido = await post('/_admin/auth/signup', { email: ' Ana@Exemplo.com ' }, { host: 'atacante.exemplo' });
  assert.equal(pedido.statusCode, 202);
  assert.equal(await usuario('ana@exemplo.com'), undefined, 'antes de confirmar não existe usuário');

  await mailIdle();
  const mensagem = caixa.find((m) => m.to === 'ana@exemplo.com')!;
  assert.ok(mensagem, 'o e-mail de confirmação foi enviado');
  const link = /https?:\/\/\S+/.exec(mensagem.text)![0];
  assert.ok(link.startsWith('https://mock.exemplo/#confirmar='), 'o link sai de PUBLIC_URL, não do cabeçalho Host');
  assert.equal(new URL(link).search, '', 'o token vai no fragmento, que o navegador não manda ao servidor');
  assert.ok(!mensagem.text.includes('atacante.exemplo') && !mensagem.html.includes('atacante.exemplo'));
  assert.ok(mensagem.html.includes('https://mock.exemplo/#confirmar='));
  assert.ok(!/<img|https?:\/\/(?!mock\.exemplo)/.test(mensagem.html), 'sem imagem nem endereço externo no HTML');

  const token = await tokenDoEmail('ana@exemplo.com', 'confirmar');
  // Só o hash do token fica no banco.
  const db = await getDb();
  assert.ok(await db.get('SELECT id FROM auth_tokens WHERE tokenHash = ?', [hashToken(token)]));
  assert.equal(await db.get('SELECT id FROM auth_tokens WHERE tokenHash = ?', [token]), undefined);

  // Senha curta: recusa sem gastar o link.
  const curta = await post('/_admin/auth/confirm', { token, name: 'Ana', password: '1234567' });
  assert.equal(curta.statusCode, 400);

  const ok = await post('/_admin/auth/confirm', { token, name: 'Ana Souza', password: 'senha-da-ana-1' });
  assert.equal(ok.statusCode, 201, ok.body);
  assert.equal(ok.cookies.find((c) => c.name === 'mf_session'), undefined, 'a confirmação não abre sessão');

  const conta = await usuario('ana@exemplo.com');
  assert.equal(conta.role, 'user');
  assert.equal(conta.emailVerified, 1);

  // Uso único.
  const deNovo = await post('/_admin/auth/confirm', { token, name: 'Outra', password: 'outra-senha-123' });
  assert.equal(deNovo.statusCode, 400);

  const cookie = await login(app, 'ana@exemplo.com', 'senha-da-ana-1');
  const me = await eu(app, cookie);
  assert.equal(me.user.name, 'Ana Souza');
  assert.equal(me.workspaces.length, 1, 'a conta nasce com o próprio workspace');
  assert.equal(me.workspaces[0].memberRole, 'owner');
  assert.equal(me.workspaces[0].mockBasePath, `/w/${me.workspaces[0].id}`);
});

test('cadastro: falha ao criar a conta não gasta o link (consumo e criação na mesma transação)', async () => {
  const email = 'falha@exemplo.com';
  await post('/_admin/auth/signup', { email });
  const token = await tokenDoEmail(email, 'confirmar');
  const db = await getDb();

  // Sem a tabela dos integrantes, a criação quebra no meio (o usuário já foi inserido, o workspace também).
  await db.exec('ALTER TABLE workspace_members RENAME TO workspace_members_fora');
  let falhou;
  try {
    falhou = await post('/_admin/auth/confirm', { token, name: 'Falha', password: 'senha-da-falha-1' });
  } finally {
    await db.exec('ALTER TABLE workspace_members_fora RENAME TO workspace_members');
  }
  assert.equal(falhou.statusCode, 500, falhou.body);
  assert.match(falhou.json().error, /link continua valendo/);
  assert.equal(await usuario(email), undefined, 'nada da conta ficou pela metade');
  const { usedAt } = (await db.get<{ usedAt: string | null }>('SELECT usedAt FROM auth_tokens WHERE tokenHash = ?', [hashToken(token)]))!;
  assert.equal(usedAt, null, 'o link não foi gasto');

  // O mesmo link cria a conta na tentativa seguinte.
  const ok = await post('/_admin/auth/confirm', { token, name: 'Falha', password: 'senha-da-falha-1' });
  assert.equal(ok.statusCode, 201, ok.body);
  await login(app, email, 'senha-da-falha-1');
});

test('conferência do link: diz se vale sem gastá-lo, não revela o e-mail e tem limite por cliente', async () => {
  const check = async (kind: string, token: string, ip?: string) => post('/_admin/auth/link/check', { kind, token }, { ip });
  const email = 'nina@exemplo.com';
  await post('/_admin/auth/signup', { email });
  const token = await tokenDoEmail(email, 'confirmar');

  // Vale, quantas vezes perguntar, e a resposta é só isso.
  for (let i = 0; i < 2; i++) {
    const res = await check('confirm', token);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { valid: true });
  }
  // Tipo trocado, token inventado e token malformado não valem.
  assert.deepEqual((await check('reset', token)).json(), { valid: false });
  assert.deepEqual((await check('confirm', 'x'.repeat(43))).json(), { valid: false });
  assert.equal((await check('confirm', 'curto')).statusCode, 400);
  assert.equal((await check('outro', token)).statusCode, 400);

  // Depois de conferido, o link ainda cria a conta; usado, deixa de valer.
  assert.equal((await post('/_admin/auth/confirm', { token, name: 'Nina', password: 'senha-da-nina-1' })).statusCode, 201);
  assert.deepEqual((await check('confirm', token)).json(), { valid: false });

  // Redefinição: vale enquanto não vence nem é usado.
  await passarUmMinuto(email);
  await post('/_admin/auth/forgot-password', { email });
  const reset = await tokenDoEmail(email, 'redefinir');
  assert.deepEqual((await check('reset', reset)).json(), { valid: true });
  const db = await getDb();
  await db.run('UPDATE auth_tokens SET expiresAt = ? WHERE tokenHash = ?', [new Date(Date.now() - 1000).toISOString(), hashToken(reset)]);
  assert.deepEqual((await check('reset', reset)).json(), { valid: false });

  // Link de cadastro cujo e-mail ganhou conta por outro caminho (SSO): a confirmação recusaria, a conferência avisa.
  await post('/_admin/auth/signup', { email: 'olga@exemplo.com' });
  const pendente = await tokenDoEmail('olga@exemplo.com', 'confirmar');
  await entrarPeloSso(app, { sub: 'sub-olga', email: 'olga@exemplo.com' });
  assert.deepEqual((await check('confirm', pendente)).json(), { valid: false });

  // Mesmo limite das rotas de conta que recebem o link (20 por hora por cliente).
  const ip = '203.0.113.77';
  const codigos: number[] = [];
  for (let i = 0; i < 22; i++) codigos.push((await check('confirm', 'y'.repeat(43), ip)).statusCode);
  assert.deepEqual(codigos, [...Array(20).fill(200), 429, 429]);
});

test('cadastro: a resposta não revela se o e-mail já tem conta, e nenhum e-mail sai para quem já tem', async () => {
  await cadastrar(app, 'existe@exemplo.com', 'senha-existente-1');
  await passarUmMinuto('existe@exemplo.com');
  const antes = caixa.length;
  const repetido = await post('/_admin/auth/signup', { email: 'existe@exemplo.com' });
  const novo = await post('/_admin/auth/signup', { email: 'inedito@exemplo.com' });
  await mailIdle();
  assert.equal(repetido.statusCode, novo.statusCode);
  assert.deepEqual(repetido.json(), novo.json());
  assert.deepEqual(caixa.slice(antes).map((m) => m.to), ['inedito@exemplo.com']);
  // A senha de quem já tem conta não muda com um novo pedido de cadastro.
  await login(app, 'existe@exemplo.com', 'senha-existente-1');
});

test('cadastro: link vencido não cria conta; reenvio é limitado a um por minuto e invalida o link anterior', async () => {
  const email = 'bia@exemplo.com';
  await post('/_admin/auth/signup', { email });
  const primeiro = await tokenDoEmail(email, 'confirmar');

  // Reenvio dentro do mesmo minuto: mesma resposta, nenhum e-mail novo, o link anterior continua valendo.
  const antes = caixa.length;
  const cedo = await post('/_admin/auth/signup', { email });
  await mailIdle();
  assert.equal(cedo.statusCode, 202);
  assert.equal(caixa.length, antes);

  await passarUmMinuto(email);
  await post('/_admin/auth/signup', { email });
  const segundo = await tokenDoEmail(email, 'confirmar');
  assert.notEqual(segundo, primeiro);
  const antigo = await post('/_admin/auth/confirm', { token: primeiro, name: 'Bia', password: 'senha-da-bia-1' });
  assert.equal(antigo.statusCode, 400, 'o link anterior deixa de valer');

  // Vencido (24 h): não cria.
  const db = await getDb();
  await db.run('UPDATE auth_tokens SET expiresAt = ? WHERE tokenHash = ?', [new Date(Date.now() - 1000).toISOString(), hashToken(segundo)]);
  const vencido = await post('/_admin/auth/confirm', { token: segundo, name: 'Bia', password: 'senha-da-bia-1' });
  assert.equal(vencido.statusCode, 400);
  assert.equal(await usuario(email), undefined);

  // Validade gravada: 24 h para o cadastro.
  await passarUmMinuto(email);
  await post('/_admin/auth/signup', { email });
  const terceiro = await tokenDoEmail(email, 'confirmar');
  const { expiresAt } = (await db.get<{ expiresAt: string }>('SELECT expiresAt FROM auth_tokens WHERE tokenHash = ?', [hashToken(terceiro)]))!;
  const horas = (Date.parse(expiresAt) - Date.now()) / 3_600_000;
  assert.ok(horas > 23.9 && horas <= 24, `validade de ${horas} h`);
});

test('cadastro: limite de pedidos por cliente', async () => {
  const ip = '203.0.113.50';
  const codigos: number[] = [];
  for (let i = 0; i < 7; i++) codigos.push((await post('/_admin/auth/signup', { email: `taxa${i}@exemplo.com` }, { ip })).statusCode);
  assert.deepEqual(codigos, [202, 202, 202, 202, 202, 429, 429]);
});

test('redefinição de senha: resposta igual para qualquer e-mail; link de 1 h e uso único; derruba as sessões', async () => {
  const email = 'caio@exemplo.com';
  const sessaoAntiga = await cadastrar(app, email, 'senha-antiga-1', 'Caio');
  await passarUmMinuto(email);

  const antes = caixa.length;
  const desconhecido = await post('/_admin/auth/forgot-password', { email: 'nao-existe@exemplo.com' });
  const conhecido = await post('/_admin/auth/forgot-password', { email });
  await mailIdle();
  assert.equal(desconhecido.statusCode, 202);
  assert.deepEqual(desconhecido.json(), conhecido.json());
  assert.deepEqual(caixa.slice(antes).map((m) => m.to), [email]);

  const token = await tokenDoEmail(email, 'redefinir');
  const db = await getDb();
  const { expiresAt } = (await db.get<{ expiresAt: string }>('SELECT expiresAt FROM auth_tokens WHERE tokenHash = ?', [hashToken(token)]))!;
  const minutos = (Date.parse(expiresAt) - Date.now()) / 60_000;
  assert.ok(minutos > 59 && minutos <= 60, `validade de ${minutos} min`);

  // O link de redefinição não serve para confirmar cadastro (tipos diferentes).
  assert.equal((await post('/_admin/auth/confirm', { token, name: 'X', password: 'senha-qualquer-1' })).statusCode, 400);

  const ok = await post('/_admin/auth/reset-password', { token, newPassword: 'senha-nova-123' });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie: sessaoAntiga } })).statusCode, 401, 'as sessões abertas caem');
  await login(app, email, 'senha-nova-123');
  const velha = await post('/_admin/auth/login', { email, password: 'senha-antiga-1' });
  assert.equal(velha.statusCode, 401);

  const deNovo = await post('/_admin/auth/reset-password', { token, newPassword: 'outra-senha-456' });
  assert.equal(deNovo.statusCode, 400, 'uso único');

  // Vencido.
  await passarUmMinuto(email);
  await post('/_admin/auth/forgot-password', { email });
  const outro = await tokenDoEmail(email, 'redefinir');
  await db.run('UPDATE auth_tokens SET expiresAt = ? WHERE tokenHash = ?', [new Date(Date.now() - 1000).toISOString(), hashToken(outro)]);
  assert.equal((await post('/_admin/auth/reset-password', { token: outro, newPassword: 'outra-senha-456' })).statusCode, 400);
  await login(app, email, 'senha-nova-123');
});

test('redefinição de senha: nunca vai para e-mail não confirmado nem para conta desativada', async () => {
  const db = await getDb();
  // Conta antiga com e-mail que ninguém comprovou controlar (como o antigo padrão admin@mockforge.com).
  await db.run('INSERT INTO users (id, name, email, password, role, emailVerified) VALUES (?, ?, ?, ?, ?, 0)', [
    randomUUID(), 'Antiga', 'antiga@exemplo.com', await bcrypt.hash('senha-antiga-9', 10), 'admin'
  ]);
  const desativada = randomUUID();
  await db.run('INSERT INTO users (id, name, email, password, role, emailVerified, disabledAt) VALUES (?, ?, ?, ?, ?, 1, ?)', [
    desativada, 'Fora', 'desativada@exemplo.com', await bcrypt.hash('senha-fora-9', 10), 'user', new Date().toISOString()
  ]);
  const antes = caixa.length;
  for (const email of ['antiga@exemplo.com', 'desativada@exemplo.com']) {
    assert.equal((await post('/_admin/auth/forgot-password', { email })).statusCode, 202);
  }
  await mailIdle();
  assert.equal(caixa.length, antes, 'nenhum link de redefinição saiu');
});

test('entrada pelo SSO sem conta: vira conta comum com workspace próprio, isolada das demais', async () => {
  const res = await entrarPeloSso(app, { sub: 'sub-davi', email: 'davi@exemplo.com', nome: 'Davi Lima' });
  assert.equal(motivoDe(res), null);
  const me = await eu(app, sessaoDe(res)!);
  assert.equal(me.user.role, 'user');
  assert.equal(me.user.emailVerified, 1);
  assert.equal(me.user.hasPassword, 0);
  assert.equal(me.workspaces.length, 1);
  assert.equal(me.workspaces[0].memberRole, 'owner');
  assert.equal(me.workspaces[0].mockBasePath, `/w/${me.workspaces[0].id}`);

  // Não enxerga o workspace do administrador nem a lista de usuários.
  const admin = await login(app, ADMIN.email, ADMIN.password);
  const wsAdmin = (await eu(app, admin)).workspaces[0].id;
  assert.notEqual(me.workspaces[0].id, wsAdmin);
  const cookie = sessaoDe(res)!;
  assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints?workspaceId=${wsAdmin}`, headers: { cookie } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie } })).statusCode, 403);

  // Entrar de novo cai na mesma conta (pelo sub), sem criar outra.
  const denovo = await entrarPeloSso(app, { sub: 'sub-davi', email: 'davi@exemplo.com' });
  assert.equal((await eu(app, sessaoDe(denovo)!)).user.id, me.user.id);

  // E-mail não verificado no SSO não entra nem cria conta.
  const semVerificar = await entrarPeloSso(app, { sub: 'sub-eva', email: 'eva@exemplo.com', verificado: false });
  assert.equal(motivoDe(semVerificar), 'email-nao-verificado');
  assert.equal(await usuario('eva@exemplo.com'), undefined);

  // Papel "admin" em outro projeto não cria administrador.
  const falso = await entrarPeloSso(app, { sub: 'sub-falso', email: 'falso@exemplo.com', claims: papeis(['admin'], '999') });
  assert.equal((await eu(app, sessaoDe(falso)!)).user.role, 'user');
});

test('tomada de conta: quem pede o cadastro com o e-mail de outra pessoa não define nada da conta dela', async () => {
  const email = 'vitima@exemplo.com';
  // O atacante pede o cadastro com o e-mail da vítima. Ele não recebe o link (vai para a caixa da vítima).
  assert.equal((await post('/_admin/auth/signup', { email })).statusCode, 202);
  const linkPendente = await tokenDoEmail(email, 'confirmar');
  assert.equal(await usuario(email), undefined, 'o pedido não cria conta nem guarda senha');

  // A vítima chega pelo SSO: ganha a conta dela, sem senha nenhuma.
  const res = await entrarPeloSso(app, { sub: 'sub-vitima', email });
  assert.equal(motivoDe(res), null);
  const conta = await usuario(email);
  assert.equal(conta.password, '');
  assert.equal(conta.ssoSub, 'sub-vitima');

  // O link pendente morreu: não serve para pôr senha na conta que agora existe.
  const tarde = await post('/_admin/auth/confirm', { token: linkPendente, name: 'Atacante', password: 'senha-do-atacante' });
  assert.equal(tarde.statusCode, 400);
  assert.equal((await usuario(email)).password, '');
  assert.equal((await post('/_admin/auth/login', { email, password: 'senha-do-atacante' })).statusCode, 401);
});

test('vínculo com o SSO: explícito, a partir da conta logada, e depois entra pelos dois caminhos', async () => {
  const email = 'fabio@exemplo.com';
  const cookie = await cadastrar(app, email, 'senha-do-fabio-1', 'Fabio');
  const id = (await eu(app, cookie)).user.id;
  assert.equal((await eu(app, cookie)).user.ssoLinked, 0);

  // Sem sessão não começa.
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/sso/link/start' })).statusCode, 401);

  // O e-mail do SSO pode ser outro: o vínculo é pela conta logada, não pelo e-mail.
  const volta = await entrarPeloSso(app, { sub: 'sub-fabio', email: 'fabio.sso@exemplo.com' }, { vincular: cookie });
  assert.equal(volta.headers.location, 'https://mock.exemplo/?sso_vinculo=ok');
  assert.equal(sessaoDe(volta), null, 'o vínculo não troca a sessão');
  assert.equal((await eu(app, cookie)).user.ssoLinked, 1);
  assert.equal(await usuario('fabio.sso@exemplo.com'), undefined, 'o vínculo não cria outra conta');

  // Entra pelo SSO na mesma conta, e a senha continua valendo.
  const peloSso = await entrarPeloSso(app, { sub: 'sub-fabio', email: 'fabio.sso@exemplo.com' });
  assert.equal((await eu(app, sessaoDe(peloSso)!)).user.id, id);
  await login(app, email, 'senha-do-fabio-1');

  // O mesmo usuário do SSO não pode ser vinculado a uma segunda conta.
  const outra = await cadastrar(app, 'gabi@exemplo.com', 'senha-da-gabi-1', 'Gabi');
  const repetido = await entrarPeloSso(app, { sub: 'sub-fabio', email: 'fabio.sso@exemplo.com' }, { vincular: outra });
  assert.equal(repetido.headers.location, 'https://mock.exemplo/?sso_vinculo=ja-vinculado');
  assert.equal((await eu(app, outra)).user.ssoLinked, 0);

  // E-mail não verificado no SSO: não vincula.
  const semVerificar = await entrarPeloSso(app, { sub: 'sub-gabi', email: 'gabi@exemplo.com', verificado: false }, { vincular: outra });
  assert.equal(semVerificar.headers.location, 'https://mock.exemplo/?sso_vinculo=email-nao-verificado');
  assert.equal((await eu(app, outra)).user.ssoLinked, 0);
});

test('vínculo com o SSO: o fluxo começado numa sessão que foi encerrada no meio do caminho não vincula', async () => {
  const cookie = await cadastrar(app, 'hugo@exemplo.com', 'senha-do-hugo-1', 'Hugo');
  // A pessoa sai do painel (ou troca a senha) depois de ir ao SSO e antes de voltar: o estado guardado não vale mais.
  const volta = await entrarPeloSso(app, { sub: 'sub-hugo', email: 'hugo@exemplo.com' }, {
    vincular: cookie,
    antesDeVoltar: () => app.inject({ method: 'POST', url: '/_admin/auth/logout', headers: { cookie } })
  });
  assert.equal(volta.headers.location, 'https://mock.exemplo/?sso_vinculo=sessao');
  assert.equal((await usuario('hugo@exemplo.com')).ssoSub, null);
});

test('desvínculo do SSO: só com a senha atual, e nunca deixa a conta sem forma de entrar', async () => {
  const email = 'iris@exemplo.com';
  const cookie = await cadastrar(app, email, 'senha-da-iris-1', 'Iris');
  await entrarPeloSso(app, { sub: 'sub-iris', email: 'iris.sso@exemplo.com' }, { vincular: cookie });
  assert.equal((await eu(app, cookie)).user.ssoLinked, 1);

  assert.equal((await post('/_admin/auth/sso/unlink', { currentPassword: 'x' })).statusCode, 401, 'sem sessão');
  const errada = await post('/_admin/auth/sso/unlink', { currentPassword: 'senha-errada-1' }, { cookie });
  assert.equal(errada.statusCode, 400);
  assert.equal((await eu(app, cookie)).user.ssoLinked, 1);

  // Só SSO na instância: sem o vínculo não haveria como entrar.
  process.env.SSO_ONLY = 'true';
  try {
    assert.equal((await post('/_admin/auth/sso/unlink', { currentPassword: 'senha-da-iris-1' }, { cookie })).statusCode, 400);
  } finally {
    delete process.env.SSO_ONLY;
  }
  assert.equal((await eu(app, cookie)).user.ssoLinked, 1);

  const ok = await post('/_admin/auth/sso/unlink', { currentPassword: 'senha-da-iris-1' }, { cookie });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal((await eu(app, cookie)).user.ssoLinked, 0);
  await login(app, email, 'senha-da-iris-1');
  // O usuário do SSO que estava vinculado não entra mais nesta conta (vira uma conta nova, a dele).
  const depois = await entrarPeloSso(app, { sub: 'sub-iris', email: 'iris.sso@exemplo.com' });
  assert.notEqual((await eu(app, sessaoDe(depois)!)).user.id, (await eu(app, cookie)).user.id);

  // Conta criada pelo SSO (sem senha): não desvincula, com qualquer coisa no lugar da senha.
  const soSso = await entrarPeloSso(app, { sub: 'sub-jota', email: 'jota@exemplo.com' });
  const semSenha = await post('/_admin/auth/sso/unlink', { currentPassword: 'qualquer-coisa' }, { cookie: sessaoDe(soSso)! });
  assert.equal(semSenha.statusCode, 400);
  assert.equal((await usuario('jota@exemplo.com')).ssoSub, 'sub-jota');
  // Trocar a senha também exige a atual: a conta sem senha não ganha uma por aqui.
  const troca = await post('/_admin/auth/change-password', { currentPassword: '', newPassword: 'nova-senha-123' }, { cookie: sessaoDe(soSso)! });
  assert.equal(troca.statusCode, 400);
  assert.equal((await usuario('jota@exemplo.com')).password, '');
});

test('desvínculo do SSO: administrador pelo papel do SSO não se desvincula para guardar o perfil', async () => {
  const email = 'lia@exemplo.com';
  const cookie = await cadastrar(app, email, 'senha-da-lia-1', 'Lia');
  const volta = await entrarPeloSso(app, { sub: 'sub-lia', email, claims: papeis(['admin']) }, { vincular: cookie });
  assert.equal(volta.headers.location, 'https://mock.exemplo/?sso_vinculo=ok');
  assert.equal((await eu(app, cookie)).user.role, 'admin');
  const res = await post('/_admin/auth/sso/unlink', { currentPassword: 'senha-da-lia-1' }, { cookie });
  assert.equal(res.statusCode, 400);
  assert.equal((await usuario(email)).ssoSub, 'sub-lia');
});

test('teto de e-mails por hora: com o teto atingido, as rotas respondem 503 antes de olhar o e-mail', async () => {
  const db = await getDb();
  const { count } = (await db.get<{ count: number }>('SELECT COUNT(*) as count FROM email_log'))!;
  process.env.EMAIL_MAX_PER_HOUR = String(count);
  try {
    const antes = caixa.length;
    const novo = await post('/_admin/auth/signup', { email: 'teto@exemplo.com' });
    const existente = await post('/_admin/auth/signup', { email: 'existe@exemplo.com' });
    const esqueci = await post('/_admin/auth/forgot-password', { email: 'existe@exemplo.com' });
    await mailIdle();
    assert.deepEqual([novo.statusCode, existente.statusCode, esqueci.statusCode], [503, 503, 503]);
    assert.equal(caixa.length, antes);
  } finally {
    delete process.env.EMAIL_MAX_PER_HOUR;
  }
});

test('sem SMTP: cadastro e redefinição desligados, com mensagem clara, e nenhuma conta criada', async () => {
  setMailSender(null); // como uma instância sem SMTP_HOST
  try {
    const cfg = (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
    assert.equal(cfg.signup, false);
    assert.equal(cfg.passwordReset, false);
    const res = await post('/_admin/auth/signup', { email: 'sem-smtp@exemplo.com' });
    assert.equal(res.statusCode, 403);
    assert.match(res.json().error, /desligado/);
    assert.equal((await post('/_admin/auth/forgot-password', { email: 'existe@exemplo.com' })).statusCode, 403);
    assert.equal(await usuario('sem-smtp@exemplo.com'), undefined);
  } finally {
    ligarEmailFalso();
  }
});

test('SIGNUP_ENABLED desligada (o padrão): sem cadastro por e-mail e sem conta nova pelo SSO', async () => {
  // Um link pedido enquanto o cadastro estava ligado deixa de criar conta quando ele é desligado.
  await post('/_admin/auth/signup', { email: 'pendente@exemplo.com' });
  const pendente = await tokenDoEmail('pendente@exemplo.com', 'confirmar');
  delete process.env.SIGNUP_ENABLED;
  try {
    const cfg = (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
    assert.equal(cfg.signup, false);
    assert.equal((await post('/_admin/auth/signup', { email: 'fechado@exemplo.com' })).statusCode, 403);
    assert.equal((await post('/_admin/auth/confirm', { token: pendente, name: 'P', password: 'senha-pendente-1' })).statusCode, 403);
    const res = await entrarPeloSso(app, { sub: 'sub-fechado', email: 'fechado@exemplo.com' });
    assert.equal(motivoDe(res), 'sem-conta');
    assert.equal(await usuario('fechado@exemplo.com'), undefined);
    assert.equal(await usuario('pendente@exemplo.com'), undefined);
  } finally {
    process.env.SIGNUP_ENABLED = 'true';
  }
});

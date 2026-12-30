import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { EMISSOR_FORA_DO_AR, entrarPeloSso, motivoDe, papeis, sessaoDe } from './oidc';
import { ADMIN, eu, login, startApp } from './helpers';
import { getDb } from '../src/db/database';
import { providerUnreachable, rolesOf } from '../src/auth/sso';

// Instância fechada (SIGNUP_ENABLED ausente): só entra quem já tem conta. O cadastro aberto está em cadastro.test.ts.
const appPromise = startApp();
after(async () => (await appPromise).close());

async function criarUsuario(email: string, password = 'senha-comum-1') {
  const app = await appPromise;
  const admin = await login(app, ADMIN.email, ADMIN.password);
  const res = await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: admin }, payload: { name: 'Pessoa', email, password } });
  assert.equal(res.statusCode, 201, res.body);
  return res.json().id as string;
}

test('SSO: URL do provedor com PKCE e retorno no endereço público', async () => {
  const app = await appPromise;
  assert.deepEqual((await app.inject({ method: 'GET', url: '/_admin/auth/sso' })).json(), { enabled: true, only: false, name: 'SSO' });
  const res = await app.inject({ method: 'GET', url: '/_admin/auth/sso/start' });
  const to = new URL(res.headers.location as string);
  assert.equal(to.origin + to.pathname, 'https://sso.exemplo/oauth/v2/authorize');
  assert.equal(to.searchParams.get('redirect_uri'), 'https://mock.exemplo/_admin/auth/sso/callback');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.match(to.searchParams.get('scope')!, /urn:zitadel:iam:org:project:id:123:aud/);
  assert.equal(to.searchParams.has('prompt'), false);

  // "Entrar com outra conta" (depois de voltar sem permissão): o provedor pergunta qual conta usar.
  const outra = await app.inject({ method: 'GET', url: '/_admin/auth/sso/start?conta=outra' });
  assert.equal(new URL(outra.headers.location as string).searchParams.get('prompt'), 'select_account');
});

test('SSO: entra quem tem conta com o mesmo e-mail confirmado, e a conta fica vinculada pelo sub', async () => {
  const app = await appPromise;
  const id = await criarUsuario('maria@exemplo.com');
  const res = await entrarPeloSso(app, { sub: 'sub-maria', email: 'MARIA@exemplo.com' });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.location, 'https://mock.exemplo/');
  assert.equal((await eu(app, sessaoDe(res)!)).user.id, id);
  assert.equal((await eu(app, sessaoDe(res)!)).user.ssoLinked, 1);

  // Da segunda vez casa pelo sub, mesmo que o e-mail tenha mudado no SSO; a conta local não muda de e-mail.
  const depois = await entrarPeloSso(app, { sub: 'sub-maria', email: 'maria.nova@exemplo.com' });
  const me = await eu(app, sessaoDe(depois)!);
  assert.equal(me.user.id, id);
  assert.equal(me.user.email, 'maria@exemplo.com');

  // Outro usuário do SSO que passe a ter o e-mail da conta já vinculada não entra nela.
  const intruso = await entrarPeloSso(app, { sub: 'sub-intruso', email: 'maria@exemplo.com' });
  assert.equal(motivoDe(intruso), 'outra-conta');
  assert.equal(sessaoDe(intruso), null);
});

test('SSO: recusa sem conta, e-mail não verificado no SSO, state trocado e assinatura de outra chave', async () => {
  const app = await appPromise;
  await criarUsuario('joao@exemplo.com');
  const semConta = await entrarPeloSso(app, { sub: 'sub-ninguem', email: 'ninguem@exemplo.com' });
  assert.equal(semConta.headers.location, 'https://mock.exemplo/?erro=sem-conta');
  assert.equal(sessaoDe(semConta), null);
  const db = await getDb();
  assert.equal(await db.get('SELECT id FROM users WHERE email = ?', ['ninguem@exemplo.com']), undefined, 'cadastro desligado: nenhuma conta é criada');

  const naoVerificado = await entrarPeloSso(app, { sub: 'sub-joao', email: 'joao@exemplo.com', verificado: false });
  assert.equal(motivoDe(naoVerificado), 'email-nao-verificado');
  assert.equal(sessaoDe(naoVerificado), null);
  const state = await entrarPeloSso(app, { sub: 'sub-joao', email: 'joao@exemplo.com' }, { mexerNoState: true });
  assert.equal(motivoDe(state), 'sso');
  const assinatura = await entrarPeloSso(app, { sub: 'sub-joao', email: 'joao@exemplo.com' }, { assinarComOutraChave: true });
  assert.equal(motivoDe(assinatura), 'sso');
  assert.equal(sessaoDe(assinatura), null);
  const { ssoSub } = (await db.get<{ ssoSub: string | null }>('SELECT ssoSub FROM users WHERE email = ?', ['joao@exemplo.com']))!;
  assert.equal(ssoSub, null, 'nenhuma das tentativas recusadas vinculou a conta');
});

test('SSO: pedido vencido e provedor fora do ar voltam com o motivo certo', async () => {
  const app = await appPromise;
  await criarUsuario('ana@exemplo.com');
  const pessoa = { sub: 'sub-ana', email: 'ana@exemplo.com' };

  // Sem o cookie de estado: a pessoa demorou na tela do SSO e o pedido venceu.
  const vencido = await entrarPeloSso(app, pessoa, { semCookie: true });
  assert.equal(motivoDe(vencido), 'sso-expirado');
  assert.equal(sessaoDe(vencido), null);

  // O provedor some no meio da volta (erro de rede na troca do código).
  const caiu = await entrarPeloSso(app, pessoa, { tokenForaDoAr: true });
  assert.equal(motivoDe(caiu), 'sso-indisponivel');
  assert.equal(sessaoDe(caiu), null);

  // O provedor não responde na ida: volta para a tela, em vez de um erro.
  const emissor = process.env.SSO_ISSUER;
  process.env.SSO_ISSUER = EMISSOR_FORA_DO_AR;
  try {
    const ida = await app.inject({ method: 'GET', url: '/_admin/auth/sso/start' });
    assert.equal(ida.statusCode, 302);
    assert.equal(ida.headers.location, 'https://mock.exemplo/?erro=sso-indisponivel');
  } finally {
    process.env.SSO_ISSUER = emissor;
  }
});

test('SSO: o nome do provedor nos botões vem de SSO_NAME (padrão neutro "SSO")', async () => {
  const app = await appPromise;
  const nome = async () => (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json().sso.name;
  assert.equal(await nome(), 'SSO');
  process.env.SSO_NAME = '  Acme Login  ';
  try {
    assert.equal(await nome(), 'Acme Login');
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/sso' })).json().name, 'Acme Login');
  } finally {
    delete process.env.SSO_NAME;
  }
  assert.equal(await nome(), 'SSO');
});

test('SUPPORT_EMAIL: o e-mail de suporte só vai para a tela quando definido e válido', async () => {
  const app = await appPromise;
  const config = async () => (await app.inject({ method: 'GET', url: '/_admin/auth/config' })).json();
  delete process.env.SUPPORT_EMAIL;
  assert.equal('supportEmail' in (await config()), false, 'sem a variável a resposta é a de sempre');
  try {
    process.env.SUPPORT_EMAIL = '  suporte@exemplo.com  ';
    assert.equal((await config()).supportEmail, 'suporte@exemplo.com');
    for (const invalido of ['', '   ', 'suporte', 'suporte@exemplo', 'a b@exemplo.com', 'x@exemplo.com?subject=oi', '<a>@exemplo.com', 'javascript:alert(1)@x.com']) {
      process.env.SUPPORT_EMAIL = invalido;
      assert.equal('supportEmail' in (await config()), false, invalido);
    }
  } finally {
    delete process.env.SUPPORT_EMAIL;
  }
});

test('SSO: só falha de rede ou de tempo conta como provedor fora do ar', () => {
  assert.equal(providerUnreachable(new TypeError('fetch failed')), true);
  assert.equal(providerUnreachable(Object.assign(new Error('demorou'), { name: 'TimeoutError' })), true);
  assert.equal(providerUnreachable(new Error('sso: /oauth/v2/token 400')), false);
  assert.equal(providerUnreachable(new Error('sso: assinatura inválida')), false);
  assert.equal(providerUnreachable('texto'), false);
});

test('SSO: tomada de conta: a conta local com e-mail NÃO confirmado não é assumida pela entrada do SSO', async () => {
  const app = await appPromise;
  const db = await getDb();
  // Pré-cadastro de terceiro: alguém pôs uma senha numa conta com o e-mail da vítima, que nunca foi confirmado.
  const id = randomUUID();
  await db.run('INSERT INTO users (id, name, email, password, role, emailVerified) VALUES (?, ?, ?, ?, ?, 0)', [
    id, 'Atacante', 'vitima@exemplo.com', await bcrypt.hash('senha-do-atacante', 10), 'user'
  ]);

  const res = await entrarPeloSso(app, { sub: 'sub-vitima', email: 'vitima@exemplo.com' });
  assert.equal(motivoDe(res), 'conta-nao-confirmada');
  assert.equal(sessaoDe(res), null, 'a vítima não cai dentro da conta que o atacante controla');
  const conta = (await db.get<{ ssoSub: string | null }>('SELECT ssoSub FROM users WHERE id = ?', [id]))!;
  assert.equal(conta.ssoSub, null, 'a conta não confirmada não ficou vinculada ao SSO da vítima');
  // E a redefinição por e-mail também não vale para o e-mail não confirmado (veja cadastro.test.ts).
});

test('SSO: papéis só do projeto configurado (a claim genérica e a de outro projeto não contam)', async () => {
  assert.deepEqual([...rolesOf(papeis(['admin', 'usuario']), '123')], ['admin', 'usuario']);
  assert.deepEqual([...rolesOf(papeis(['admin'], '999'), '123')], []);
  assert.deepEqual([...rolesOf({ 'urn:zitadel:iam:org:project:roles': { admin: {} }, role: 'admin', roles: ['admin'] }, '123')], []);
  assert.deepEqual([...rolesOf(papeis(['admin']), null)], [], 'sem projeto configurado, nenhum papel');

  const app = await appPromise;
  await criarUsuario('papel@exemplo.com');
  const pessoa = { sub: 'sub-papel', email: 'papel@exemplo.com' };
  process.env.SSO_REQUIRED_ROLE = 'usuario';
  try {
    assert.equal(motivoDe(await entrarPeloSso(app, pessoa)), 'sem-permissao');
    assert.equal(motivoDe(await entrarPeloSso(app, { ...pessoa, claims: papeis(['usuario'], '999') })), 'sem-permissao');
    assert.equal(motivoDe(await entrarPeloSso(app, { ...pessoa, claims: { 'urn:zitadel:iam:org:project:roles': { usuario: {} } } })), 'sem-permissao');
    assert.equal(motivoDe(await entrarPeloSso(app, { ...pessoa, claims: papeis(['usuario']) })), null);
    // O papel também vale quando vem só no userinfo.
    assert.equal(motivoDe(await entrarPeloSso(app, { ...pessoa, info: papeis(['usuario']) })), null);
  } finally {
    delete process.env.SSO_REQUIRED_ROLE;
  }
});

test('SSO: administrador só pelo papel do projeto; perder o papel tira o perfil na entrada seguinte', async () => {
  const app = await appPromise;
  await criarUsuario('chefe@exemplo.com');
  const pessoa = { sub: 'sub-chefe', email: 'chefe@exemplo.com' };

  // Papel "admin" em outro projeto do mesmo SSO, ou na claim genérica: continua usuário comum.
  const outroProjeto = await entrarPeloSso(app, { ...pessoa, claims: { ...papeis(['admin'], '999'), 'urn:zitadel:iam:org:project:roles': { admin: {} }, roles: ['admin'] } });
  assert.equal((await eu(app, sessaoDe(outroProjeto)!)).user.role, 'user');
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: sessaoDe(outroProjeto)! } })).statusCode, 403);

  const comPapel = await entrarPeloSso(app, { ...pessoa, claims: papeis(['admin']) });
  assert.equal((await eu(app, sessaoDe(comPapel)!)).user.role, 'admin');
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: sessaoDe(comPapel)! } })).statusCode, 200);

  const semPapel = await entrarPeloSso(app, pessoa);
  assert.equal((await eu(app, sessaoDe(semPapel)!)).user.role, 'user');
  // A sessão antiga, aberta quando ainda era administrador, também deixa de ser: o perfil vem do banco.
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: sessaoDe(comPapel)! } })).statusCode, 403);
});

test('SSO: com o cadastro desligado, quem tem o papel de administrador do projeto ganha conta; os demais não', async () => {
  const app = await appPromise;
  const res = await entrarPeloSso(app, { sub: 'sub-dona', email: 'dona@exemplo.com', nome: 'Dona da Casa', claims: papeis(['admin']) });
  assert.equal(motivoDe(res), null);
  const me = await eu(app, sessaoDe(res)!);
  assert.equal(me.user.role, 'admin');
  assert.equal(me.user.name, 'Dona da Casa');
  assert.equal(me.user.hasPassword, 0, 'conta criada pelo SSO não tem senha');
  assert.equal(me.workspaces.length, 1);
  assert.equal(me.workspaces[0].memberRole, 'owner');
  // Sem senha, o login por senha não entra nela (nem com senha vazia).
  const semSenha = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'dona@exemplo.com', password: 'qualquer-coisa' } });
  assert.equal(semSenha.statusCode, 401);
});

test('SSO: conta desativada não entra', async () => {
  const app = await appPromise;
  const id = await criarUsuario('fora@exemplo.com');
  const admin = await login(app, ADMIN.email, ADMIN.password);
  const off = await app.inject({ method: 'PUT', url: `/_admin/users/${id}/status`, headers: { cookie: admin }, payload: { disabled: true } });
  assert.equal(off.statusCode, 200, off.body);
  const res = await entrarPeloSso(app, { sub: 'sub-fora', email: 'fora@exemplo.com' });
  assert.equal(motivoDe(res), 'conta-desativada');
  assert.equal(sessaoDe(res), null);
  // E a tentativa não deixa o SSO vinculado à conta desativada.
  const conta = await (await getDb()).get<{ ssoSub: string | null }>('SELECT ssoSub FROM users WHERE id = ?', [id]);
  assert.equal(conta!.ssoSub, null);
});

test('SSO: SSO_ONLY fecha o login por senha', async () => {
  const app = await appPromise;
  await login(app, ADMIN.email, ADMIN.password); // a senha ainda funciona
  process.env.SSO_ONLY = 'true';
  try {
    const fechado = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: ADMIN.email, password: ADMIN.password } });
    assert.equal(fechado.statusCode, 403);
  } finally {
    delete process.env.SSO_ONLY;
  }
});

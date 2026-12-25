import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { entrarPeloSso, motivoDe, papeis, sessaoDe } from './oidc';
import { ADMIN, eu, startApp } from './helpers';
import { getDb } from '../src/db/database';

// Sem ADMIN_EMAIL: nenhum administrador nasce de um e-mail padrão (antes era admin@mockforge.com, um endereço que
// não pertence a quem opera a instância).
process.env.ADMIN_EMAIL = '';
const appPromise = startApp();
after(async () => (await appPromise).close());

test('sem ADMIN_EMAIL, o primeiro boot não cria administrador nenhum', async () => {
  const app = await appPromise;
  const db = await getDb();
  assert.equal((await db.get<{ count: number }>('SELECT COUNT(*) as count FROM users'))!.count, 0);
  for (const email of ['admin@mockforge.com', 'admin@exemplo.com']) {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email, password: ADMIN.password } });
    assert.equal(res.statusCode, 401, `login de ${email}`);
  }
});

test('o primeiro administrador entra pelo SSO, com o papel do projeto configurado', async () => {
  const app = await appPromise;
  // Sem o papel (e com o cadastro desligado) não entra, mesmo sendo a primeira pessoa a chegar.
  const semPapel = await entrarPeloSso(app, { sub: 'sub-qualquer', email: 'qualquer@exemplo.com' });
  assert.equal(motivoDe(semPapel), 'sem-conta');
  const outroProjeto = await entrarPeloSso(app, { sub: 'sub-qualquer', email: 'qualquer@exemplo.com', claims: papeis(['admin'], '999') });
  assert.equal(motivoDe(outroProjeto), 'sem-conta');

  const dona = await entrarPeloSso(app, { sub: 'sub-dona', email: 'dona@exemplo.com', claims: papeis(['admin']) });
  assert.equal(motivoDe(dona), null);
  const me = await eu(app, sessaoDe(dona)!);
  assert.equal(me.user.role, 'admin');
  assert.equal(me.workspaces[0].mockBasePath, '', 'o workspace do administrador responde na raiz');
  assert.equal((await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: sessaoDe(dona)! } })).json().length, 1);
});

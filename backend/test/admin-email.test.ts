process.env.ADMIN_EMAIL = ' Dono@Empresa.com ';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, login, startApp } from './helpers';

const appPromise = startApp();
after(async () => (await appPromise).close());

test('ADMIN_EMAIL define o e-mail do primeiro administrador (MOCKFORGE-6)', async () => {
  const app = await appPromise;
  const cookie = await login(app, 'dono@empresa.com', ADMIN.password);
  const me = (await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie } })).json();
  assert.equal(me.user.email, 'dono@empresa.com');
  assert.equal(me.user.role, 'admin');
});

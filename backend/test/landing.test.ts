import './helpers';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildApp } from '../src/app';
import { LANDING_TITLE, landingHtml, parseLandingPage } from '../src/landing';

const INDEX = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="description" content="Descrição do painel." />
    <title>MockForge - Dynamic API Mocking</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

function publicDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockforge-public-'));
  fs.writeFileSync(path.join(dir, 'index.html'), INDEX);
  return dir;
}

async function appWith(landingPage: boolean, publicUrl?: string) {
  const app = await buildApp({ logger: false, publicDir: publicDir(), config: { landingPage, publicUrl } });
  await app.ready();
  return app;
}

test('LANDING_PAGE: só "true" ou "1" ligam', () => {
  assert.equal(parseLandingPage(undefined), false);
  assert.equal(parseLandingPage(''), false);
  assert.equal(parseLandingPage('false'), false);
  assert.equal(parseLandingPage('sim'), false);
  assert.equal(parseLandingPage('true'), true);
  assert.equal(parseLandingPage(' TRUE '), true);
  assert.equal(parseLandingPage('1'), true);
});

test('landing desligada: a raiz serve o index.html sem nenhuma mudança', async () => {
  const app = await appWith(false);
  for (const url of ['/', '/index.html']) {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, INDEX);
    assert.doesNotMatch(res.body, /mockforge-landing/);
  }
  await app.close();
});

test('landing ligada: a raiz traz a meta, o título e o Open Graph', async () => {
  const app = await appWith(true, 'https://mock.exemplo.com/');
  for (const url of ['/', '/index.html']) {
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /text\/html/);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.match(res.body, /<meta name="mockforge-landing" content="on" \/>/);
    assert.match(res.body, new RegExp(`<title>${LANDING_TITLE}</title>`));
    assert.match(res.body, /<meta property="og:image" content="https:\/\/mock\.exemplo\.com\/og\.png" \/>/);
    assert.match(res.body, /<meta property="og:url" content="https:\/\/mock\.exemplo\.com\/" \/>/);
    assert.match(res.body, /<div id="root"><\/div>/);
    // A CSP do painel continua valendo na página.
    assert.match(String(res.headers['content-security-policy']), /script-src 'self'/);
  }
  await app.close();
});

test('landing ligada: as rotas de mock e o /_admin seguem iguais', async () => {
  const app = await appWith(true);
  const mock = await app.inject({ method: 'GET', url: '/api/v1/nao-existe' });
  assert.equal(mock.statusCode, 404);
  assert.equal(mock.json().error, 'Mock Endpoint Not Found');
  const me = await app.inject({ method: 'GET', url: '/_admin/auth/me' });
  assert.equal(me.statusCode, 401);
  await app.close();
});

test('landingHtml: sem PUBLIC_URL, og:url e og:image ficam de fora', () => {
  const html = landingHtml(INDEX);
  assert.match(html, /mockforge-landing/);
  assert.doesNotMatch(html, /og:image|og:url|canonical/);
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
  assert.equal((html.match(/name="description"/g) ?? []).length, 1);
});

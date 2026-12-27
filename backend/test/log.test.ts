import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import './helpers';
import { buildApp } from '../src/app';
import { redactQuery } from '../src/requestLog';

const linhas: string[] = [];
let app: FastifyInstance;
before(async () => {
  app = await buildApp({ logStream: { write: (linha: string) => void linhas.push(linha) } });
  await app.ready();
});
after(async () => app.close());

test('redactQuery: tira os valores da query string e deixa o caminho e os nomes', () => {
  assert.equal(redactQuery('/pedidos/1'), '/pedidos/1');
  assert.equal(redactQuery('/?confirmar=abc123'), '/?confirmar=[redigido]');
  assert.equal(redactQuery('/_admin/auth/sso/callback?code=xyz&state=s1'), '/_admin/auth/sso/callback?code=[redigido]&state=[redigido]');
  assert.equal(redactQuery('/busca?q=a=b&vazio=&solto'), '/busca?q=[redigido]&vazio=[redigido]&solto');
  assert.equal(redactQuery('/x?'), '/x?');
});

test('log de requisição: o token de um link antigo (na query string) não fica gravado', async () => {
  const token = 'segredo-do-link-de-cadastro-0123456789';
  await app.inject({ method: 'GET', url: `/?confirmar=${token}` });
  await app.inject({ method: 'GET', url: `/_admin/nao-existe?redefinir=${token}&outro=1` });

  const registros = linhas.map((linha) => JSON.parse(linha)).filter((r) => r.req);
  assert.deepEqual(registros.map((r) => r.req.url), ['/?confirmar=[redigido]', '/_admin/nao-existe?redefinir=[redigido]&outro=[redigido]']);
  assert.equal(registros[0].req.method, 'GET');
  assert.ok(!linhas.join('').includes(token), 'o token não aparece em nenhuma linha do log');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorCode, errorParam, linkError, loginError } from './entrada.ts';

// Os códigos que o backend manda na volta do SSO (backend/src/auth/sso.ts).
const CODES = ['sso', 'sso-expirado', 'sso-indisponivel', 'sem-permissao', 'email-nao-verificado', 'conta-desativada', 'sem-conta', 'outra-conta', 'conta-nao-confirmada'];

test('cada código do backend tem o próprio texto', () => {
  const texts = new Set(CODES.map((code) => loginError(`?erro=${code}`)));
  assert.equal(texts.size, CODES.length);
  for (const code of CODES) assert.equal(errorCode(code), code);
});

test('o parâmetro é "erro", e o antigo "sso_erro" continua valendo', () => {
  assert.equal(errorParam('?erro=sem-permissao'), 'sem-permissao');
  assert.equal(errorParam('?sso_erro=sem-permissao'), 'sem-permissao');
  assert.equal(errorParam('?x=1'), null);
  assert.equal(loginError('?sso_erro=sso-expirado'), loginError('?erro=sso-expirado'));
  assert.equal(loginError(''), '');
});

test('o código antigo "email" vira o do contrato', () => {
  assert.equal(errorCode('email'), 'email-nao-verificado');
});

test('texto da URL nunca vai para a tela: código desconhecido vira o aviso genérico', () => {
  const generic = loginError('?erro=sso');
  for (const raw of ['<img src=x onerror=alert(1)>', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const message = loginError(`?erro=${encodeURIComponent(raw)}`);
    assert.equal(typeof message, 'string');
    assert.equal(message, generic, raw);
  }
});

test('volta do vínculo: código conhecido tem texto próprio; o resto, o genérico', () => {
  const generic = linkError('sso');
  for (const code of ['sso-indisponivel', 'sem-permissao', 'email-nao-verificado', 'sessao', 'ja-vinculado', 'outra-conta'])
    assert.notEqual(linkError(code), generic, code);
  assert.equal(linkError('email'), linkError('email-nao-verificado'));
  for (const raw of ['constructor', '__proto__', 'valueOf', '<b>x</b>']) assert.equal(linkError(raw), generic, raw);
});

test('o nome do provedor vem da instância, com padrão neutro', () => {
  assert.match(loginError('?erro=sso-indisponivel'), /O SSO está fora do ar/);
  assert.match(loginError('?erro=sso-indisponivel', 'Acme Login'), /O Acme Login está fora do ar/);
  assert.match(loginError('?erro=sso', ''), /pelo SSO\./);
});

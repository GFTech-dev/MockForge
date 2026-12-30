import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorCode, errorParam, linkError, loginError, loginMessage, validSupportEmail } from './entrada.ts';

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

const SUPPORT_CODES = ['sem-permissao', 'conta-desativada', 'sem-conta', 'conta-nao-confirmada'];

test('sem SUPPORT_EMAIL (ou com um valor inválido), as mensagens ficam como sempre foram', () => {
  for (const support of [undefined, null, '', '   ', 'suporte', 'suporte@exemplo', 'x@exemplo.com?subject=oi', 'a"b@exemplo.com', 42]) {
    for (const code of CODES) {
      assert.deepEqual(loginMessage(`?erro=${code}`, 'SSO', support), { text: loginError(`?erro=${code}`), supportEmail: null }, `${code} ${support}`);
    }
  }
  assert.equal(validSupportEmail('javascript:alert(1)@x.com'), null);
});

test('com SUPPORT_EMAIL, só os motivos que mandam falar com alguém chamam o suporte pelo e-mail', () => {
  for (const code of CODES) {
    const message = loginMessage(`?erro=${code}`, 'SSO', ' suporte@exemplo.com ');
    if (SUPPORT_CODES.includes(code)) {
      assert.equal(message.supportEmail, 'suporte@exemplo.com', code);
      assert.match(message.text, /suporte pelo e-mail$/, code);
      assert.doesNotMatch(message.text, /administrador/, code);
    } else {
      assert.deepEqual(message, { text: loginError(`?erro=${code}`), supportEmail: null }, code);
    }
  }
  assert.equal(loginMessage('?erro=conta-desativada', 'SSO', 'suporte@exemplo.com').text, 'Esta conta foi desativada. Fale com o suporte pelo e-mail');
  assert.deepEqual(loginMessage('', 'SSO', 'suporte@exemplo.com'), { text: '', supportEmail: null });
  // Código desconhecido continua o genérico, sem contato.
  assert.deepEqual(loginMessage('?erro=__proto__', 'SSO', 'suporte@exemplo.com'), { text: loginError('?erro=sso'), supportEmail: null });
});

test('o nome do provedor vem da instância, com padrão neutro', () => {
  assert.match(loginError('?erro=sso-indisponivel'), /O SSO está fora do ar/);
  assert.match(loginError('?erro=sso-indisponivel', 'Acme Login'), /O Acme Login está fora do ar/);
  assert.match(loginError('?erro=sso', ''), /pelo SSO\./);
});

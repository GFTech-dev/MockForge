import { ADMIN, createEndpoint, defaultWorkspaceId, login, startApp } from './helpers';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { ACCOUNT_MAX_FAILURES } from '../src/auth/loginThrottle';
import { clientKey, isSharedIp } from '../src/net';

let app: FastifyInstance;
let adminCookie: string;
let userCookie: string;
let privateEndpoint: any;
let privateWsId: string;

before(async () => {
  app = await startApp();
  adminCookie = await login(app, ADMIN.email, ADMIN.password);

  // Usuário comum: entra só no workspace padrão.
  const created = await app.inject({
    method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie },
    payload: { name: 'Usuária Comum', email: 'comum@exemplo.com', password: 'senha-comum-1' }
  });
  assert.equal(created.statusCode, 201);
  userCookie = await login(app, 'comum@exemplo.com', 'senha-comum-1');

  // Workspace privado do admin, com um endpoint.
  const ws = await app.inject({ method: 'POST', url: '/_admin/workspaces', headers: { cookie: adminCookie }, payload: { name: 'Privado' } });
  privateWsId = ws.json().id;
  privateEndpoint = await createEndpoint(app, adminCookie, {
    name: 'Secreto', path: '/privado/dados', schema: { segredo: 'x' }, workspaceId: privateWsId
  });
});

after(async () => {
  await app.close();
});

/** Cria um usuário comum pelo administrador e devolve o id. */
async function criarUsuario(name: string, email: string, password: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie }, payload: { name, email, password } });
  assert.equal(res.statusCode, 201);
  return res.json().id;
}

describe('autenticação (#1, #7, #11)', () => {
  it('login devolve cookie httpOnly e não devolve o token no corpo', async () => {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: ADMIN.email, password: ADMIN.password } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().token, undefined);
    const cookie = res.cookies.find((c) => c.name === 'mf_session');
    assert.ok(cookie);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, 'Strict');
  });

  it('rotas protegidas exigem sessão', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/me' })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/auth/me', headers: { cookie: adminCookie } })).statusCode, 200);
  });

  it('logout expira o cookie e invalida o token (MOCKFORGE-3)', async () => {
    const session = await login(app, ADMIN.email, ADMIN.password);
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/logout', headers: { cookie: session } });
    assert.equal(res.statusCode, 200);
    const cleared = res.cookies.find((c) => c.name === 'mf_session');
    assert.ok(cleared && (cleared.value === '' || (cleared.expires && cleared.expires.getTime() <= Date.now())));
    // Uma cópia do token não vale mais depois de sair.
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: session } })).statusCode, 401);
    adminCookie = await login(app, ADMIN.email, ADMIN.password);
  });

  it('token de usuário excluído deixa de valer (MOCKFORGE-3)', async () => {
    await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie }, payload: { name: 'Saiu', email: 'saiu@exemplo.com', password: 'senha-saiu-1' } });
    const session = await login(app, 'saiu@exemplo.com', 'senha-saiu-1');
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: session } })).statusCode, 200);
    const users = (await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: adminCookie } })).json();
    const id = users.find((u: any) => u.email === 'saiu@exemplo.com').id;
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/users/${id}`, headers: { cookie: adminCookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: session } })).statusCode, 401);
  });

  it('troca e redefinição de senha derrubam as sessões antigas (MOCKFORGE-3)', async () => {
    await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie }, payload: { name: 'Troca', email: 'troca@exemplo.com', password: 'senha-troca-1' } });
    const outraAba = await login(app, 'troca@exemplo.com', 'senha-troca-1');
    const estaAba = await login(app, 'troca@exemplo.com', 'senha-troca-1');

    const changed = await app.inject({
      method: 'POST', url: '/_admin/auth/change-password', headers: { cookie: estaAba },
      payload: { currentPassword: 'senha-troca-1', newPassword: 'senha-troca-2' }
    });
    assert.equal(changed.statusCode, 200);
    const renovada = `mf_session=${changed.cookies.find((c) => c.name === 'mf_session')!.value}`;
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: outraAba } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: estaAba } })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: renovada } })).statusCode, 200, 'quem trocou a senha continua logado');

    const users = (await app.inject({ method: 'GET', url: '/_admin/users', headers: { cookie: adminCookie } })).json();
    const id = users.find((u: any) => u.email === 'troca@exemplo.com').id;
    const reset = await app.inject({ method: 'PUT', url: `/_admin/users/${id}/password`, headers: { cookie: adminCookie }, payload: { newPassword: 'senha-troca-3' } });
    assert.equal(reset.statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/workspaces', headers: { cookie: renovada } })).statusCode, 401);
  });

  it('corpo inválido no login responde 400 sem stack trace', async () => {
    const res = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'a@b.com' } });
    assert.equal(res.statusCode, 400);
    assert.match(res.json().error, /obrigatórios|password/i);
  });

  it('bloqueia o par (e-mail, IP) após 5 senhas erradas, mesmo com a senha certa depois (#4, MOCKFORGE-6)', async () => {
    await criarUsuario('Alvo', 'alvo@exemplo.com', 'senha-certa-1');
    let last;
    for (let i = 0; i < 5; i++) {
      last = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'alvo@exemplo.com', password: 'errada' } });
    }
    assert.equal(last!.statusCode, 429);
    const blocked = await app.inject({ method: 'POST', url: '/_admin/auth/login', payload: { email: 'alvo@exemplo.com', password: 'senha-certa-1' } });
    assert.equal(blocked.statusCode, 429, 'mesmo com a senha certa, o par fica bloqueado');

    // Abaixo do teto da conta (10), o dono ainda entra de outro IP.
    const outroIp = await app.inject({
      method: 'POST', url: '/_admin/auth/login', remoteAddress: '198.51.100.40',
      payload: { email: 'alvo@exemplo.com', password: 'senha-certa-1' }
    });
    assert.equal(outroIp.statusCode, 200);
  });

  it('todos com o mesmo IP (atrás do proxy): o atacante é bloqueado e o painel segue para os outros (revisão M-3, F-2)', async () => {
    await criarUsuario('Alvo Proxy', 'alvo-proxy@exemplo.com', 'senha-certa-2');
    const doProxy = (email: string, password: string) =>
      app.inject({ method: 'POST', url: '/_admin/auth/login', remoteAddress: '10.42.0.7', payload: { email, password } });
    const tentativas = [];
    for (let i = 0; i < 5; i++) tentativas.push((await doProxy('alvo-proxy@exemplo.com', 'errada')).statusCode);
    assert.deepEqual(tentativas, [401, 401, 401, 401, 429]);
    assert.equal((await doProxy('alvo-proxy@exemplo.com', 'errada-de-novo')).statusCode, 429, 'continua bloqueado');
    // Outra conta, mesmo IP: entra. E o limite de 10 logins/min por IP não vira limite global com IP privado.
    for (let i = 0; i < 8; i++) {
      assert.equal((await doProxy('comum@exemplo.com', 'senha-comum-1')).statusCode, 200, `login ${i + 1} de outra conta pelo mesmo IP`);
    }
  });

  it('muitos IPs atacando a mesma conta: o teto da conta segura e a redefinição de senha libera (revisão M-1, M-3)', async () => {
    const id = await criarUsuario('Alvo Distribuído', 'alvo-dist@exemplo.com', 'senha-certa-3');
    for (let i = 1; i <= ACCOUNT_MAX_FAILURES; i++) {
      const r = await app.inject({
        method: 'POST', url: '/_admin/auth/login', remoteAddress: `203.0.113.${i}`,
        payload: { email: 'alvo-dist@exemplo.com', password: `chute-${i}` }
      });
      assert.equal(r.statusCode, 401);
    }
    // Conta no teto: nem a senha certa, de um IP novo, entra; a resposta é o mesmo 401 genérico.
    const bloqueada = await app.inject({
      method: 'POST', url: '/_admin/auth/login', remoteAddress: '203.0.113.200',
      payload: { email: 'alvo-dist@exemplo.com', password: 'senha-certa-3' }
    });
    assert.equal(bloqueada.statusCode, 401);
    assert.equal(bloqueada.json().error, 'Credenciais inválidas.');

    const reset = await app.inject({ method: 'PUT', url: `/_admin/users/${id}/password`, headers: { cookie: adminCookie }, payload: { newPassword: 'senha-nova-3' } });
    assert.equal(reset.statusCode, 200);
    await login(app, 'alvo-dist@exemplo.com', 'senha-nova-3');
  });

  it('IPv6: endereços do mesmo /64 contam como um cliente só (revisão M-1)', async () => {
    await criarUsuario('Alvo v6', 'alvo-v6@exemplo.com', 'senha-certa-4');
    const tentar = (ip: string, password: string) =>
      app.inject({ method: 'POST', url: '/_admin/auth/login', remoteAddress: ip, payload: { email: 'alvo-v6@exemplo.com', password } });
    const codigos = [];
    for (let i = 1; i <= 5; i++) codigos.push((await tentar(`2001:db8:1:2::${i}`, 'errada')).statusCode);
    assert.deepEqual(codigos, [401, 401, 401, 401, 429]);
    assert.equal((await tentar('2001:db8:1:2:abcd::99', 'senha-certa-4')).statusCode, 429, 'mesmo /64');
    assert.equal((await tentar('2001:db8:1:3::1', 'senha-certa-4')).statusCode, 200, 'outro /64');
  });

  it('e-mail inexistente recebe as mesmas respostas que um existente (MOCKFORGE-6)', async () => {
    const tentar = (email: string, ip: string) =>
      app.inject({ method: 'POST', url: '/_admin/auth/login', remoteAddress: ip, payload: { email, password: 'errada' } });
    const respostas = async (email: string, ip: string) => {
      const out: Array<[number, string]> = [];
      for (let i = 0; i < 5; i++) {
        const r = await tentar(email, ip);
        out.push([r.statusCode, r.json().error]);
      }
      return out;
    };
    const existente = await respostas(ADMIN.email, '10.20.30.41');
    const inexistente = await respostas('ninguem@exemplo.com', '10.20.30.42');
    assert.deepEqual(inexistente, existente);
    assert.equal(existente[0][0], 401);
    assert.equal(existente[4][0], 429);
    // O administrador continua entrando de outro IP.
    await login(app, ADMIN.email, ADMIN.password);
  });
});

describe('isolamento entre workspaces (IDOR: #5, #6, #38, #39)', () => {
  const id = () => privateEndpoint.id;

  it('não-membro recebe 403 e membro/admin recebe 200 em GET /_admin/endpoints/:id', async () => {
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/_admin/endpoints/nao-existe', headers: { cookie: adminCookie } })).statusCode, 404);
  });

  it('não-membro não edita nem sem mudar o workspaceId (#39)', async () => {
    const res = await app.inject({ method: 'PUT', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie }, payload: { name: 'HACKED' } });
    assert.equal(res.statusCode, 403);
    const check = await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } });
    assert.equal(check.json().name, 'Secreto');
  });

  it('não-membro não lê nem restaura versões (#38)', async () => {
    await app.inject({ method: 'PUT', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie }, payload: { name: 'Secreto v2' } });
    const versions = await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions`, headers: { cookie: adminCookie } });
    const versionId = versions.json()[0].id;

    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/endpoints/${id()}/versions/${versionId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: `/_admin/endpoints/${id()}/versions/${versionId}/restore`, headers: { cookie: userCookie } })).statusCode, 403);
  });

  it('não-membro não reseta estado, não lê logs/estatísticas do workspace alheio', async () => {
    assert.equal((await app.inject({ method: 'POST', url: `/_admin/endpoints/${id()}/reset-state`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/logs?endpointId=${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/logs?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/_admin/stats?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/logs?workspaceId=${privateWsId}`, headers: { cookie: userCookie } })).statusCode, 403);
  });

  it('não-membro não apaga e membro apaga (#6)', async () => {
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: userCookie } })).statusCode, 403);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 200);
    assert.equal((await app.inject({ method: 'DELETE', url: `/_admin/endpoints/${id()}`, headers: { cookie: adminCookie } })).statusCode, 404);
  });

  it('membro do workspace padrão continua trabalhando normalmente', async () => {
    const wsId = await defaultWorkspaceId(app, userCookie);
    const list = await app.inject({ method: 'GET', url: `/_admin/endpoints?workspaceId=${wsId}`, headers: { cookie: userCookie } });
    assert.equal(list.statusCode, 200);
    assert.ok(list.json().length >= 3, 'os mocks de exemplo pertencem ao workspace padrão');
  });
});

describe('CORS e cabeçalhos (#3, #8)', () => {
  it('rotas /_admin não liberam origem desconhecida', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/_admin/auth/login', headers: { origin: 'https://site-malicioso.com', 'access-control-request-method': 'POST' } });
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('rotas /_admin liberam a origem de ALLOWED_ORIGIN', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/_admin/auth/login', headers: { origin: 'https://painel.exemplo.com', 'access-control-request-method': 'POST' } });
    assert.equal(res.headers['access-control-allow-origin'], 'https://painel.exemplo.com');
  });

  it('rotas de mock continuam abertas para qualquer origem', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/produtos', headers: { origin: 'https://qualquer.app' } });
    assert.equal(res.headers['access-control-allow-origin'], '*');
  });

  it('CSP está ativa', async () => {
    const res = await app.inject({ method: 'GET', url: '/_admin/health' });
    assert.match(String(res.headers['content-security-policy']), /default-src 'self'/);
    // MOCKFORGE-12: o Monaco vem empacotado; nenhum CDN liberado no painel.
    assert.doesNotMatch(String(res.headers['content-security-policy']), /jsdelivr/);
  });
});

describe('chave de cliente e IP compartilhado (revisão M-1, F-2)', () => {
  it('agrupa IPv6 por /64 e mantém o IPv4 inteiro', () => {
    assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
    assert.equal(clientKey('::ffff:203.0.113.9'), '203.0.113.9');
    assert.equal(clientKey('2001:db8:1:2::1'), '2001:db8:1:2::/64');
    assert.equal(clientKey('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
    assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
    assert.equal(clientKey('fe80::1%eth0'), 'fe80:0:0:0::/64');
  });

  it('reconhece IP privado, loopback e de link local como compartilhado', () => {
    for (const ip of ['10.42.0.7', '172.16.5.1', '192.168.1.10', '127.0.0.1', '::1', '::ffff:10.0.0.1', 'fd00::1', 'fe80::1', '100.64.1.1']) {
      assert.equal(isSharedIp(ip), true, ip);
    }
    for (const ip of ['203.0.113.9', '8.8.8.8', '2001:db8::1', '2804:14c::1']) {
      assert.equal(isSharedIp(ip), false, ip);
    }
  });
});

describe('senha mínima: 8 caracteres em todos os caminhos do painel, como no cadastro', () => {
  const CURTA = '1234567';

  it('usuário criado pelo administrador', async () => {
    const payload = { name: 'Curta', email: 'curta@exemplo.com', password: CURTA };
    const res = await app.inject({ method: 'POST', url: '/_admin/users', headers: { cookie: adminCookie }, payload });
    assert.equal(res.statusCode, 400);
    assert.match(res.body, /8 caracteres/);
    await criarUsuario('Curta', 'curta@exemplo.com', '12345678');
  });

  it('troca da própria senha e senha redefinida pelo administrador', async () => {
    const id = await criarUsuario('Mínima', 'minima@exemplo.com', 'senha-minima-1');
    const cookie = await login(app, 'minima@exemplo.com', 'senha-minima-1');
    const troca = await app.inject({
      method: 'POST', url: '/_admin/auth/change-password', headers: { cookie }, payload: { currentPassword: 'senha-minima-1', newPassword: CURTA }
    });
    assert.equal(troca.statusCode, 400);
    const redefinida = await app.inject({
      method: 'PUT', url: `/_admin/users/${id}/password`, headers: { cookie: adminCookie }, payload: { newPassword: CURTA }
    });
    assert.equal(redefinida.statusCode, 400);
    // A senha continua a mesma.
    await login(app, 'minima@exemplo.com', 'senha-minima-1');
  });
});

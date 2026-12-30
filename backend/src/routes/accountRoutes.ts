import { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/database';
import { passwordClosed, publicSsoInfo, ssoConfig } from '../auth/sso';
import { consumeToken, createAccount, issueToken, peekToken } from '../auth/accounts';
import { confirmationEmail, resetEmail } from '../auth/emails';
import { clearFailures } from '../auth/loginThrottle';
import { dispatchEmail, emailCapReached, mailConfigError, mailConfigured, reserveEmail } from '../mail';
import { publicBaseUrl } from '../publicUrl';
import { publicMode } from '../quotas';
import { perClientMax } from '../rateLimit';
import { supportEmail } from '../support';
import { checkLinkBody, confirmSignupBody, forgotPasswordBody, parseOr400, resetWithTokenBody, signupBody, unlinkSsoBody } from '../validation';

/**
 * O que a instância oferece a quem ainda não entrou.
 * - Cadastro por e-mail e senha: só com SIGNUP_ENABLED=true, o envio de e-mail (serviço de envio ou SMTP) e
 *   PUBLIC_URL configurados e o login por senha aberto. Sem envio o cadastro fica desligado: não se cria conta que
 *   não consegue confirmar o e-mail.
 * - Redefinição de senha por e-mail: com o envio de e-mail e PUBLIC_URL configurados e o login por senha aberto.
 */
export function accountFeatures() {
  const mailReady = mailConfigured() && publicBaseUrl() !== null;
  const passwordOpen = !passwordClosed();
  return {
    signup: publicMode() && passwordOpen && mailReady,
    passwordReset: passwordOpen && mailReady
  };
}

/** Por que o cadastro pedido (SIGNUP_ENABLED=true) não está no ar; null quando está, ou quando não foi pedido. */
export function signupBlockedReason(): string | null {
  if (!publicMode() || accountFeatures().signup) return null;
  if (passwordClosed()) return 'SSO_ONLY=true fecha o login por senha';
  if (!publicBaseUrl()) return 'falta PUBLIC_URL (os links dos e-mails saem dela)';
  const invalid = mailConfigError();
  if (invalid) return `a configuração do envio de e-mail está errada: ${invalid}`;
  return 'falta configurar o envio de e-mail (NOTIFIER_URL e NOTIFIER_KEY, ou SMTP_HOST e SMTP_FROM ou SMTP_USER)';
}

// As respostas abaixo são as mesmas exista ou não a conta: o e-mail informado nunca é confirmado nem negado.
const SIGNUP_SENT = 'Se este e-mail puder ser cadastrado, enviamos um link para criar a conta. Confira a caixa de entrada e o spam.';
const RESET_SENT = 'Se houver uma conta com este e-mail, enviamos um link para redefinir a senha. Confira a caixa de entrada e o spam.';
const SIGNUP_OFF = 'O cadastro por e-mail e senha está desligado nesta instância.';
const RESET_OFF = 'A redefinição de senha por e-mail está desligada nesta instância.';
const MAIL_CAP = 'O limite de envio de e-mails desta hora foi atingido. Tente de novo mais tarde.';
const BAD_CONFIRM_LINK = 'Link inválido ou vencido. Peça o cadastro de novo.';
const CONFIRM_FAILED = 'Não foi possível criar a conta agora. Tente de novo em instantes: o link continua valendo.';
const BAD_RESET_LINK = 'Link inválido ou vencido. Peça a redefinição de novo.';

export async function accountRoutes(fastify: FastifyInstance) {
  const auth = { preHandler: [fastify.authenticate] };
  const perHour = (max: number) => ({ config: { rateLimit: { max: perClientMax(max), timeWindow: '1 hour' } } });
  // Só a mensagem do erro: o conteúdo do e-mail (com o link) nunca vai para o log.
  const mailFailed = (err: unknown) => fastify.log.error({ erro: err instanceof Error ? err.message : String(err) }, 'e-mail: envio falhou');

  // supportEmail só aparece com SUPPORT_EMAIL válida: sem ela, a resposta é a de sempre.
  fastify.get('/_admin/auth/config', async () => {
    const support = supportEmail();
    return { sso: publicSsoInfo(), ...accountFeatures(), ...(support ? { supportEmail: support } : {}) };
  });

  // Pedido de cadastro (e de reenvio do link: pedir de novo manda um link novo e invalida o anterior).
  fastify.post('/_admin/auth/signup', perHour(5), async (request, reply) => {
    if (!accountFeatures().signup) return reply.status(403).send({ error: SIGNUP_OFF });
    const body = parseOr400(signupBody, request.body, reply);
    if (!body) return;
    const db = await getDb();
    if (await emailCapReached(db)) return reply.status(503).send({ error: MAIL_CAP });

    const existing = await db.get('SELECT id FROM users WHERE lower(email) = ?', [body.email]);
    if (!existing && (await reserveEmail(db, body.email, 'confirm')) === 'ok') {
      const token = await issueToken(db, 'confirm', { email: body.email });
      dispatchEmail(confirmationEmail(body.email, publicBaseUrl()!, token), mailFailed);
    }
    return reply.status(202).send({ success: true, message: SIGNUP_SENT });
  });

  // Conferência do link do e-mail, sem gastá-lo: o painel chama ao abrir a tela, para só mostrar o formulário de um
  // link que ainda vale. A resposta é só válido ou não (nem o e-mail do link sai daqui). POST: o token vai no corpo,
  // fora da URL e do log.
  fastify.post('/_admin/auth/link/check', perHour(20), async (request, reply) => {
    const body = parseOr400(checkLinkBody, request.body, reply);
    if (!body) return;
    const features = accountFeatures();
    if (!(body.kind === 'confirm' ? features.signup : features.passwordReset)) return reply.send({ valid: false });
    const db = await getDb();
    const row = await peekToken(db, body.kind, body.token);
    if (!row) return reply.send({ valid: false });
    if (body.kind === 'confirm') {
      // O e-mail ganhou conta depois do pedido: a confirmação recusaria este link.
      const taken = await db.get('SELECT id FROM users WHERE lower(email) = ?', [row.email]);
      return reply.send({ valid: !taken });
    }
    const user = await db.get(
      'SELECT id FROM users WHERE id = ? AND lower(email) = ? AND disabledAt IS NULL',
      [row.userId, row.email.toLowerCase()]
    );
    return reply.send({ valid: Boolean(user) });
  });

  // Confirmação: quem abriu o link do e-mail escolhe o nome e a senha, e só então a conta passa a existir.
  fastify.post('/_admin/auth/confirm', perHour(20), async (request, reply) => {
    if (!accountFeatures().signup) return reply.status(403).send({ error: SIGNUP_OFF });
    const body = parseOr400(confirmSignupBody, request.body, reply);
    if (!body) return;
    const db = await getDb();
    const passwordHash = await bcrypt.hash(body.password, 10);

    // Consumo do link e criação da conta na mesma transação: se a criação falhar, o link volta a valer (antes ele
    // ficava gasto e a pessoa precisava pedir o cadastro de novo).
    let email: string | null;
    try {
      email = await db.transaction(async (tx) => {
        const row = await consumeToken(tx, 'confirm', body.token);
        if (!row) return null;
        // O e-mail ganhou conta depois do pedido (ex.: a pessoa entrou pelo SSO): o link não define senha nela.
        if (await tx.get('SELECT id FROM users WHERE lower(email) = ?', [row.email])) return null;
        await createAccount(tx, { name: body.name, email: row.email, passwordHash, role: 'user', emailVerified: true });
        return row.email;
      });
    } catch (err) {
      request.log.warn({ err }, 'cadastro: confirmação não criou a conta');
      return reply.status(500).send({ error: CONFIRM_FAILED });
    }
    if (!email) return reply.status(400).send({ error: BAD_CONFIRM_LINK });
    return reply.status(201).send({ success: true, email, message: 'Conta criada. Entre com o seu e-mail e a sua senha.' });
  });

  fastify.post('/_admin/auth/forgot-password', perHour(5), async (request, reply) => {
    if (!accountFeatures().passwordReset) return reply.status(403).send({ error: RESET_OFF });
    const body = parseOr400(forgotPasswordBody, request.body, reply);
    if (!body) return;
    const db = await getDb();
    if (await emailCapReached(db)) return reply.status(503).send({ error: MAIL_CAP });

    // Só para e-mail confirmado: o link de redefinição nunca vai para um endereço que ninguém comprovou controlar.
    const user = await db.get<{ id: string; name: string; email: string; emailVerified: number; disabledAt: string | null }>(
      'SELECT id, name, email, emailVerified, disabledAt FROM users WHERE lower(email) = ?',
      [body.email]
    );
    if (user && user.emailVerified && !user.disabledAt && (await reserveEmail(db, user.email, 'reset')) === 'ok') {
      const token = await issueToken(db, 'reset', { email: user.email, userId: user.id });
      dispatchEmail(resetEmail(user.email, user.name, publicBaseUrl()!, token), mailFailed);
    }
    return reply.status(202).send({ success: true, message: RESET_SENT });
  });

  fastify.post('/_admin/auth/reset-password', perHour(20), async (request, reply) => {
    if (!accountFeatures().passwordReset) return reply.status(403).send({ error: RESET_OFF });
    const body = parseOr400(resetWithTokenBody, request.body, reply);
    if (!body) return;
    const db = await getDb();
    const passwordHash = await bcrypt.hash(body.newPassword, 10);

    const row = await consumeToken(db, 'reset', body.token);
    if (!row || !row.userId) return reply.status(400).send({ error: BAD_RESET_LINK });
    // tokenVersion + 1: as sessões abertas caem junto com a senha antiga; a conta bloqueada por tentativas é liberada.
    const result = await db.run(
      `UPDATE users SET password = ?, tokenVersion = tokenVersion + 1, failedLoginAttempts = 0, failedLoginSince = NULL,
         lockedUntil = NULL, updatedAt = CURRENT_TIMESTAMP
       WHERE id = ? AND lower(email) = ? AND disabledAt IS NULL`,
      [passwordHash, row.userId, row.email.toLowerCase()]
    );
    if (result.changes !== 1) return reply.status(400).send({ error: BAD_RESET_LINK });
    clearFailures(row.email);
    return reply.send({ success: true, message: 'Senha redefinida. Entre com a senha nova.' });
  });

  // Desvínculo do SSO: só com a senha atual, e só quando a conta continua tendo como entrar sem ele.
  fastify.post('/_admin/auth/sso/unlink', { ...auth, ...perHour(20) }, async (request, reply) => {
    const body = parseOr400(unlinkSsoBody, request.body, reply);
    if (!body) return;
    const db = await getDb();
    const user = await db.get('SELECT id, role, ssoSub, password FROM users WHERE id = ?', [request.user.id]);
    if (!user?.ssoSub) return reply.status(400).send({ error: 'Esta conta não está vinculada ao SSO.' });
    if (passwordClosed()) {
      return reply.status(400).send({ error: 'Esta instância só aceita entrada pelo SSO: sem o vínculo a conta não teria como entrar.' });
    }
    if (!user.password) {
      return reply.status(400).send({ error: 'Esta conta não tem senha: sem o vínculo ela não teria como entrar. Crie uma senha antes.' });
    }
    if (user.role === 'admin' && ssoConfig()?.projectId) {
      return reply.status(400).send({ error: 'O perfil de administrador vem do SSO: a conta de administrador não pode ser desvinculada.' });
    }
    if (!(await bcrypt.compare(body.currentPassword, user.password))) {
      return reply.status(400).send({ error: 'Senha atual incorreta.' });
    }
    await db.run('UPDATE users SET ssoSub = NULL, updatedAt = CURRENT_TIMESTAMP WHERE id = ?', [user.id]);
    return reply.send({ success: true, message: 'Conta desvinculada do SSO. A entrada agora é só por e-mail e senha.' });
  });
}

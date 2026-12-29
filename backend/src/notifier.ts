import type { MailMessage, MailSender } from './mail';

/**
 * Envio de e-mail por um serviço de envio compatível com a API do Notifier, em vez de falar SMTP direto: o MockForge
 * entrega a mensagem por HTTP e o serviço cuida da fila, das novas tentativas e do remetente (que é o dele; aqui não
 * se escolhe o endereço de origem). Configuração, só por variáveis de ambiente:
 *   NOTIFIER_URL              endereço base do serviço (https; http só em localhost e 127.0.0.1)
 *   NOTIFIER_KEY              chave da aplicação no serviço (segredo), enviada em "Authorization: Bearer"
 *   NOTIFIER_TIMEOUT_SECONDS  tempo máximo de um pedido (padrão 10)
 *
 * O contrato: POST {NOTIFIER_URL}/api/v1/mensagens com o JSON {"para":["a@b"],"assunto":"...","texto":"...","html":"..."}
 * ("texto" obrigatório, "html" opcional) e, quando há, o cabeçalho Idempotency-Key. A resposta 202 quer dizer que a
 * mensagem foi aceita na fila, não que já chegou. 400, 401, 409 e 413 são recusas que não mudam repetindo; 429 é o
 * limite de envios (com Retry-After); 5xx e falha de rede podem ser repetidos com a mesma Idempotency-Key.
 *
 * Com a URL e a chave definidas, o envio é por aqui; sem nenhuma das duas, pelo SMTP. Só uma delas (ou um endereço
 * que não serve) é erro de configuração: nada é enviado até corrigir. A chave e o conteúdo da mensagem nunca vão
 * para o log.
 */
export interface NotifierConfig {
  /** Para onde as mensagens vão: {NOTIFIER_URL}/api/v1/mensagens. */
  endpoint: string;
  key: string;
  timeoutMs: number;
}

const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** null: o serviço não está em uso. { error }: o que está errado na configuração (o texto nunca leva a chave). */
export function notifierConfig(): NotifierConfig | { error: string } | null {
  const url = opt(process.env.NOTIFIER_URL);
  const key = opt(process.env.NOTIFIER_KEY);
  if (!url && !key) return null;
  if (!url) return { error: 'NOTIFIER_KEY está definida, mas falta NOTIFIER_URL (defina as duas, ou nenhuma para usar o SMTP)' };
  if (!key) return { error: 'NOTIFIER_URL está definida, mas falta NOTIFIER_KEY (defina as duas, ou nenhuma para usar o SMTP)' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { error: 'NOTIFIER_URL não é um endereço válido' };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { error: 'NOTIFIER_URL deve ser só o endereço base do serviço (sem credenciais, query string nem fragmento)' };
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname))) {
    return { error: 'NOTIFIER_URL precisa ser https (http só é aceito em localhost e 127.0.0.1)' };
  }
  if (/[^\x21-\x7e]/.test(key)) return { error: 'NOTIFIER_KEY tem caracteres que uma chave não pode ter' };
  const seconds = Number(opt(process.env.NOTIFIER_TIMEOUT_SECONDS) ?? 10);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 120) {
    return { error: 'NOTIFIER_TIMEOUT_SECONDS precisa ser um número inteiro de segundos, de 1 a 120' };
  }
  return { endpoint: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}/api/v1/mensagens`, key, timeoutMs: seconds * 1000 };
}

/** O que o serviço aceita em Idempotency-Key: até 120 caracteres visíveis, sem espaço. */
const validIdempotencyKey = (k: string) => /^[\x21-\x7e]{1,120}$/.test(k);

/** Falha que pode ter sido passageira (rede, tempo esgotado, 5xx): vale uma nova tentativa, se houver chave de idempotência. */
class RetryableError extends Error {}

async function post(cfg: NotifierConfig, body: string, idempotencyKey: string | undefined): Promise<void> {
  let res: Response;
  try {
    res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${cfg.key}`,
        'content-type': 'application/json',
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {})
      },
      body,
      signal: AbortSignal.timeout(cfg.timeoutMs),
      redirect: 'error' // a chave nunca segue para outro endereço
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    throw new RetryableError(
      name === 'TimeoutError' || name === 'AbortError'
        ? `o serviço de envio não respondeu em ${cfg.timeoutMs / 1000} s`
        : 'não foi possível falar com o serviço de envio'
    );
  }
  if (res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return;
  }
  // Da resposta só entra no erro o "codigo", uma palavra curta e fixa (chave, pedido-invalido, limite-aplicacao...).
  const problem = (await res.json().catch(() => null)) as { codigo?: unknown } | null;
  const code = typeof problem?.codigo === 'string' && /^[a-z0-9-]{1,40}$/.test(problem.codigo) ? ` (${problem.codigo})` : '';
  if (res.status === 429) {
    const after = res.headers.get('retry-after') ?? '';
    throw new Error(`o serviço de envio recusou: limite de envios atingido${code}${/^\d{1,6}$/.test(after) ? `, tente de novo em ${after} s` : ''}`);
  }
  if (res.status >= 500) throw new RetryableError(`o serviço de envio respondeu ${res.status}`);
  throw new Error(`o serviço de envio recusou o pedido: ${res.status}${code}`);
}

/**
 * Entrega uma mensagem ao serviço. O erro lançado traz um motivo que pode ir para o log (sem chave, endereço nem
 * conteúdo). Falha de rede, tempo esgotado ou 5xx ganham uma única nova tentativa imediata, e só quando a mensagem
 * tem chave de idempotência (sem ela o primeiro pedido pode ter sido aceito, e a pessoa receberia duas vezes).
 * 4xx e 429 são definitivos aqui.
 */
export function notifierSender(cfg: NotifierConfig): MailSender {
  return async (message: MailMessage) => {
    const key = message.idempotencyKey && validIdempotencyKey(message.idempotencyKey) ? message.idempotencyKey : undefined;
    const body = JSON.stringify({ para: [message.to], assunto: message.subject, texto: message.text, ...(message.html ? { html: message.html } : {}) });
    try {
      await post(cfg, body, key);
    } catch (err) {
      if (!(err instanceof RetryableError) || !key) throw err;
      await post(cfg, body, key);
    }
  };
}

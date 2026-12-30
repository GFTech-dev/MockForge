// Contrato da tela de entrar: os motivos com que o SSO devolve para o painel (/?erro=..., e o antigo /?sso_erro=...)
// e o texto de cada um. Texto da URL nunca vai para a tela: só código conhecido vira mensagem; o resto vira o aviso
// genérico. Sem dependências do React, para rodar no `node --test`.

/** Parâmetro do motivo na volta do SSO, e o nome antigo, que links e favoritos ainda podem trazer. */
export const ERROR_PARAMS = ['erro', 'sso_erro'] as const;

/** Nome do provedor quando a instância não diz outro (SSO_NAME no backend). */
export const DEFAULT_SSO_NAME = 'SSO';

const MESSAGES: Record<string, (sso: string) => string> = {
  sso: (sso) => `Não foi possível entrar pelo ${sso}. Tente de novo.`,
  'sso-expirado': () => 'O login demorou demais e expirou. Entre de novo.',
  'sso-indisponivel': (sso) => `O ${sso} está fora do ar agora. Tente de novo em alguns minutos.`,
  'sem-permissao': (sso) => `A sua conta do ${sso} não tem acesso ao MockForge.`,
  'email-nao-verificado': (sso) => `Confirme o seu e-mail no ${sso} e entre de novo.`,
  'conta-desativada': () => 'Esta conta foi desativada. Fale com um administrador.',
  'sem-conta': (sso) => `Não há usuário do MockForge com o e-mail da sua conta do ${sso}. Peça a um administrador para criar.`,
  'outra-conta': (sso) => `O e-mail da sua conta do ${sso} já pertence a um usuário do MockForge vinculado a outra conta do ${sso}.`,
  'conta-nao-confirmada': () =>
    'Já existe um usuário do MockForge com este e-mail, sem o e-mail confirmado. Entre com a senha dele e vincule o SSO em Ajustes & Conta, ou fale com um administrador.',
};

/** Códigos antigos que o backend mandava antes do contrato comum. */
const ALIASES: Record<string, string> = { email: 'email-nao-verificado' };

const own = (map: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(map, key);

type Message = (sso: string) => string;

/** Só chave própria da tabela vira função: nome vindo da URL nunca escolhe o que é chamado. */
const messageOf = (map: Record<string, Message>, code: string, fallback: Message): Message => {
  const found = new Map(Object.entries(map)).get(code);
  return typeof found === 'function' ? found : fallback;
};

/** O código conhecido para o valor da URL (ou "sso", o genérico). */
export function errorCode(raw: string): string {
  const code = own(ALIASES, raw) ? ALIASES[raw] : raw;
  return own(MESSAGES, code) ? code : 'sso';
}

/** O motivo na query string (`erro`, ou o antigo `sso_erro`), ou null. */
export function errorParam(search: string): string | null {
  const params = new URLSearchParams(search);
  for (const key of ERROR_PARAMS) {
    const value = params.get(key);
    if (value) return value;
  }
  return null;
}

/** Motivos com que o vínculo com o SSO (pessoa já logada, em Ajustes & Conta) volta sem ter vinculado (/?sso_vinculo=...). */
const LINK_MESSAGES: Record<string, (sso: string) => string> = {
  sso: (sso) => `Não foi possível vincular a conta ao ${sso}. Tente de novo.`,
  'sso-indisponivel': (sso) => `O ${sso} está fora do ar agora. Tente vincular de novo em alguns minutos.`,
  'sem-permissao': (sso) => `A sua conta do ${sso} não tem acesso ao MockForge.`,
  'email-nao-verificado': (sso) => `Confirme o seu e-mail no ${sso} e tente de novo.`,
  sessao: () => 'A sessão mudou no meio do caminho. Comece o vínculo de novo.',
  'ja-vinculado': (sso) => `Esta conta do ${sso} já está vinculada a outro usuário do MockForge.`,
  'outra-conta': (sso) => `Este usuário do MockForge já está vinculado a outra conta do ${sso}.`,
};

/** A mensagem para a volta do vínculo (código desconhecido vira o aviso genérico). */
export function linkError(raw: string, ssoName: string = DEFAULT_SSO_NAME): string {
  const code = own(ALIASES, raw) ? ALIASES[raw] : raw;
  return messageOf(LINK_MESSAGES, code, LINK_MESSAGES.sso)(ssoName || DEFAULT_SSO_NAME);
}

/** A mensagem da tela para a volta do SSO, ou '' quando não houve erro. */
export function loginError(search: string, ssoName: string = DEFAULT_SSO_NAME): string {
  const raw = errorParam(search);
  if (!raw) return '';
  return messageOf(MESSAGES, errorCode(raw), MESSAGES.sso)(ssoName || DEFAULT_SSO_NAME);
}

import { fakerPT_BR as faker } from '@faker-js/faker';

export type FieldPreset =
  | 'auto'
  | 'cnpj_formatted'
  | 'cnpj_numeric'
  | 'cpf_formatted'
  | 'cpf_numeric'
  | 'numeric_string'
  | 'alphanumeric_code'
  | 'uuid'
  | 'integer'
  | 'float'
  | 'email'
  | 'full_name'
  | 'company'
  | 'phone'
  | 'date_iso'
  | 'date_simple'
  | 'boolean';

/** Dígito verificador módulo 11 (regra da Receita Federal para CPF e CNPJ). */
function mod11Digit(digits: number[], weights: number[]): number {
  const sum = digits.reduce((acc, d, i) => acc + d * weights[i], 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Cargos para chaves como `cargo` e `profissao` (o jobTitle do faker em pt-BR monta frases sem sentido). */
export const CARGOS = [
  'Analista de Sistemas',
  'Analista Financeiro',
  'Assistente Administrativo',
  'Auxiliar de Logística',
  'Contador',
  'Coordenador de Vendas',
  'Desenvolvedor',
  'Designer',
  'Engenheiro de Software',
  'Gerente de Projetos',
  'Recepcionista',
  'Supervisor de Operações',
  'Técnico de Suporte',
  'Vendedor'
];

/** Departamentos de empresa para `departamento` e `setor`. */
export const DEPARTAMENTOS = ['Comercial', 'Financeiro', 'Jurídico', 'Logística', 'Marketing', 'Operações', 'Recursos Humanos', 'Tecnologia'];

/** Valor de salário com centavos. */
const salario = () => faker.number.float({ min: 1500, max: 25000, fractionDigits: 2 });

/** Nota de avaliação de 0 a 5, com uma casa. */
const nota = () => faker.number.float({ min: 0, max: 5, fractionDigits: 1 });

/**
 * Chaves coladas em minúsculas que casavam pelo pedaço e continuam valendo, agora separadas de propósito.
 * Primeiro as irregulares; depois núcleo + palavra conhecida (`clienteid`, `nomecliente`, `datacadastro`, `isdeleted`).
 */
const COMPOSTAS: Record<string, string[]> = {
  useragent: ['user', 'agent'],
  surname: ['sur', 'name'],
  datetime: ['date', 'time'],
  datahora: ['data', 'hora'],
  birthday: ['birth', 'day'],
  dateofbirth: ['date', 'of', 'birth'],
  accesstoken: ['access', 'token'],
  refreshtoken: ['refresh', 'token'],
  apitoken: ['api', 'token'],
  apikey: ['api', 'key'],
  phonenumber: ['phone', 'number'],
  emailaddress: ['email', 'address'],
  valortotal: ['valor', 'total']
};

const ENTIDADES = [
  'user', 'usuario', 'cliente', 'client', 'customer', 'pedido', 'order', 'produto', 'product', 'conta', 'account', 'empresa', 'company',
  'item', 'sessao', 'session', 'transacao', 'transaction', 'pessoa', 'person', 'parent', 'tenant', 'device', 'external', 'request',
  'categoria', 'category', 'loja', 'store', 'fornecedor', 'supplier', 'vendedor', 'seller', 'funcionario', 'employee', 'contato',
  'contact', 'endereco', 'address', 'autor', 'author', 'arquivo', 'file', 'host', 'pagamento', 'payment', 'evento', 'event'
];
const DEPOIS_DE_DATA = [
  'cadastro', 'criacao', 'inicio', 'fim', 'nascimento', 'emissao', 'vencimento', 'pagamento', 'atualizacao', 'alteracao', 'entrega',
  'envio', 'admissao', 'demissao', 'abertura', 'fechamento', 'created', 'updated', 'modified', 'start', 'end', 'birth', 'inicial', 'final'
];
const ANTES_DE_DATE = ['start', 'end', 'due', 'created', 'updated', 'modified', 'birth', 'expiry', 'expiration', 'issue', 'release', 'delivery', 'payment', 'order'];
const DEPOIS_DE_IS = [
  'active', 'admin', 'deleted', 'enabled', 'disabled', 'verified', 'valid', 'visible', 'hidden', 'public', 'private', 'new', 'open',
  'closed', 'default', 'locked', 'blocked', 'archived', 'published', 'read', 'paid', 'available', 'online', 'required', 'selected', 'checked'
];
const DEPOIS_DE_HAS = ['access', 'children', 'more', 'next', 'error', 'errors', 'permission', 'permissions', 'value', 'data', 'items', 'account'];

/** Núcleo no começo da palavra colada, com o que pode vir depois dele. */
const PREFIXOS: [string, string[]][] = [
  ['nome', [...ENTIDADES, 'completo', 'social', 'fantasia']],
  ['id', ENTIDADES],
  ['data', DEPOIS_DE_DATA],
  ['date', DEPOIS_DE_DATA],
  ['is', DEPOIS_DE_IS],
  ['has', DEPOIS_DE_HAS]
];

/** Núcleo no fim da palavra colada, com o que pode vir antes dele. */
const SUFIXOS: [string, string[]][] = [
  ['id', ENTIDADES],
  ['name', [...ENTIDADES, 'first', 'last', 'full', 'nick', 'display']],
  ['date', ANTES_DE_DATE],
  ['at', ['created', 'updated', 'deleted', 'expires', 'modified', 'processed', 'sent', 'published']],
  ['code', ['zip', 'postal', 'post', 'bar', 'qr', 'area', 'country', 'error', 'status', 'promo', 'coupon', 'cupom']]
];

function separaColada(w: string): string[] {
  if (COMPOSTAS[w]) return COMPOSTAS[w];
  for (const [nucleo, depois] of PREFIXOS) {
    if (w.startsWith(nucleo) && depois.includes(w.slice(nucleo.length))) return [nucleo, w.slice(nucleo.length)];
  }
  for (const [nucleo, antes] of SUFIXOS) {
    if (w.endsWith(nucleo) && antes.includes(w.slice(0, -nucleo.length))) return [w.slice(0, -nucleo.length), nucleo];
  }
  // `codigobarras`, `codigoproduto`: o código é sempre o começo
  if (w.startsWith('codigo') && w.length >= 'codigo'.length + 3) return ['codigo', w.slice('codigo'.length)];
  return [w];
}

/**
 * Palavras da chave, sem acento e em minúsculas, separadas por camelCase, sigla, `_`, `-` e espaço:
 * `valorTotal` -> [valor, total], `preço_unitário` -> [preco, unitario], `userID` -> [user, id], `username` -> [user, name].
 */
function wordsOf(key: string): string[] {
  return key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap(separaColada);
}

/** Texto de exemplo em português: acento ou palavra comum do português que não existe em inglês. */
const parecePortugues = (texto: unknown) =>
  typeof texto === 'string' && (/[ãõçáéíóúâêô]/i.test(texto) || /\b(de|da|dos|das|com|para|uma|pelo|pela|nao|foi|sucesso)\b/i.test(texto));

const maiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** Título curto em português ("Estojo de artista"), das listas de palavras do Faker pt-BR. */
const tituloPt = () => `${maiuscula(faker.word.noun())} de ${faker.word.noun()}`;

/** Frase curta em português ("Pontuar vela de mulher."), das listas de palavras do Faker pt-BR. */
const frasePt = () => `${maiuscula(faker.word.verb())} ${faker.word.noun()} de ${faker.word.noun()}.`;

/** Plurais que, com `total` ou `quantidade`, fazem da chave uma contagem. */
const CONTAVEIS = [
  'itens', 'items', 'avaliacoes', 'ratings', 'reviews', 'pedidos', 'orders', 'produtos', 'products', 'usuarios', 'users', 'clientes',
  'customers', 'registros', 'records', 'paginas', 'pages', 'resultados', 'results', 'comentarios', 'comments', 'visitas', 'visits',
  'acessos', 'curtidas', 'likes', 'seguidores', 'followers', 'parcelas', 'installments', 'arquivos', 'files', 'mensagens', 'messages',
  'tentativas', 'attempts', 'erros', 'errors'
];

const randomDigits = (length: number) => Array.from({ length }, () => faker.number.int({ min: 0, max: 9 }));
const allSame = (digits: number[]) => digits.every((d) => d === digits[0]);

/**
 * CNPJ válido (dígitos verificadores corretos), formatado ou só números.
 * Raiz aleatória de 8 dígitos + filial 0001.
 */
export function generateCNPJ(formatted: boolean = false): string {
  let base: number[];
  do {
    base = [...randomDigits(8), 0, 0, 0, 1];
  } while (allSame(base.slice(0, 8)));
  const d1 = mod11Digit(base, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = mod11Digit([...base, d1], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const digits = [...base, d1, d2].join('');

  if (!formatted) return digits;
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

/** CPF válido (dígitos verificadores corretos), formatado ou só números. */
export function generateCPF(formatted: boolean = false): string {
  let base: number[];
  do {
    base = randomDigits(9);
  } while (allSame(base));
  const d1 = mod11Digit(base, [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = mod11Digit([...base, d1], [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const digits = [...base, d1, d2].join('');

  if (!formatted) return digits;
  return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

/**
 * Executa o gerador para uma instrução explícita de override
 */
function generateValueFromPreset(preset: FieldPreset, valueHint?: any): any {
  switch (preset) {
    case 'cnpj_formatted':
      return generateCNPJ(true);
    case 'cnpj_numeric':
      return generateCNPJ(false);
    case 'cpf_formatted':
      return generateCPF(true);
    case 'cpf_numeric':
      return generateCPF(false);
    case 'numeric_string':
      return faker.string.numeric({ length: typeof valueHint === 'string' && valueHint ? valueHint.length : 6 });
    case 'alphanumeric_code':
      return faker.string.alphanumeric({ length: typeof valueHint === 'string' && valueHint ? valueHint.length : 10, casing: 'upper' });
    case 'uuid':
      return faker.string.uuid();
    case 'integer':
      return faker.number.int({ min: 100, max: 99999 });
    case 'float':
      return Number(faker.commerce.price({ min: 10, max: 2000 }));
    case 'email':
      return faker.internet.email().toLowerCase();
    case 'full_name':
      return faker.person.fullName();
    case 'company':
      return faker.company.name();
    case 'phone':
      return faker.phone.number();
    case 'date_iso':
      return faker.date.recent({ days: 30 }).toISOString();
    case 'date_simple':
      return faker.date.recent({ days: 30 }).toISOString().split('T')[0];
    case 'boolean':
      return faker.datatype.boolean();
    default:
      return undefined;
  }
}

/** Teto de valores gerados por chamada e de aninhamento: um array de N posições gera N cópias, recursivamente. */
export const MAX_GENERATED_VALUES = 20_000;
export const MAX_TEMPLATE_DEPTH = 20;

/** O modelo pediria valores demais (ou está aninhado demais) para gerar sem travar o servidor. */
export class TemplateTooLargeError extends Error {
  constructor() {
    super(`Modelo grande demais para gerar: o limite é de ${MAX_GENERATED_VALUES} valores e ${MAX_TEMPLATE_DEPTH} níveis de aninhamento. Reduza o tamanho dos arrays do modelo.`);
    this.name = 'TemplateTooLargeError';
  }
}

/** Orçamento de uma geração. Pode ser compartilhado por várias chamadas (ex.: preview com quantidade). */
export interface GenerationBudget {
  left: number;
}

export const newGenerationBudget = (values = MAX_GENERATED_VALUES): GenerationBudget => ({ left: values });

function spend(budget: GenerationBudget, depth: number) {
  if (depth > MAX_TEMPLATE_DEPTH || --budget.left < 0) throw new TemplateTooLargeError();
}

/**
 * Inferir inteligência de Faker a partir de uma chave e modelo fornecido pelo usuário
 */
function generateValueByKeyName(
  key: string,
  valueHint: any,
  overrides: Record<string, FieldPreset> | undefined,
  currentPath: string,
  budget: GenerationBudget,
  depth: number
): any {
  spend(budget, depth);
  const keyPath = currentPath ? `${currentPath}.${key}` : key;

  // Se houver um override manual cadastrado pelo usuário para este campo
  if (overrides && overrides[keyPath] && overrides[keyPath] !== 'auto') {
    const overrideVal = generateValueFromPreset(overrides[keyPath], valueHint);
    if (overrideVal !== undefined) return overrideVal;
  }

  // 1. Tratamento recursivo para Objetos e Arrays
  if (valueHint !== undefined && valueHint !== null) {
    if (Array.isArray(valueHint)) {
      const templateItem = valueHint[0] || { id: faker.string.uuid(), name: faker.person.fullName() };
      const count = valueHint.length > 0 ? valueHint.length : faker.number.int({ min: 1, max: 3 });
      return Array.from({ length: count }, () => generateMockFromTemplate(templateItem, overrides, keyPath, budget, depth + 1));
    }
    if (typeof valueHint === 'object') {
      return generateMockFromTemplate(valueHint, overrides, keyPath, budget, depth + 1);
    }
  }

  const isOriginalNumber = typeof valueHint === 'number';
  const isOriginalBoolean = typeof valueHint === 'boolean';

  // Todas as regras casam por palavra da chave, não por pedaço: `issuer` não é booleano, `android` não é id,
  // `candidata` não é data, `hostname` não é nome de pessoa, `imposto` não é posto, `border` não é pedido.
  const words = wordsOf(key);
  const firstWord = words[0] ?? '';
  const lastWord = words[words.length - 1] ?? '';
  const has = (...termos: string[]) => words.some((w) => termos.includes(w));
  // Siglas que não aparecem dentro de outras palavras valem também coladas (`cpfcnpj`, `useremail`).
  const hasSigla = (sigla: string) => words.some((w) => w.startsWith(sigla) || w.endsWith(sigla));

  const isSalaryKey = words.some((w) => w.startsWith('salario') || w === 'salary');
  // Preço: `valorTotal` e `subtotal` são preço; `avaliacoes`, `intervalo` e `validade` não.
  const hasMoneyWord =
    has('val', 'imposto', 'impostos') ||
    words.some((w) => w.startsWith('valor') || w.startsWith('value') || w.startsWith('preco') || w.startsWith('price') || w.startsWith('amount'));
  const isPriceKey = hasMoneyWord || words.some((w) => w.includes('total'));
  // Nota de avaliação: `avaliacao`, `avaliacoes`, `rating` em qualquer posição; `nota` só no fim (`notaFiscal` não é nota).
  const isRatingKey = has('avaliacao', 'avaliacoes', 'rating', 'ratings') || lastWord === 'nota';
  // Contagem (`totalAvaliacoes`, `quantidadeTotal`, `totalItens`): inteiro, não preço nem nota. `valorTotalItens` continua preço.
  const isQuantityWord = has('quantidade', 'qtd', 'qtde', 'quantity', 'qty', 'count', 'contagem', 'numero', 'num', 'number');
  const isCountKey =
    !hasMoneyWord && ((has('total') && (isQuantityWord || has(...CONTAVEIS))) || (isQuantityWord && has(...CONTAVEIS)));

  // CNPJ / CPF: segue o formato do exemplo (com máscara se o exemplo tiver pontuação)
  const looksFormatted = typeof valueHint === 'string' && /[.\-/]/.test(valueHint);
  if (hasSigla('cnpj')) {
    return generateCNPJ(looksFormatted);
  }

  if (hasSigla('cpf')) {
    return generateCPF(looksFormatted);
  }

  // UUID, Senha, Token
  if (
    has('senha', 'senhas', 'password', 'passwords', 'token', 'tokens', 'secret', 'secrets') ||
    hasSigla('uuid') ||
    (typeof valueHint === 'string' && valueHint.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i))
  ) {
    return faker.string.uuid();
  }

  // IDs: `id`, `userId`, `user_id`, `idCliente`
  if (lastWord === 'id' || firstWord === 'id') {
    if (isOriginalNumber) {
      return faker.number.int({ min: 1, max: 99999 });
    }
    return faker.string.uuid();
  }

  // Datas
  const isBirthField = has('nascimento', 'birth');
  const isDateField = isBirthField || has('data', 'datas', 'date', 'dates', 'created', 'updated', 'update', 'timestamp', 'expires');

  if (isDateField) {
    if (isBirthField) {
      return faker.date.birthdate({ min: 18, max: 65, mode: 'age' }).toISOString().split('T')[0];
    }
    return faker.date.recent({ days: 30 }).toISOString();
  }

  // Se o valor de origem for Number
  if (isOriginalNumber) {
    if (isCountKey) {
      return faker.number.int({ min: 0, max: 1000 });
    }
    if (has('agencia', 'agencias', 'agency', 'agencies')) {
      return faker.number.int({ min: 1000, max: 9999 });
    }
    if (has('posto', 'postos')) {
      return faker.number.int({ min: 100, max: 9999 });
    }
    if (has('bdn', 'codigo', 'codigos', 'code', 'codes', 'num', 'nums', 'number', 'numbers') || words.some((w) => w.startsWith('numer'))) {
      return faker.number.int({ min: 10000, max: 9999999 });
    }
    if (isPriceKey) {
      return Number(faker.commerce.price({ min: 10, max: 2000 }));
    }
    if (isRatingKey) {
      return Number.isInteger(valueHint) ? faker.number.int({ min: 0, max: 5 }) : nota();
    }
    if (isSalaryKey) {
      return salario();
    }
    return faker.number.int({ min: 100, max: 99999 });
  }

  // Booleans: `isActive`, `hasAccess`, `ativo`, `inativo`, `isento`; `issuer`, `isbn`, `hash` e `ativos` (bens) não
  if (
    isOriginalBoolean ||
    firstWord === 'is' ||
    firstWord === 'has' ||
    has('ativo', 'ativa', 'inativo', 'inativa', 'active', 'inactive', 'isento', 'isenta')
  ) {
    return faker.datatype.boolean();
  }

  // E-mail
  if (hasSigla('email')) {
    return faker.internet.email().toLowerCase();
  }

  // User agent do navegador (`userAgent`), que não é nome de pessoa
  if (has('user') && has('agent')) {
    return faker.internet.userAgent();
  }

  // Nomes: `nome`, `name`, `userName`, `autor` e `user` no fim da chave; o resto da chave diz de quê é o nome
  if (
    has('nome', 'nomes', 'name', 'names', 'sobrenome', 'sobrenomes', 'autor', 'autores', 'coautor', 'author', 'authors') ||
    lastWord === 'user' ||
    lastWord === 'users'
  ) {
    if (has('empresa', 'company', 'fantasia')) return faker.company.name();
    if (has('arquivo', 'file')) return faker.system.fileName();
    if (has('host', 'dominio', 'domain')) return faker.internet.domainName();
    if (has('produto', 'product')) return faker.commerce.productName();
    return faker.person.fullName();
  }

  // Telefones
  if (has('telefone', 'telefones', 'phone', 'phones', 'celular', 'celulares')) {
    return faker.phone.number();
  }

  // Códigos de Pedido / GTV / autorização
  if (has('pedido', 'pedidos', 'order', 'orders', 'gtv', 'transacao', 'transacoes', 'protocolo', 'protocolos', 'autorizacao')) {
    return faker.string.alphanumeric({ length: typeof valueHint === 'string' && valueHint ? valueHint.length : 10, casing: 'upper' });
  }

  // Salário em texto: com centavos, no formato "4523.10"
  if (isSalaryKey) {
    return salario().toFixed(2);
  }

  // Nota de avaliação em texto numérico ("4.3"); um texto livre (o comentário da avaliação) não vira nota
  if (isRatingKey && typeof valueHint === 'string' && /^\d+([.,]\d+)?$/.test(valueHint)) {
    return nota().toFixed(1);
  }

  // Status e situação em texto: um enum inventado seria pior que o próprio exemplo ("APROVADO")
  if (has('status', 'situacao') && typeof valueHint === 'string') {
    return valueHint;
  }

  // Título, mensagem, descrição e observação: frase curta em português se a chave ou o exemplo forem em português;
  // em inglês com exemplo em inglês, continua o texto genérico do fim
  const textoPt = ['titulo', 'mensagem', 'descricao', 'observacao', 'observacoes'];
  const textoEn = ['title', 'message', 'description'];
  const ehTexto = (termos: string[]) => termos.includes(firstWord) || termos.includes(lastWord);
  if (ehTexto(textoPt) || (ehTexto(textoEn) && parecePortugues(valueHint))) {
    return firstWord === 'titulo' || lastWord === 'titulo' || firstWord === 'title' || lastWord === 'title' ? tituloPt() : frasePt();
  }

  // Cargo, departamento, categoria e endereço: pela última palavra da chave (`enderecoCep` é CEP; `estadoCivil` não é estado)

  if (['cargo', 'profissao', 'ocupacao', 'occupation'].includes(lastWord)) {
    return faker.helpers.arrayElement(CARGOS);
  }

  if (lastWord === 'departamento' || lastWord === 'setor') {
    return faker.helpers.arrayElement(DEPARTAMENTOS);
  }

  if (lastWord === 'categoria') {
    return faker.commerce.department();
  }

  if (['cidade', 'municipio', 'city'].includes(lastWord)) {
    return faker.location.city();
  }

  if (lastWord === 'uf' || lastWord === 'estado') {
    const sigla = lastWord === 'uf' || (typeof valueHint === 'string' && valueHint.length === 2);
    return faker.location.state({ abbreviated: sigla });
  }

  if (['cep', 'zipcode', 'zip', 'postalcode'].includes(lastWord) || ['zipcode', 'postalcode'].includes(words.slice(-2).join(''))) {
    const cep = faker.location.zipCode('#####-###');
    return typeof valueHint === 'string' && /^\d{8}$/.test(valueHint) ? cep.replace('-', '') : cep;
  }

  if (lastWord === 'endereco') {
    return `${faker.location.street()}, ${faker.location.buildingNumber()}`;
  }

  if (['logradouro', 'rua', 'street'].includes(lastWord)) {
    return faker.location.street();
  }

  if (lastWord === 'bairro' || lastWord === 'neighborhood') {
    return `${faker.helpers.arrayElement(['Jardim', 'Vila', 'Parque', 'Residencial'])} ${faker.person.lastName()}`;
  }

  if (lastWord === 'complemento') {
    return faker.location.secondaryAddress();
  }

  if (lastWord === 'pais' || lastWord === 'country') {
    return faker.location.country();
  }

  // Exemplo com data (ex.: processadoEm: "2026-08-03T15:30:00.000Z"): data recente no mesmo formato
  if (typeof valueHint === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}|$)/.test(valueHint)) {
    const data = faker.date.recent({ days: 30 }).toISOString();
    return valueHint.length === 10 ? data.split('T')[0] : data;
  }

  // Código em texto (ex.: codigoItem: "ITEM-001"): mesmo tamanho; só dígitos se o exemplo for só dígitos
  if (words.includes('codigo') || words.includes('code')) {
    const length = typeof valueHint === 'string' && valueHint ? valueHint.length : 10;
    return typeof valueHint === 'string' && /^\d+$/.test(valueHint)
      ? faker.string.numeric({ length })
      : faker.string.alphanumeric({ length, casing: 'upper' });
  }

  // ISBN e hash: antes caíam no booleano por começarem com "is" e "has"
  if (has('isbn')) {
    return faker.commerce.isbn();
  }

  if (has('hash')) {
    const length = typeof valueHint === 'string' && /^[0-9a-f]+$/i.test(valueHint) ? valueHint.length : 64;
    return faker.string.hexadecimal({ length, casing: 'lower', prefix: '' });
  }

  // Fallback padrão se for String
  return faker.lorem.words({ min: 1, max: 3 });
}

/**
 * Gera um objeto mockado completo a partir de um modelo/template e overrides de campos.
 * Lança TemplateTooLargeError quando o modelo passa do orçamento de valores ou de aninhamento.
 */
export function generateMockFromTemplate(
  template: any,
  overrides?: Record<string, FieldPreset>,
  currentPath: string = '',
  budget: GenerationBudget = newGenerationBudget(),
  depth: number = 0
): any {
  spend(budget, depth);
  if (!template || typeof template !== 'object') {
    return { id: faker.string.uuid(), title: faker.lorem.sentence() };
  }

  if (Array.isArray(template)) {
    const sampleItem = template[0] || { id: 1, name: 'Item Example' };
    const count = template.length > 0 ? template.length : faker.number.int({ min: 1, max: 3 });
    return Array.from({ length: count }, () => generateMockFromTemplate(sampleItem, overrides, currentPath, budget, depth + 1));
  }

  const result: Record<string, any> = {};

  for (const [key, val] of Object.entries(template)) {
    result[key] = generateValueByKeyName(key, val, overrides, currentPath, budget, depth);
  }

  return result;
}

/**
 * Extrai a lista plana de todos os campos de um modelo JSON
 */
export function extractFieldsFromSchema(template: any, parentPath: string = ''): Array<{ path: string; key: string; sampleValue: any; detectedType: string }> {
  if (!template || typeof template !== 'object') return [];

  const targetObj = Array.isArray(template) ? template[0] : template;
  if (!targetObj || typeof targetObj !== 'object') return [];

  let fields: Array<{ path: string; key: string; sampleValue: any; detectedType: string }> = [];

  for (const [key, val] of Object.entries(targetObj)) {
    const currentPath = parentPath ? `${parentPath}.${key}` : key;
    let detectedType: string = typeof val;

    if (val === null) detectedType = 'null';
    else if (Array.isArray(val)) detectedType = 'array';

    fields.push({
      path: currentPath,
      key,
      sampleValue: val,
      detectedType
    });

    if (val !== null && typeof val === 'object') {
      const nested = extractFieldsFromSchema(val, currentPath);
      fields = fields.concat(nested);
    }
  }

  return fields;
}

/**
 * Parsear entrada do usuário
 */
export function parseUserSchema(input: string | object): any {
  if (typeof input === 'object') return input;
  try {
    return JSON.parse(input);
  } catch (err) {
    return {
      id: "uuid",
      nome: "Nome Exemplo",
      email: "email@exemplo.com",
      ativo: true,
      criadoEm: "2026-01-01T00:00:00.000Z"
    };
  }
}

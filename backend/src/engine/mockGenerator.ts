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

/** Palavras da chave, sem acento e em minúsculas: `valorTotal` -> [valor, total], `preço_unitário` -> [preco, unitario]. */
function wordsOf(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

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

  const lowerKey = key.toLowerCase();
  const isOriginalNumber = typeof valueHint === 'number';
  const isOriginalBoolean = typeof valueHint === 'boolean';
  const isSalaryKey = lowerKey.includes('salario') || lowerKey.includes('salário') || lowerKey.includes('salary');
  const words = wordsOf(key);
  const lastWord = words[words.length - 1] ?? '';
  // Preço por palavra, não por pedaço: `valorTotal` e `subtotal` são preço; `avaliacoes`, `intervalo` e `validade` não.
  const isPriceKey = words.some(
    (w) => w === 'val' || w.startsWith('valor') || w.startsWith('value') || w.startsWith('preco') || w.startsWith('price') || w.startsWith('amount') || w.includes('total')
  );
  // Nota de avaliação: `avaliacao`, `avaliacoes`, `rating` em qualquer posição; `nota` só no fim (`notaFiscal` não é nota).
  const isRatingKey = words.some((w) => ['avaliacao', 'avaliacoes', 'rating', 'ratings'].includes(w)) || lastWord === 'nota';

  // CNPJ / CPF: segue o formato do exemplo (com máscara se o exemplo tiver pontuação)
  const looksFormatted = typeof valueHint === 'string' && /[.\-/]/.test(valueHint);
  if (lowerKey.includes('cnpj')) {
    return generateCNPJ(looksFormatted);
  }

  if (lowerKey.includes('cpf')) {
    return generateCPF(looksFormatted);
  }

  // UUID, Senha, Token
  if (
    lowerKey.includes('senha') ||
    lowerKey.includes('password') ||
    lowerKey.includes('token') ||
    lowerKey.includes('secret') ||
    lowerKey.includes('uuid') ||
    (typeof valueHint === 'string' && valueHint.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i))
  ) {
    return faker.string.uuid();
  }

  // IDs
  if (lowerKey === 'id' || lowerKey.endsWith('_id') || lowerKey.endsWith('id')) {
    if (isOriginalNumber) {
      return faker.number.int({ min: 1, max: 99999 });
    }
    return faker.string.uuid();
  }

  // Datas
  const isDateField =
    lowerKey.includes('data') ||
    lowerKey.includes('date') ||
    lowerKey.includes('created') ||
    lowerKey.includes('updated') ||
    lowerKey.includes('timestamp') ||
    lowerKey.includes('nascimento') ||
    lowerKey.includes('birth') ||
    lowerKey.includes('expires');

  if (isDateField) {
    if (lowerKey.includes('nascimento') || lowerKey.includes('birth')) {
      return faker.date.birthdate({ min: 18, max: 65, mode: 'age' }).toISOString().split('T')[0];
    }
    return faker.date.recent({ days: 30 }).toISOString();
  }

  // Se o valor de origem for Number
  if (isOriginalNumber) {
    if (lowerKey.includes('agencia') || lowerKey.includes('agency')) {
      return faker.number.int({ min: 1000, max: 9999 });
    }
    if (lowerKey.includes('posto')) {
      return faker.number.int({ min: 100, max: 9999 });
    }
    if (lowerKey.includes('bdn') || lowerKey.includes('codigo') || lowerKey.includes('code') || lowerKey.includes('num')) {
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

  // Booleans
  if (isOriginalBoolean || lowerKey.includes('ativo') || lowerKey.includes('active') || lowerKey.startsWith('is') || lowerKey.startsWith('has')) {
    return faker.datatype.boolean();
  }

  // E-mail
  if (lowerKey.includes('email')) {
    return faker.internet.email().toLowerCase();
  }

  // Nomes
  if (lowerKey.includes('nome') || lowerKey.includes('name') || lowerKey.includes('autor') || lowerKey.includes('user')) {
    if (lowerKey.includes('empresa') || lowerKey.includes('company')) return faker.company.name();
    return faker.person.fullName();
  }

  // Telefones
  if (lowerKey.includes('telefone') || lowerKey.includes('phone') || lowerKey.includes('celular')) {
    return faker.phone.number();
  }

  // Códigos de Pedido / GTV
  if (lowerKey.includes('pedido') || lowerKey.includes('order') || lowerKey.includes('gtv') || lowerKey.includes('transacao') || lowerKey.includes('protocolo')) {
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

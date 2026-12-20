import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fakerPT_BR as f } from '@faker-js/faker';
import { CARGOS, DEPARTAMENTOS, generateCNPJ, generateCPF, generateMockFromTemplate } from '../src/engine/mockGenerator';

/**
 * Caracterização das regras do gerador por chave: para cada chave, com a mesma semente, o valor gerado tem de ser
 * exatamente o do gerador esperado. Assim a tabela mostra qual regra cada chave pega, e não só o formato do valor.
 */
const GERA: Record<string, (exemplo: any) => unknown> = {
  uuid: () => f.string.uuid(),
  idNumero: () => f.number.int({ min: 1, max: 99999 }),
  cpfNumeros: () => generateCPF(false),
  cpfMascara: () => generateCPF(true),
  cnpjNumeros: () => generateCNPJ(false),
  cnpjMascara: () => generateCNPJ(true),
  dataHora: () => f.date.recent({ days: 30 }).toISOString(),
  dia: () => f.date.recent({ days: 30 }).toISOString().split('T')[0],
  nascimento: () => f.date.birthdate({ min: 18, max: 65, mode: 'age' }).toISOString().split('T')[0],
  agencia: () => f.number.int({ min: 1000, max: 9999 }),
  posto: () => f.number.int({ min: 100, max: 9999 }),
  codigoNumero: () => f.number.int({ min: 10000, max: 9999999 }),
  preco: () => Number(f.commerce.price({ min: 10, max: 2000 })),
  inteiro: () => f.number.int({ min: 100, max: 99999 }),
  salario: () => f.number.float({ min: 1500, max: 25000, fractionDigits: 2 }),
  nota: () => f.number.float({ min: 0, max: 5, fractionDigits: 1 }),
  notaInteira: () => f.number.int({ min: 0, max: 5 }),
  booleano: () => f.datatype.boolean(),
  email: () => f.internet.email().toLowerCase(),
  nome: () => f.person.fullName(),
  empresa: () => f.company.name(),
  telefone: () => f.phone.number(),
  codigo: (exemplo) => f.string.alphanumeric({ length: typeof exemplo === 'string' && exemplo ? exemplo.length : 10, casing: 'upper' }),
  cargo: () => f.helpers.arrayElement(CARGOS),
  departamento: () => f.helpers.arrayElement(DEPARTAMENTOS),
  categoria: () => f.commerce.department(),
  cidade: () => f.location.city(),
  uf: () => f.location.state({ abbreviated: true }),
  cep: () => f.location.zipCode('#####-###'),
  endereco: () => `${f.location.street()}, ${f.location.buildingNumber()}`,
  bairro: () => `${f.helpers.arrayElement(['Jardim', 'Vila', 'Parque', 'Residencial'])} ${f.person.lastName()}`,
  complemento: () => f.location.secondaryAddress(),
  pais: () => f.location.country(),
  latim: () => f.lorem.words({ min: 1, max: 3 })
};

/** Gera a chave sozinha com a semente e compara com o gerador esperado, para três sementes. */
function confereRegra(chave: string, exemplo: unknown, tipo: string) {
  for (const semente of [11, 22, 33]) {
    f.seed(semente);
    const gerado = generateMockFromTemplate({ [chave]: exemplo })[chave];
    f.seed(semente);
    const esperado = GERA[tipo](exemplo);
    assert.deepEqual(gerado, esperado, `${chave} (${JSON.stringify(exemplo)}) deveria gerar ${tipo}, gerou ${JSON.stringify(gerado)}`);
  }
}

/**
 * Chaves reais: dos mocks de exemplo, do README, da landing e as formas comuns em português e inglês.
 * [chave, valor de exemplo, regra que pega hoje]
 */
const LEGITIMAS: [string, unknown, string][] = [
  // ids
  ['id', 'uuid', 'uuid'], ['id', 1, 'idNumero'], ['ID', 'x', 'uuid'], ['_id', 'x', 'uuid'], ['userId', 'x', 'uuid'], ['user_id', 'x', 'uuid'],
  ['userID', 'x', 'uuid'], ['orderId', 'x', 'uuid'], ['pedidoId', 'uuid', 'uuid'], ['customer_id', 5, 'idNumero'], ['clienteId', 7, 'idNumero'],
  // uuid, senha e token
  ['uuid', 'x', 'uuid'], ['token', 'x', 'uuid'], ['accessToken', 'x', 'uuid'], ['tokenConexao', '123e4567-e89b-12d3-a456-426614174000', 'uuid'],
  ['secret', 'x', 'uuid'], ['clientSecret', 'x', 'uuid'], ['senha', 'x', 'uuid'], ['password', 'x', 'uuid'],
  // documentos
  ['cpf', '000.000.000-00', 'cpfMascara'], ['cpf', '00000000000', 'cpfNumeros'], ['cnpj', '00.000.000/0001-00', 'cnpjMascara'],
  ['cnpjEmpresa', '00000000000191', 'cnpjNumeros'], ['cpfCliente', '00000000000', 'cpfNumeros'],
  // datas
  ['createdAt', '2026-01-01T00:00:00.000Z', 'dataHora'], ['updatedAt', 'x', 'dataHora'], ['created_at', 'x', 'dataHora'], ['dataAtendimento', '2026-08-01T10:00:00.000Z', 'dataHora'],
  ['dataAdmissao', '2024-03-15T08:00:00.000Z', 'dataHora'], ['data', '2026-01-01', 'dataHora'], ['date', 'x', 'dataHora'], ['timestamp', 1700000000, 'dataHora'],
  ['expiresAt', 'x', 'dataHora'], ['lastUpdated', 'x', 'dataHora'], ['processadoEm', '2026-08-03T15:30:00.000Z', 'dataHora'], ['vencimento', '2026-08-03', 'dia'],
  ['dataNascimento', '1990-05-10', 'nascimento'], ['birthDate', 'x', 'nascimento'], ['birthday', 'x', 'nascimento'], ['data_nascimento', 'x', 'nascimento'],
  // booleanos
  ['isActive', true, 'booleano'], ['is_active', 'x', 'booleano'], ['isAdmin', 'x', 'booleano'], ['hasAccess', true, 'booleano'], ['hasChildren', 'x', 'booleano'],
  ['ativo', true, 'booleano'], ['ativo', 'S', 'booleano'], ['inativo', 'x', 'booleano'], ['active', 'sim', 'booleano'], ['emEstoque', true, 'booleano'],
  // e-mail, nomes e telefone
  ['email', 'a@b.c', 'email'], ['userEmail', 'x', 'email'],
  ['nome', 'João da Silva', 'nome'], ['name', 'x', 'nome'], ['username', 'x', 'nome'], ['userName', 'x', 'nome'], ['user_name', 'x', 'nome'],
  ['fullName', 'x', 'nome'], ['firstName', 'x', 'nome'], ['lastName', 'x', 'nome'], ['nomeCompleto', 'x', 'nome'], ['nomeCliente', 'x', 'nome'],
  ['nomeUsuario', 'x', 'nome'], ['user', 'x', 'nome'], ['autor', 'x', 'nome'], ['nomeAutor', 'x', 'nome'],
  ['nomeEmpresa', 'Loja Exemplo', 'empresa'], ['companyName', 'x', 'empresa'], ['empresaNome', 'x', 'empresa'],
  ['telefone', 'x', 'telefone'], ['phone', 'x', 'telefone'], ['phoneNumber', 'x', 'telefone'], ['celular', 'x', 'telefone'], ['telefoneCelular', 'x', 'telefone'],
  // códigos de pedido em texto
  ['numeroPedido', 'PED-2026-0001', 'codigo'], ['pedido', 'x', 'codigo'], ['orderNumber', 'A1', 'codigo'], ['protocolo', 'P-1', 'codigo'],
  ['transacao', 'x', 'codigo'], ['codigoItem', 'ITEM-001', 'codigo'], ['code', 'AB12', 'codigo'], ['codigo', 'X9', 'codigo'],
  // números
  ['codigoAgencia', 1001, 'agencia'], ['agencia', 1, 'agencia'], ['codigoPosto', 501, 'posto'], ['posto', 1, 'posto'],
  ['numero', 1, 'codigoNumero'], ['numeroConta', 1, 'codigoNumero'], ['codigo', 1, 'codigoNumero'], ['code', 1, 'codigoNumero'], ['zipCode', 12345, 'codigoNumero'],
  ['valor', 1, 'preco'], ['valorTotal', 450.9, 'preco'], ['valorUnitario', 150, 'preco'], ['valorLimite', 5000, 'preco'], ['valorSalario', 1, 'preco'],
  ['preco', 5999.99, 'preco'], ['price', 1, 'preco'], ['unitPrice', 1, 'preco'], ['amount', 1, 'preco'], ['total', 1, 'preco'], ['subtotal', 1, 'preco'], ['value', 1, 'preco'],
  ['quantidade', 3, 'inteiro'], ['idade', 30, 'inteiro'], ['estoque', 10, 'inteiro'],
  ['salario', 8500.5, 'salario'], ['salary', 1, 'salario'], ['avaliacoes', 4.8, 'nota'], ['rating', 4, 'notaInteira'],
  // texto com regra pela última palavra
  ['cargo', 'Desenvolvedor Full Stack', 'cargo'], ['departamento', 'Tecnologia', 'departamento'], ['categoria', 'Eletrônicos', 'categoria'],
  ['cidade', 'x', 'cidade'], ['uf', 'x', 'uf'], ['estado', 'SP', 'uf'], ['cep', '00000-000', 'cep'], ['zipCode', '00000-000', 'cep'], ['enderecoCep', '00000-000', 'cep'],
  ['endereco', 'x', 'endereco'], ['bairro', 'x', 'bairro'], ['complemento', 'x', 'complemento'], ['pais', 'x', 'pais'],
  // sem regra: texto genérico
  ['apelido', 'x', 'latim'], ['estadoCivil', 'x', 'latim']
];

describe('regras do gerador por chave: chaves legítimas', () => {
  before(() => f.setDefaultRefDate('2026-12-20T12:00:00.000Z'));
  after(() => {
    f.setDefaultRefDate();
    f.seed();
  });

  for (const [chave, exemplo, tipo] of LEGITIMAS) {
    it(`${chave} = ${JSON.stringify(exemplo)} -> ${tipo}`, () => confereRegra(chave, exemplo, tipo));
  }
});

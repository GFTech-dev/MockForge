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
  latim: () => f.lorem.words({ min: 1, max: 3 }),
  arquivo: () => f.system.fileName(),
  dominio: () => f.internet.domainName(),
  produto: () => f.commerce.productName(),
  userAgent: () => f.internet.userAgent(),
  isbn: () => f.commerce.isbn(),
  hash: (exemplo) => f.string.hexadecimal({ length: typeof exemplo === 'string' && /^[0-9a-f]+$/i.test(exemplo) ? exemplo.length : 64, casing: 'lower', prefix: '' }),
  contagem: () => f.number.int({ min: 0, max: 1000 }),
  exemplo: (exemplo) => exemplo,
  tituloPt: () => { const n = f.word.noun(); return `${n.charAt(0).toUpperCase() + n.slice(1)} de ${f.word.noun()}`; },
  frasePt: () => { const v = f.word.verb(); return `${v.charAt(0).toUpperCase() + v.slice(1)} ${f.word.noun()} de ${f.word.noun()}.`; }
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
  ['apelido', 'x', 'latim'], ['estadoCivil', 'x', 'latim'], ['razaoSocial', 'x', 'latim'],
  // outras formas reais: plurais, siglas, maiúsculas e palavras coladas em minúsculas
  ['sobrenome', 'x', 'nome'], ['surname', 'x', 'nome'], ['autores', 'x', 'nome'], ['coautor', 'x', 'nome'], ['NomeCliente', 'x', 'nome'],
  ['nome_completo', 'x', 'nome'], ['fullname', 'x', 'nome'], ['firstname', 'x', 'nome'], ['nickname', 'x', 'nome'], ['nomecliente', 'x', 'nome'],
  ['nomeusuario', 'x', 'nome'], ['isento', 'x', 'booleano'], ['isenta', 'x', 'booleano'], ['isVerified', 'x', 'booleano'], ['isdeleted', 'x', 'booleano'],
  ['isactive', 'x', 'booleano'], ['hasMore', 'x', 'booleano'], ['hasmore', 'x', 'booleano'], ['hasaccess', 'x', 'booleano'],
  ['clienteid', 'x', 'uuid'], ['productid', 'x', 'uuid'], ['pedidoid', 'x', 'uuid'], ['customerid', 3, 'idNumero'], ['userid', 'x', 'uuid'],
  ['datacadastro', 'x', 'dataHora'], ['datecreated', 'x', 'dataHora'], ['datainicio', 'x', 'dataHora'], ['DATA_CADASTRO', 'x', 'dataHora'],
  ['createdat', 'x', 'dataHora'], ['expiresIn', 3600, 'dataHora'], ['lastUpdate', 'x', 'dataHora'], ['dateOfBirth', 'x', 'nascimento'],
  ['datanascimento', 'x', 'nascimento'], ['birthdate', 'x', 'nascimento'],
  ['passwordHash', 'x', 'uuid'], ['secretKey', 'x', 'uuid'], ['tokens', 'x', 'uuid'], ['CPFCliente', 'x', 'cpfNumeros'],
  ['customeremail', 'x', 'email'], ['emails', 'x', 'email'], ['telefones', 'x', 'telefone'], ['phones', 'x', 'telefone'],
  ['agencias', 1, 'agencia'], ['codigobarras', 1, 'codigoNumero'], ['nums', 1, 'codigoNumero'], ['numeros', 1, 'codigoNumero'],
  ['numeroCartao', 1, 'codigoNumero'], ['statusCode', 200, 'codigoNumero'], ['httpStatus', 200, 'inteiro'], ['valorTotalItens', 1, 'preco'],
  ['totalVendas', 1, 'preco'], ['orderItems', 'x', 'codigo']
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

/**
 * Chaves que casavam por pedaço de palavra (ou que faltavam) e o que passam a gerar.
 * [chave, valor de exemplo, regra que pegava antes, regra que pega agora]
 */
const CORRIGIDAS: [string, unknown, string, string][] = [
  // booleano por "is", "has" ou "ativo" no meio da chave
  ['issuer', 'https://auth.exemplo.com', 'booleano', 'latim'], ['isbn', '978-85-359-0277-5', 'booleano', 'isbn'], ['hash', 'a1b2c3', 'booleano', 'hash'],
  ['ativos', 'x', 'booleano', 'latim'], ['emailCorporativo', 'x', 'booleano', 'email'], ['ativa', 'x', 'latim', 'booleano'],
  // id por terminar em "id"; e o id no começo da chave, que faltava
  ['paid', 'x', 'uuid', 'latim'], ['paid', 100, 'idNumero', 'inteiro'], ['valid', 'x', 'uuid', 'latim'], ['android', '14', 'uuid', 'latim'],
  ['idCliente', 7, 'inteiro', 'idNumero'], ['idCliente', 'x', 'latim', 'uuid'],
  // uuid por "secret" e data por "data" no meio da palavra
  ['secretaria', 'Financeiro', 'uuid', 'latim'], ['candidata', 'Maria', 'dataHora', 'latim'],
  // nome de pessoa por "name", "nome", "user" ou "autor" no meio
  ['filename', 'a.txt', 'nome', 'arquivo'], ['nomeArquivo', 'a.txt', 'nome', 'arquivo'], ['hostname', 'x', 'nome', 'dominio'], ['userAgent', 'x', 'nome', 'userAgent'],
  ['autorizacao', 'AUT123', 'nome', 'codigo'], ['nomeProduto', 'x', 'nome', 'produto'], ['nomeFantasia', 'x', 'nome', 'empresa'],
  // posto por "posto" dentro de imposto e composto
  ['imposto', 10, 'posto', 'preco'], ['valorImposto', 10, 'posto', 'preco'], ['composto', 10, 'posto', 'inteiro'],
  // pedido por "order" dentro de border; telefone por "phone" dentro de smartphone
  ['border', '1px', 'codigo', 'latim'], ['smartphone', 'x', 'telefone', 'latim'],
  // código numérico por "num" ou "code" no meio
  ['aluminum', 1, 'codigoNumero', 'inteiro'], ['enum', 1, 'codigoNumero', 'inteiro'], ['unicode', 1, 'codigoNumero', 'inteiro'], ['encodedSize', 1, 'codigoNumero', 'inteiro'],
  // contagem de avaliações caía no preço por "total"
  ['totalAvaliacoes', 120, 'preco', 'contagem'],
  // nome, booleano e id: o mesmo erro em outras chaves
  ['userRole', 'x', 'nome', 'latim'], ['administrativo', 'x', 'booleano', 'latim'], ['author', 'x', 'latim', 'nome'],
  ['idPedido', 'x', 'codigo', 'uuid'], ['ID_CLIENTE', 'x', 'latim', 'uuid'], ['valorTotalImpostos', 1, 'posto', 'preco'],
  // contagens que caíam no preço por "total" ou na nota por "avaliacoes"
  ['totalItens', 3, 'preco', 'contagem'], ['quantidadeTotal', 3, 'preco', 'contagem'], ['qtdTotal', 3, 'preco', 'contagem'],
  ['quantidadeAvaliacoes', 10, 'notaInteira', 'contagem'],
  // texto que saía em latim nos mocks de exemplo
  ['status', 'APROVADO', 'latim', 'exemplo'], ['situacao', 'EM_ANALISE', 'latim', 'exemplo'],
  ['titulo', 'Smartphone Galaxy S24 Ultra 512GB', 'latim', 'tituloPt'], ['mensagem', 'Pedido processado com sucesso na gateway.', 'latim', 'frasePt'],
  ['descricao', 'x', 'latim', 'frasePt'], ['observacao', 'x', 'latim', 'frasePt'], ['message', 'Pedido aprovado com sucesso', 'latim', 'frasePt'],
  ['description', 'Descrição do produto', 'latim', 'frasePt'], ['message', 'Order processed', 'latim', 'latim'], ['title', 'New order', 'latim', 'latim']
];

describe('regras do gerador por chave: chaves corrigidas', () => {
  before(() => f.setDefaultRefDate('2026-12-20T12:00:00.000Z'));
  after(() => {
    f.setDefaultRefDate();
    f.seed();
  });

  for (const [chave, exemplo, antes, agora] of CORRIGIDAS) {
    it(`${chave} = ${JSON.stringify(exemplo)}: ${antes} -> ${agora}`, () => confereRegra(chave, exemplo, agora));
  }
});

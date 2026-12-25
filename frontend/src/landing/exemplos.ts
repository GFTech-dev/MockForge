/**
 * Exemplos da landing. Tudo aqui saiu do MockForge rodando de verdade (backend local, banco novo com os mocks de
 * exemplo do primeiro boot) em 20/12/2026: o modelo foi cadastrado em /api/v1/clientes (modo Dynamic Faker) e as
 * respostas, os registros do CRUD stateful, o erro do caos, a telemetria e os logs foram copiados como vieram. CPFs e CNPJs
 * conferidos pelo dígito verificador. A landing não chama a API: são só dados.
 */

export const DOCKER_RUN = `docker run -d \\
  -p 3001:3001 \\
  -e ADMIN_EMAIL='voce@exemplo.com' \\
  -e ADMIN_PASSWORD='defina-uma-senha-forte' \\
  -v $(pwd)/data:/app/data \\
  --name mockforge \\
  devfurtado/mockforge:latest`;

export const DOCKER_COMPOSE = `services:
  mockforge:
    image: devfurtado/mockforge:latest
    container_name: mockforge
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - ADMIN_EMAIL=voce@exemplo.com
      - ADMIN_PASSWORD=defina-uma-senha-forte
    volumes:
      - ./data:/app/data`;

export const REPO_URL = 'https://github.com/GFTech-dev/MockForge';

export const CLIENTES_PATH = '/api/v1/clientes';

/** Modelo cadastrado na aba "Modelo JSON & Schema". */
export const MODELO: Record<string, string | number | boolean> = {
  id: 'uuid',
  nome: 'Maria Souza',
  cpf: '000.000.000-00',
  email: 'maria@exemplo.com',
  dataNascimento: '1990-05-10',
  nomeEmpresa: 'Loja Exemplo',
  cnpj: '00.000.000/0001-00',
  valorLimite: 5000,
  ativo: true
};

/** Três chamadas seguidas a GET /api/v1/clientes: cada uma gera dados novos. */
export const RESPOSTAS: Record<string, string | number | boolean>[] = [
  {
    id: 'ca79cbf1-f227-4487-b309-6ce1d4317974',
    nome: 'Félix Melo',
    cpf: '399.622.081-22',
    email: 'felipe_melo@gmail.com',
    dataNascimento: '1976-10-11',
    nomeEmpresa: 'Franco, Silva e Macedo',
    cnpj: '08.826.878/0001-92',
    valorLimite: 610.95,
    ativo: true
  },
  {
    id: 'd551f79a-f45f-411a-9b0e-440abb347048',
    nome: 'Meire Moraes',
    cpf: '566.703.718-10',
    email: 'marcela.saraiva24@live.com',
    dataNascimento: '2006-10-04',
    nomeEmpresa: 'Macedo-Braga',
    cnpj: '79.106.471/0001-39',
    valorLimite: 1702.09,
    ativo: true
  },
  {
    id: '304c677b-01ef-4536-9a08-d24684af40df',
    nome: 'Marina Moreira',
    cpf: '462.701.190-30',
    email: 'vitoria5@hotmail.com',
    dataNascimento: '1972-11-18',
    nomeEmpresa: 'Pereira, Carvalho e Souza',
    cnpj: '41.754.163/0001-47',
    valorLimite: 1453.99,
    ativo: true
  }
];

/** Resposta do Testador (Playground) a GET /api/v1/clientes, com o tempo medido (3 ms, em localhost). */
export const PLAYGROUND = {
  status: 200,
  tempoMs: 3,
  headers: [
    ['access-control-allow-origin', '*'],
    ['content-security-policy', "sandbox; default-src 'none'; frame-ancestors 'none'"],
    ['content-type', 'application/json; charset=utf-8'],
    ['x-content-type-options', 'nosniff']
  ],
  corpo: {
    id: '59f0b57b-d9ce-473c-a8e9-9dc12918b75f',
    nome: 'Dra. Rafaela Macedo',
    cpf: '195.536.630-60',
    email: 'marcela.costa@live.com',
    dataNascimento: '2006-10-12',
    nomeEmpresa: 'Franco, Carvalho e Moreira',
    cnpj: '95.643.857/0001-36',
    valorLimite: 1961.49,
    ativo: false
  }
};

/**
 * Como o gerador lê cada campo (backend/src/engine/mockGenerator.ts), com valores que saíram na primeira resposta de
 * clientes, na massa inicial do mock stateful de usuários (cpf sem máscara no modelo, dataAdmissao, salario, cargo) ou
 * no preview de um modelo de endereço (cep, endereco), ou no mock de exemplo de produtos (avaliacoes).
 */
export const REGRAS: { chave: string; regra: string; exemplo: string }[] = [
  { chave: 'cpf, cnpj', regra: 'CPF ou CNPJ com dígito verificador válido; com máscara se o exemplo tiver pontuação', exemplo: '399.622.081-22 ou 80278595308' },
  { chave: 'id, uuid, token, senha, secret', regra: 'UUID v4; id no começo ou no fim da chave, e id numérico no exemplo vira número', exemplo: 'ca79cbf1-f227-…' },
  { chave: 'nascimento, birth', regra: 'Data de nascimento de alguém entre 18 e 65 anos', exemplo: '1976-10-11' },
  { chave: 'data, date, created, updated', regra: 'Data e hora ISO dos últimos 30 dias', exemplo: '2026-12-04T23:18:01.415Z' },
  { chave: 'nome, name, sobrenome, autor', regra: 'Nome completo; com empresa ou company, nome de empresa; com arquivo ou file, nome de arquivo', exemplo: 'Franco, Silva e Macedo' },
  { chave: 'email, telefone, phone', regra: 'E-mail e telefone do Faker em pt-BR', exemplo: 'felipe_melo@gmail.com' },
  { chave: 'preco, valor, total, imposto (número)', regra: 'Valor com centavos; número continua número', exemplo: '610.95' },
  { chave: 'total ou quantidade + itens, avaliacoes… (número)', regra: 'Contagem inteira de 0 a 1.000', exemplo: '352' },
  { chave: 'avaliacao, rating, nota (número)', regra: 'Nota de 0 a 5 com uma casa; exemplo inteiro gera inteiro', exemplo: '4.5' },
  { chave: 'salario, salary', regra: 'Salário com centavos, de 1.500 a 25.000', exemplo: '4027.59' },
  { chave: 'status, situacao (texto)', regra: 'O próprio valor do exemplo', exemplo: 'APROVADO' },
  { chave: 'titulo, mensagem, descricao, observacao', regra: 'Título ou frase curta em português; title e message com exemplo em inglês continuam texto genérico', exemplo: 'Camisa de montanha' },
  { chave: 'cargo, profissao, departamento, categoria', regra: 'Chave terminada numa delas: cargo, departamento de empresa ou categoria de loja, em português', exemplo: 'Analista de Sistemas' },
  { chave: 'cidade, estado, uf, cep', regra: 'Chave terminada numa delas: cidade, estado (sigla se o exemplo tiver 2 letras) e CEP com hífen', exemplo: '45806-755' },
  { chave: 'endereco, bairro, complemento', regra: 'Chave terminada numa delas: rua com número, bairro e complemento', exemplo: 'Marginal Franco, 4045' },
  { chave: 'ativo, isento; is ou has no começo; booleano', regra: 'true ou false', exemplo: 'true' }
];

/** Geradores que a aba "Tipagem & Overrides de Campos" deixa escolher por campo (constants.ts). */
export const PRESETS = [
  'CNPJ formatado',
  'CNPJ numérico',
  'CPF formatado',
  'CPF numérico',
  'string numérica',
  'código alfanumérico',
  'UUID v4',
  'inteiro',
  'decimal / preço',
  'e-mail',
  'nome completo',
  'empresa',
  'telefone',
  'data e hora ISO',
  'data simples',
  'booleano'
];

/** CRUD no mock stateful de exemplo (/api/v1/usuarios), na ordem em que foi rodado. */
export const STATEFUL: { comando: string; status: number; corpo: string }[] = [
  {
    comando: `curl -X POST localhost:3001/api/v1/usuarios \\\n  -d '{"nome":"Ana Lima","cargo":"Analista de QA"}'`,
    status: 201,
    corpo: '{"nome":"Ana Lima","cargo":"Analista de QA","id":"9f04b83c-994d-4f43-a4bc-f96640e155e8"}'
  },
  {
    comando: `curl -X PATCH localhost:3001/api/v1/usuarios/9f04b83c… \\\n  -d '{"cargo":"Tech Lead de QA"}'`,
    status: 200,
    corpo: '{"nome":"Ana Lima","cargo":"Tech Lead de QA","id":"9f04b83c-994d-4f43-a4bc-f96640e155e8"}'
  },
  {
    comando: 'curl -X DELETE localhost:3001/api/v1/usuarios/9f04b83c…',
    status: 200,
    corpo: '{"success":true,"message":"Registro ID 9f04b83c-994d-4f43-a4bc-f96640e155e8 removido."}'
  },
  {
    comando: 'curl localhost:3001/api/v1/usuarios/9f04b83c…',
    status: 404,
    corpo: '{"error":"Not Found","message":"Registro ID 9f04b83c-994d-4f43-a4bc-f96640e155e8 não encontrado no Mock Stateful."}'
  }
];

/** Corpo do 500 que o caos devolveu no mock de exemplo de pedidos (800 ms de latência, 15% de falha). */
export const ERRO_CAOS = `{
  "error": "Simulated Server Error (Chaos)",
  "message": "Esta falha foi gerada artificialmente devido à taxa de erro configurada (15%).",
  "statusCode": 500
}`;

/** Mocks do workspace, na ordem da lista do painel (o mais novo em cima): o de clientes e os três do primeiro boot. */
export const MOCKS = [
  { name: 'Clientes', path: '/api/v1/clientes', method: 'GET', mode: 'dynamic', delayMs: 0 },
  { name: 'API de Usuários (Stateful / CRUD)', path: '/api/v1/usuarios', method: 'GET', mode: 'stateful', delayMs: 150 },
  { name: 'Catálogo de Produtos (Dinâmico)', path: '/api/v1/produtos', method: 'GET', mode: 'dynamic', delayMs: 300 },
  { name: 'Processar Pedido (Simulação de Chaos/Lentidão)', path: '/api/v1/pedidos', method: 'POST', mode: 'dynamic', delayMs: 800 }
];

/** Telemetria & Logs filtrada pelo mock de pedidos (o painel abre a aba com o filtro do mock aberto), hora de Brasília. */
export const LOGS = [
  { hora: '20/12/2026, 15:40:52', method: 'POST', path: '/api/v1/pedidos', status: 201, delay: 800, caos: false },
  { hora: '20/12/2026, 15:40:52', method: 'POST', path: '/api/v1/pedidos', status: 500, delay: 800, caos: true },
  { hora: '20/12/2026, 15:40:51', method: 'POST', path: '/api/v1/pedidos', status: 201, delay: 800, caos: false },
  { hora: '20/12/2026, 15:40:50', method: 'POST', path: '/api/v1/pedidos', status: 201, delay: 800, caos: false },
  { hora: '20/12/2026, 15:40:49', method: 'POST', path: '/api/v1/pedidos', status: 201, delay: 800, caos: false }
];

/** Números do cabeçalho do painel depois dessa rodada (25 requisições, uma falha de caos em 17 pedidos). */
export const STATS = { mocks: 4, requisicoes: 25, latencia: 568, erros: 1 };

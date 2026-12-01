// Mocks de exemplo criados no primeiro boot, dentro do workspace principal.
export const DEMO_ENDPOINTS = [
  {
    name: 'API de Usuários (Stateful / CRUD)',
    path: '/api/v1/usuarios',
    method: 'GET',
    mode: 'stateful',
    statusCode: 200,
    delayMs: 150,
    errorRate: 0,
    schema: {
      id: 'uuid',
      nome: 'João da Silva',
      email: 'joao.silva@empresa.com',
      cpf: '00000000000',
      cargo: 'Desenvolvedor Full Stack',
      departamento: 'Tecnologia',
      salario: 8500.5,
      ativo: true,
      dataAdmissao: '2024-03-15T08:00:00.000Z'
    }
  },
  {
    name: 'Catálogo de Produtos (Dinâmico)',
    path: '/api/v1/produtos',
    method: 'GET',
    mode: 'dynamic',
    statusCode: 200,
    delayMs: 300,
    errorRate: 0,
    schema: [{
      id: 'uuid',
      titulo: 'Smartphone Galaxy S24 Ultra 512GB',
      categoria: 'Eletrônicos',
      preco: 5999.99,
      emEstoque: true,
      avaliacoes: 4.8
    }]
  },
  {
    name: 'Processar Pedido (Simulação de Chaos/Lentidão)',
    path: '/api/v1/pedidos',
    method: 'POST',
    mode: 'dynamic',
    statusCode: 201,
    delayMs: 800,
    errorRate: 15,
    schema: {
      pedidoId: 'uuid',
      status: 'APROVADO',
      valorTotal: 450.9,
      mensagem: 'Pedido processado com sucesso na gateway.',
      processadoEm: '2026-08-03T15:30:00.000Z'
    }
  }
] as const;

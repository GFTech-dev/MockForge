export const PRESET_OPTIONS = [
  { value: 'auto', label: '🤖 Auto (Faker Inteligente)' },
  { value: 'cnpj_formatted', label: '🏢 CNPJ Formatado (00.000.000/0001-91)' },
  { value: 'cnpj_numeric', label: '🔢 CNPJ Numérico 14 Dígitos (00000000000191)' },
  { value: 'cpf_formatted', label: '🆔 CPF Formatado (000.000.000-00)' },
  { value: 'cpf_numeric', label: '🔢 CPF Numérico 11 Dígitos (00000000000)' },
  { value: 'numeric_string', label: '🔢 Apenas Números em String (Ex: "123456")' },
  { value: 'alphanumeric_code', label: '🔤 Código Alfanumérico (Ex: "PED123456")' },
  { value: 'uuid', label: '🔑 UUID v4 (Ex: "123e4567-e89b-12d3...")' },
  { value: 'integer', label: '🔢 Número Inteiro (Ex: 1001)' },
  { value: 'float', label: '💲 Número Decimal / Preço (Ex: 150.00)' },
  { value: 'email', label: '✉️ E-mail' },
  { value: 'full_name', label: '👤 Nome Completo' },
  { value: 'company', label: '🏢 Nome de Empresa' },
  { value: 'phone', label: '📞 Telefone' },
  { value: 'date_iso', label: '📅 Data Hora ISO 8601 (2026-08-01T10:00:00Z)' },
  { value: 'date_simple', label: '📅 Data Simples (2026-08-01)' },
  { value: 'boolean', label: '☑️ Boolean (true / false)' }
];

export const MODE_LABELS: Record<string, string> = {
  dynamic: '🎲 Dynamic Faker',
  stateful: '💾 SQLite Stateful',
  static: '📌 Estático'
};

export const LOGS_PAGE_SIZE = 50;
export const POLL_INTERVAL_MS = 4000;

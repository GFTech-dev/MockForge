export type EndpointMode = 'dynamic' | 'stateful' | 'static';

export interface Endpoint {
  id: string;
  name: string;
  path: string;
  method: string;
  mode: EndpointMode;
  statusCode: number;
  delayMs: number;
  errorRate: number;
  schema: string;
  staticResponse?: string;
  fieldOverrides?: string;
  responseHeaders?: string;
  createdAt?: string;
  updatedAt?: string;
  workspaceId?: string;
}

/** Campos editáveis no formulário (o id só existe para mocks já salvos). */
export type EndpointForm = Partial<Endpoint>;

export interface HeaderRow {
  name: string;
  value: string;
}

export interface Stats {
  totalEndpoints: number;
  totalRequests: number;
  simulatedErrors: number;
  avgDelayMs: number;
}

export interface Log {
  id: string;
  path: string;
  method: string;
  statusCode: number;
  responseDelay: number;
  isSimulatedError: number;
  timestamp: string;
  endpointId?: string;
}

export interface SchemaField {
  path: string;
  key: string;
  sampleValue: unknown;
  detectedType: string;
}

export interface EndpointVersion {
  id: string;
  version: number;
  changedAt: string;
  changedBy: string | null;
  changedByName: string | null;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user';
  createdAt?: string;
  /** 1 quando o e-mail foi confirmado (pelo link, pelo SSO ou por quem opera a instância). */
  emailVerified?: number;
  /** Data em que o administrador desativou a conta; vazio quando ela está ativa. */
  disabledAt?: string | null;
  /** 1 quando a conta está vinculada a um usuário do SSO. */
  ssoLinked?: number;
  /** 0 para a conta que só entra pelo SSO (ainda sem senha). */
  hasPassword?: number;
  /** Só na lista do administrador: quanto a conta ocupa. */
  workspaceCount?: number;
  endpointCount?: number;
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  /** O workspace exige chave de API. A chave em si não volta do servidor: só aparece uma vez, ao ser gerada. */
  hasApiKey?: boolean;
  /** Começo da chave em uso, para reconhecê-la. */
  apiKeyPrefix?: string | null;
  memberRole?: 'owner' | 'member';
  /** Prefixo do endereço dos mocks deste workspace: '' (raiz do host) ou '/w/<id>'. */
  mockBasePath?: string;
}

export type EditorTab = 'config' | 'schema' | 'overrides' | 'playground' | 'logs' | 'versions';

export type FieldOverrides = Record<string, string>;

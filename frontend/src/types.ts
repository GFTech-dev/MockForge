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
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  apiKey?: string | null;
  memberRole?: 'owner' | 'member';
}

export type EditorTab = 'config' | 'schema' | 'overrides' | 'playground' | 'logs' | 'versions';

export type FieldOverrides = Record<string, string>;

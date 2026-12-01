import React, { useState, useEffect, useRef } from 'react';
import Editor from '@monaco-editor/react';
import {
  Layers,
  Plus,
  Play,
  Save,
  Trash2,
  RotateCcw,
  Zap,
  Activity,
  Code2,
  Clock,
  AlertTriangle,
  Terminal,
  Server,
  SlidersHorizontal,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  PanelLeftClose,
  PanelLeft,
  Settings as SettingsIcon,
  Building,
  Copy,
  LogOut
} from 'lucide-react';
import { Settings } from './Settings';

interface Endpoint {
  id: string;
  name: string;
  path: string;
  method: string;
  mode: 'dynamic' | 'stateful' | 'static';
  statusCode: number;
  delayMs: number;
  errorRate: number;
  schema: string;
  staticResponse?: string;
  fieldOverrides?: string;
  responseHeaders?: string;
  createdAt?: string;
  workspaceId?: string;
}

interface HeaderRow {
  name: string;
  value: string;
}

const headersToRows = (raw?: string): HeaderRow[] => {
  try {
    const obj = raw ? JSON.parse(raw) : {};
    return Object.entries(obj).map(([name, value]) => ({ name, value: String(value) }));
  } catch {
    return [];
  }
};

const rowsToHeaders = (rows: HeaderRow[]): Record<string, string> =>
  Object.fromEntries(rows.filter((r) => r.name.trim()).map((r) => [r.name.trim(), r.value]));

interface Stats {
  totalEndpoints: number;
  totalRequests: number;
  simulatedErrors: number;
  avgDelayMs: number;
}

interface Log {
  id: string;
  path: string;
  method: string;
  statusCode: number;
  responseDelay: number;
  isSimulatedError: number;
  timestamp: string;
  endpointId?: string;
}

interface SchemaField {
  path: string;
  key: string;
  sampleValue: any;
  detectedType: string;
}

interface EndpointVersion {
  id: string;
  version: number;
  changedAt: string;
  changedBy: string | null;
  changedByName: string | null;
}

const API_BASE = '';

const PRESET_OPTIONS = [
  { value: 'auto', label: '🤖 Auto (Faker Inteligente)' },
  { value: 'cnpj_formatted', label: '🏢 CNPJ Formatado (00.000.000/0001-91)' },
  { value: 'cnpj_numeric', label: '🔢 CNPJ Numérico 14 Dígitos (00000000000191)' },
  { value: 'cpf_formatted', label: '🆔 CPF Formatado (00.000.000-00)' },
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

export function App() {

  // Sessão: o backend guarda o JWT num cookie httpOnly (o JavaScript da página não tem acesso ao token).
  const [authState, setAuthState] = useState<'checking' | 'out' | 'in'>('checking');
  const isAuthed = authState === 'in';
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const apiFetch = async (url: string, options: any = {}) => {
    const res = await fetch(url, { ...options, credentials: 'same-origin' });
    if (res.status === 401) {
      setAuthState('out');
    }
    return res;
  };

  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [selectedEndpoint, setSelectedEndpoint] = useState<Endpoint | null>(null);
  const [activeTab, setActiveTab] = useState<'config' | 'schema' | 'overrides' | 'playground' | 'logs' | 'versions'>('config');
  const [versions, setVersions] = useState<EndpointVersion[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [stats, setStats] = useState<Stats>({ totalEndpoints: 0, totalRequests: 0, simulatedErrors: 0, avgDelayMs: 0 });
  const [logs, setLogs] = useState<Log[]>([]);

  // UI State: Sidebar Collapsed
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Scroll Ref for Tabs
  const tabsScrollRef = useRef<HTMLDivElement>(null);

  // Debounce do editor de schema + guarda contra respostas fora de ordem
  const schemaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extractRequestIdRef = useRef(0);
  const previewRequestIdRef = useRef(0);

  // Extracted Schema Fields & Overrides
  const [extractedFields, setExtractedFields] = useState<SchemaField[]>([]);
  const [fieldOverridesMap, setFieldOverridesMap] = useState<Record<string, string>>({});

  // Headers customizados da resposta do mock
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>([]);

  // Preview state
  const [previewData, setPreviewData] = useState<string>('');
  const [previewCount, setPreviewCount] = useState<number>(1);

  // Playground state
  const [testMethod, setTestMethod] = useState('GET');
  const [testBody, setTestBody] = useState('{\n  "key": "value"\n}');
  const [testResponse, setTestResponse] = useState('');
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [testTime, setTestTime] = useState<number>(0);
  const [testResponseHeaders, setTestResponseHeaders] = useState<Record<string, string>>({});
  const [isTesting, setIsTesting] = useState(false);
  const [snippetLanguage, setSnippetLanguage] = useState('delphi');

  // Form State
  const [formData, setFormData] = useState<Partial<Endpoint>>({
    name: '',
    path: '/api/v1/custom',
    method: 'GET',
    mode: 'dynamic',
    statusCode: 200,
    delayMs: 0,
    errorRate: 0,
    schema: JSON.stringify({
      cnpjEmpresa: "00000000000191",
      senhaConexao: "123e4567-e89b-12d3-a456-426614174000",
      numeroPedido: "PED-2026-0001",
      codigoAgenciaAtendimento: 1001,
      codigoPostoAtendimento: 501,
      codigoBdnAtendimento: 9876543,
      dataAtendimento: "2026-08-01T10:00:00.000Z",
      itens: [
        {
          codigoItem: "ITEM-001",
          valorItem: 150.00
        }
      ]
    }, null, 2),
    staticResponse: '{\n  "status": "success"\n}'
  });

  const [notification, setNotification] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{ msg: string; onConfirm: () => void } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);
  
  // Workspace Context
  const [userWorkspaces, setUserWorkspaces] = useState<any[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<any>(null);
  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
  const workspaceMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (workspaceMenuRef.current && !workspaceMenuRef.current.contains(event.target as Node)) {
        setShowWorkspaceMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showNotification = (msg: string, type: 'success' | 'error' = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 3500);
  };

  const fetchEndpoints = async () => {
    if (!isAuthed || !activeWorkspace) return;
    try {
      const res = await apiFetch(`${API_BASE}/_admin/endpoints?workspaceId=${activeWorkspace.id}`);
      if (!res.ok) return;
      const data = await res.json();
      setEndpoints(Array.isArray(data) ? data : []);
      if (Array.isArray(data) && data.length > 0 && !selectedEndpoint) {
        selectEndpointItem(data[0]);
      }
    } catch (err) {
      console.error('Erro ao carregar endpoints:', err);
    }
  };

  const fetchStats = async () => {
    if (!isAuthed || !activeWorkspace) return;
    try {
      const res = await apiFetch(`${API_BASE}/_admin/stats?workspaceId=${activeWorkspace.id}`);
      if (!res.ok) return;
      const data = await res.json();
      setStats(data);
    } catch (err) {
      console.error('Erro estatísticas:', err);
    }
  };

  const fetchLogs = async () => {
    if (!isAuthed || !activeWorkspace) return;
    try {
      const url = selectedEndpoint 
        ? `${API_BASE}/_admin/logs?endpointId=${selectedEndpoint.id}`
        : `${API_BASE}/_admin/logs?workspaceId=${activeWorkspace.id}`;
      const res = await apiFetch(url);
      if (!res.ok) return;
      const data = await res.json();
      setLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro logs:', err);
    }
  };

  const fetchVersions = async () => {
    if (!isAuthed || !selectedEndpoint) {
      setVersions([]);
      return;
    }
    try {
      const res = await apiFetch(`${API_BASE}/_admin/endpoints/${selectedEndpoint.id}/versions`);
      if (!res.ok) return;
      const data = await res.json();
      setVersions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro ao carregar histórico de versões:', err);
    }
  };

  const fetchCurrentUser = async () => {
    try {
      const res = await apiFetch(`${API_BASE}/_admin/auth/me`);
      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data.user);
        setUserWorkspaces(data.workspaces);
        if (data.workspaces.length > 0 && !activeWorkspace) {
          setActiveWorkspace(data.workspaces[0]);
        }
        setAuthState('in');
      } else {
        setAuthState('out');
      }
    } catch (err) {
      console.error('Erro ao buscar usuário logado:', err);
      setAuthState('out');
    }
  };

  // Ao abrir o painel, descobre se já existe sessão (cookie) válida.
  useEffect(() => {
    fetchCurrentUser();
  }, []);

  useEffect(() => {
    if (!activeWorkspace) return;
    fetchEndpoints();
    fetchStats();
    fetchLogs();
  }, [activeWorkspace]);

  useEffect(() => {
    if (!isAuthed || !activeWorkspace) return;
    const interval = setInterval(() => {
      fetchStats();
      fetchLogs();
    }, 4000);
    return () => clearInterval(interval);
  }, [authState, activeWorkspace]);

  useEffect(() => {
    if (activeTab === 'versions') {
      fetchVersions();
    }
  }, [activeTab, selectedEndpoint?.id]);

  // Cancela o debounce do editor de schema pendente ao trocar de endpoint/aba ou desmontar
  useEffect(() => {
    return () => {
      if (schemaDebounceRef.current) {
        clearTimeout(schemaDebounceRef.current);
        schemaDebounceRef.current = null;
      }
    };
  }, [selectedEndpoint?.id, activeTab]);

  const extractSchemaFields = async (schemaText: string, currentOverrides?: Record<string, string>, autoPreview: boolean = false) => {
    const requestId = ++extractRequestIdRef.current;
    try {
      const res = await apiFetch(`${API_BASE}/_admin/extract-fields`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schema: schemaText })
      });
      if (requestId !== extractRequestIdRef.current) return; // resposta de uma edição anterior, descarta
      if (res.ok) {
        const fields: SchemaField[] = await res.json();
        if (requestId !== extractRequestIdRef.current) return;
        setExtractedFields(fields);
        if (currentOverrides) {
          setFieldOverridesMap(currentOverrides);
        }
        if (autoPreview) {
          generatePreview(schemaText, previewCount, currentOverrides ?? fieldOverridesMap);
        }
      }
    } catch (err) {
      if (requestId !== extractRequestIdRef.current) return;
      console.error('Erro ao extrair campos do schema:', err);
    }
  };

  const selectEndpointItem = (ep: Endpoint) => {
    setSelectedEndpoint(ep);
    setFormData(ep);
    setTestMethod(ep.method === 'ALL' ? 'GET' : ep.method);

    let parsedOverrides = {};
    try {
      if (ep.fieldOverrides) parsedOverrides = JSON.parse(ep.fieldOverrides);
    } catch (e) {}

    setFieldOverridesMap(parsedOverrides);
    setHeaderRows(headersToRows(ep.responseHeaders));
    extractSchemaFields(ep.schema, parsedOverrides);
    generatePreview(ep.schema, previewCount, parsedOverrides);
  };

  const handleCreateNew = () => {
    const newSchema = JSON.stringify({
      id: "uuid",
      titulo: "Exemplo de Modelo",
      usuario: "Nome do Usuário",
      email: "usuario@dominio.com",
      valor: 150.75,
      ativo: true
    }, null, 2);

    const newEp: Partial<Endpoint> = {
      name: 'Novo Mock API',
      path: `/api/v1/mock-${Math.floor(Math.random() * 1000)}`,
      method: 'GET',
      mode: 'dynamic',
      statusCode: 200,
      delayMs: 150,
      errorRate: 0,
      schema: newSchema,
      staticResponse: '{\n  "status": "success"\n}',
      fieldOverrides: '{}'
    };
    setSelectedEndpoint(null);
    setFormData(newEp);
    setFieldOverridesMap({});
    setHeaderRows([]);
    setActiveTab('config');
    extractSchemaFields(newSchema, {});
    generatePreview(newSchema, 1, {});
    fetchLogs();
  };

  const generateSnippet = () => {
    const url = `${window.location.origin}${formData.path}`;
    const method = testMethod;
    const body = ['POST', 'PUT', 'PATCH'].includes(method) ? testBody : '';

    switch (snippetLanguage) {
      case 'curl':
        return `curl ${method === 'GET' ? '' : `-X ${method} `}"${url}"${activeWorkspace?.apiKey ? ` \\\n     -H "X-Api-Key: ${activeWorkspace.apiKey}"` : ''}${body ? ` \\\n     -H "Content-Type: application/json" \\\n     -d '${body}'` : ''}`;
      
      case 'fetch':
        return `fetch("${url}", {\n  method: "${method}",\n  headers: { "Content-Type": "application/json"${activeWorkspace?.apiKey ? `, "X-Api-Key": "${activeWorkspace.apiKey}"` : ''} }${body ? `,\n  body: JSON.stringify(${body})` : ''}\n})\n.then(response => response.json())\n.then(console.log);`;
      
      case 'axios':
        return `axios({\n  method: '${method.toLowerCase()}',\n  url: '${url}',\n  headers: { 'Content-Type': 'application/json'${activeWorkspace?.apiKey ? `, 'X-Api-Key': '${activeWorkspace.apiKey}'` : ''} }${body ? `,\n  data: ${body}` : ''}\n})\n.then(response => console.log(response.data));`;

      case 'python':
        return `import requests\n\nurl = "${url}"\n${body ? `payload = ${body}\n` : ''}headers = {\n  "Content-Type": "application/json"${activeWorkspace?.apiKey ? `,\n  "X-Api-Key": "${activeWorkspace.apiKey}"` : ''}\n}\n\nresponse = requests.request("${method}", url, headers=headers${body ? ', json=payload' : ''})\nprint(response.json())`;

      case 'delphi':
        return `// Uses REST.Client, REST.Types, REST.Response.Adapter\nvar\n  Client: TRESTClient;\n  Request: TRESTRequest;\n  Response: TRESTResponse;\nbegin\n  Client := TRESTClient.Create('${url}');\n  Request := TRESTRequest.Create(nil);\n  Response := TRESTResponse.Create(nil);\n  try\n    Request.Client := Client;\n    Request.Response := Response;\n    Request.Method := rm${method};\n${body ? `    Request.AddBody('${body.replace(/'/g, "''").replace(/\n/g, '')}', ctAPPLICATION_JSON);\n` : ''}${activeWorkspace?.apiKey ? `    Request.AddParameter('X-Api-Key', '${activeWorkspace.apiKey}', pkHTTPHEADER, [poDoNotEncode]);\n` : ''}    Request.Execute;\n\n    if Response.StatusCode = 200 then\n      ShowMessage(Response.JSONText)\n    else\n      ShowMessage('Erro: ' + Response.StatusText);\n  finally\n    Response.Free;\n    Request.Free;\n    Client.Free;\n  end;\nend;`;

      case 'java': {
        const javaBody = body.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
        return `import java.net.URI;\nimport java.net.http.HttpClient;\nimport java.net.http.HttpRequest;\nimport java.net.http.HttpResponse;\n\nHttpClient client = HttpClient.newHttpClient();\nHttpRequest request = HttpRequest.newBuilder()\n    .uri(URI.create("${url}"))\n    .header("Content-Type", "application/json")${activeWorkspace?.apiKey ? `\n    .header("X-Api-Key", "${activeWorkspace.apiKey}")` : ''}\n    .method("${method}", ${body ? `HttpRequest.BodyPublishers.ofString("${javaBody}")` : 'HttpRequest.BodyPublishers.noBody()'})\n    .build();\n\nHttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());\nSystem.out.println(response.body());`;
      }

      case 'php': {
        const phpBody = body.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '');
        return `<?php\n\n$ch = curl_init();\ncurl_setopt($ch, CURLOPT_URL, "${url}");\ncurl_setopt($ch, CURLOPT_RETURNTRANSFER, true);\ncurl_setopt($ch, CURLOPT_CUSTOMREQUEST, "${method}");\n$headers = ["Content-Type: application/json"${activeWorkspace?.apiKey ? `, "X-Api-Key: ${activeWorkspace.apiKey}"` : ''}];\ncurl_setopt($ch, CURLOPT_HTTPHEADER, $headers);\n${body ? `curl_setopt($ch, CURLOPT_POSTFIELDS, '${phpBody}');\n` : ''}\n$response = curl_exec($ch);\ncurl_close($ch);\n\necho $response;`;
      }

      case 'csharp': {
        const csharpBody = body.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
        return `using System.Net.Http;\nusing System.Text;\n\nvar client = new HttpClient();\nvar request = new HttpRequestMessage(new HttpMethod("${method}"), "${url}");${activeWorkspace?.apiKey ? `\nrequest.Headers.Add("X-Api-Key", "${activeWorkspace.apiKey}");` : ''}${body ? `\nrequest.Content = new StringContent("${csharpBody}", Encoding.UTF8, "application/json");` : ''}\n\nvar response = await client.SendAsync(request);\nvar responseBody = await response.Content.ReadAsStringAsync();\nConsole.WriteLine(responseBody);`;
      }

      default:
        return '';
    }
  };

  const fallbackCopyTextToClipboard = (text: string) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
      showNotification('Código copiado para a área de transferência!', 'success');
    } catch (err) {
      showNotification('Erro ao copiar código', 'error');
    }
    document.body.removeChild(textArea);
  };

  const copySnippet = () => {
    const text = generateSnippet();
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => showNotification('Código copiado para a área de transferência!', 'success'))
        .catch(() => fallbackCopyTextToClipboard(text));
    } else {
      fallbackCopyTextToClipboard(text);
    }
  };

  const handleSave = async () => {
    if (!formData.name || !formData.path || !formData.schema) {
      showNotification('Preencha os campos obrigatórios!', 'error');
      return;
    }

    try {
      const method = selectedEndpoint?.id ? 'PUT' : 'POST';
      const url = selectedEndpoint?.id
        ? `${API_BASE}/_admin/endpoints/${selectedEndpoint.id}`
        : `${API_BASE}/_admin/endpoints`;

      const payload = {
        ...formData,
        workspaceId: formData.workspaceId || activeWorkspace?.id,
        fieldOverrides: JSON.stringify(fieldOverridesMap),
        responseHeaders: rowsToHeaders(headerRows)
      };

      const res = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const detail = await res.json().catch(() => ({}));
        throw new Error(detail.error || 'Erro ao salvar endpoint');
      }
      const saved = await res.json();

      showNotification(selectedEndpoint?.id ? 'Mock atualizado com sucesso! ⚡' : 'Novo Mock criado com sucesso! 🚀', 'success');
      await fetchEndpoints();
      selectEndpointItem(saved);
    } catch (err: any) {
      showNotification(`Erro: ${err.message}`, 'error');
    }
  };

  const handleDelete = async () => {
    if (!selectedEndpoint) return;
    setConfirmDialog({
      msg: `Deseja realmente apagar o mock "${selectedEndpoint.name}"?`,
      onConfirm: async () => {
        try {
          await apiFetch(`${API_BASE}/_admin/endpoints/${selectedEndpoint.id}`, { method: 'DELETE' });
          showNotification('Mock removido!', 'success');
          setSelectedEndpoint(null);
          await fetchEndpoints();
        } catch (err: any) {
          showNotification(`Erro ao deletar: ${err.message}`, 'error');
        }
      }
    });
  };

  const handleResetState = async () => {
    if (!selectedEndpoint) return;
    try {
      await apiFetch(`${API_BASE}/_admin/endpoints/${selectedEndpoint.id}/reset-state`, { method: 'POST' });
      showNotification('Massa de dados do SQLite resetada com sucesso! 🔄', 'success');
      fetchEndpoints();
    } catch (err: any) {
      showNotification(`Erro ao resetar: ${err.message}`, 'error');
    }
  };

  const handleRestoreVersion = (version: EndpointVersion) => {
    if (!selectedEndpoint) return;
    setConfirmDialog({
      msg: `Deseja restaurar o mock "${selectedEndpoint.name}" para a versão #${version.version}? O estado atual será salvo no histórico antes da restauração.`,
      onConfirm: async () => {
        try {
          const res = await apiFetch(`${API_BASE}/_admin/endpoints/${selectedEndpoint.id}/versions/${version.id}/restore`, { method: 'POST' });
          if (!res.ok) throw new Error('Erro ao restaurar versão');
          const restored = await res.json();
          showNotification(`Mock restaurado para a versão #${version.version}! ⏪`, 'success');
          await fetchEndpoints();
          selectEndpointItem(restored);
          await fetchVersions();
        } catch (err: any) {
          showNotification(`Erro ao restaurar: ${err.message}`, 'error');
        }
      }
    });
  };

  const generatePreview = async (schemaToUse?: string, count: number = previewCount, overridesToUse?: Record<string, string>) => {
    const requestId = ++previewRequestIdRef.current;
    try {
      const rawSchema = schemaToUse || formData.schema;
      const rawOverrides = overridesToUse || fieldOverridesMap;
      const res = await apiFetch(`${API_BASE}/_admin/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schema: rawSchema, count, fieldOverrides: rawOverrides })
      });
      const data = await res.json();
      if (requestId !== previewRequestIdRef.current) return; // resposta de uma chamada anterior, descarta
      setPreviewData(JSON.stringify(data, null, 2));
    } catch (err) {
      if (requestId !== previewRequestIdRef.current) return;
      setPreviewData('// Erro ao gerar preview do modelo');
    }
  };

  const updateFieldOverride = (fieldPath: string, preset: string) => {
    const updated = { ...fieldOverridesMap, [fieldPath]: preset };
    setFieldOverridesMap(updated);
    generatePreview(formData.schema, previewCount, updated);
  };

  const scrollTabs = (direction: 'left' | 'right') => {
    if (tabsScrollRef.current) {
      const scrollAmount = direction === 'left' ? -180 : 180;
      tabsScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const handleClearLogs = async () => {
    const epId = selectedEndpoint?.id;
    const confirmMsg = epId
      ? `Deseja realmente limpar os logs do mock "${selectedEndpoint.name}"?`
      : `Deseja realmente limpar TODOS os logs do workspace "${activeWorkspace?.name}"?`;

    setConfirmDialog({
      msg: confirmMsg,
      onConfirm: async () => {
        try {
          const url = epId
            ? `${API_BASE}/_admin/logs?endpointId=${epId}`
            : `${API_BASE}/_admin/logs?workspaceId=${activeWorkspace?.id}`;
          await apiFetch(url, { method: 'DELETE' });
          showNotification('Logs de telemetria limpos com sucesso! 🧹', 'success');
          await fetchLogs();
          await fetchStats();
        } catch (err: any) {
          showNotification(`Erro ao limpar logs: ${err.message}`, 'error');
        }
      }
    });
  };

  const executeTestRequest = async () => {
    if (!formData.path) return;
    setIsTesting(true);
    const startTime = performance.now();
    try {
      const fetchHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeWorkspace?.apiKey) {
        fetchHeaders['X-Api-Key'] = activeWorkspace.apiKey;
      }
      const options: RequestInit = {
        method: testMethod,
        headers: fetchHeaders
      };
      if (['POST', 'PUT', 'PATCH'].includes(testMethod)) {
        options.body = testBody;
      }

      // IMPORTANTE: Utilizar fetch padrão aqui para não ser interceptado pelo apiFetch e perder sessão em erro 401 simulado
      const res = await fetch(`${API_BASE}${formData.path}`, options);
      const endTime = performance.now();
      setTestTime(Math.round(endTime - startTime));
      setTestStatus(res.status);
      setTestResponseHeaders(Object.fromEntries(res.headers.entries()));

      const resData = await res.json().catch(() => ({ message: 'No JSON body returned' }));
      setTestResponse(JSON.stringify(resData, null, 2));
      fetchStats();
      fetchLogs();
    } catch (err: any) {
      setTestStatus(500);
      setTestResponseHeaders({});
      setTestResponse(JSON.stringify({ error: err.message }, null, 2));
    } finally {
      setIsTesting(false);
    }
  };

  const filteredEndpoints = endpoints.filter(ep =>
    ep.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    ep.path.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoggingIn) return;
    setLoginError('');
    setIsLoggingIn(true);
    try {
      const res = await fetch(`${API_BASE}/_admin/auth/login`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro no login');
      setCurrentUser(data.user);
      setUserWorkspaces(data.workspaces);
      if (data.workspaces?.length > 0) setActiveWorkspace(data.workspaces[0]);
      setLoginPassword('');
      setAuthState('in');
    } catch (err: any) {
      setLoginError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/_admin/auth/logout`, { method: 'POST', credentials: 'same-origin' });
    } catch {
      // mesmo sem resposta, a sessão local é encerrada
    }
    setAuthState('out');
    setCurrentUser(null);
    setActiveWorkspace(null);
    setUserWorkspaces([]);
    setSelectedEndpoint(null);
    setEndpoints([]);
  };

  if (authState === 'checking') {
    return (
      <div style={{minHeight: '100vh', backgroundColor: '#0a0a0a', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a3a3a3', fontFamily: 'sans-serif'}} role="status">
        Carregando o painel...
      </div>
    );
  }

  if (!isAuthed) {
    return (
      <div style={{minHeight: '100vh', backgroundColor: '#0a0a0a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'sans-serif', color: '#fff', padding: '1rem'}}>
        <div style={{width: '100%', maxWidth: '400px', backgroundColor: '#171717', border: '1px solid #262626', padding: '2rem', borderRadius: '12px', boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.5)'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '2rem', justifyContent: 'center'}}>
            <div style={{width: '40px', height: '40px', backgroundColor: '#6366f1', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
              <Layers size={24} />
            </div>
            <h1 style={{fontSize: '1.5rem', fontWeight: 'bold'}}>MockForge</h1>
          </div>
          <form onSubmit={handleLogin} style={{display: 'flex', flexDirection: 'column', gap: '1rem'}}>
            {loginError && (
              <div style={{backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', color: '#f87171', padding: '0.75rem', borderRadius: '8px', fontSize: '0.875rem'}}>
                {loginError}
              </div>
            )}
            <div>
              <label style={{display: 'block', fontSize: '0.75rem', fontWeight: '500', color: '#a3a3a3', textTransform: 'uppercase', marginBottom: '4px'}}>E-mail</label>
              <input id="login-email" name="email" type="email" required value={loginEmail} onChange={e => setLoginEmail(e.target.value)} placeholder="admin@mockforge.com" style={{width: '100%', backgroundColor: '#0a0a0a', border: '1px solid #262626', borderRadius: '8px', padding: '0.75rem 1rem', color: '#fff', outline: 'none', boxSizing: 'border-box'}} />
            </div>
            <div>
              <label style={{display: 'block', fontSize: '0.75rem', fontWeight: '500', color: '#a3a3a3', textTransform: 'uppercase', marginBottom: '4px'}}>Senha</label>
              <input id="login-password" name="password" type="password" required value={loginPassword} onChange={e => setLoginPassword(e.target.value)} placeholder="••••••••" style={{width: '100%', backgroundColor: '#0a0a0a', border: '1px solid #262626', borderRadius: '8px', padding: '0.75rem 1rem', color: '#fff', outline: 'none', boxSizing: 'border-box'}} />
            </div>
            <button type="submit" disabled={isLoggingIn} aria-busy={isLoggingIn} style={{width: '100%', backgroundColor: '#4f46e5', color: '#fff', fontWeight: '500', padding: '0.75rem', borderRadius: '8px', marginTop: '0.5rem', cursor: isLoggingIn ? 'wait' : 'pointer', opacity: isLoggingIn ? 0.7 : 1, border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'}}>
              <Server size={18} /> {isLoggingIn ? 'Entrando...' : 'Entrar no Painel'}
            </button>
            <p style={{ fontSize: '0.75rem', color: '#737373', margin: 0, lineHeight: 1.5 }}>
              Primeiro acesso: a senha do administrador aparece no log do servidor (ou é a definida em <code>ADMIN_PASSWORD</code>).
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* Header */}
      <header className="header">
        <div className="logo-area">
          <button
            className="btn-icon"
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            title={isSidebarCollapsed ? "Expandir lista de mocks" : "Colapsar lista de mocks"}
            aria-label={isSidebarCollapsed ? "Expandir lista de mocks" : "Colapsar lista de mocks"}
            aria-expanded={!isSidebarCollapsed}
          >
            {isSidebarCollapsed ? <PanelLeft size={17} /> : <PanelLeftClose size={17} />}
          </button>

          <div className="logo-icon">
            <Zap size={20} />
          </div>
          <span className="logo-title">MockForge Engine</span>
        </div>



        <div className="stats-bar" style={{ marginLeft: 'auto' }}>
          <div className="stat-pill">
            <Layers size={14} />
            <span>Mocks: <strong>{stats.totalEndpoints}</strong></span>
          </div>
          <div className="stat-pill">
            <Activity size={14} />
            <span>Requisições: <strong>{stats.totalRequests}</strong></span>
          </div>
          <div className="stat-pill">
            <Clock size={14} />
            <span>Latência Média: <strong>{stats.avgDelayMs}ms</strong></span>
          </div>
          <div className="stat-pill">
            <AlertTriangle size={14} style={{ color: stats.simulatedErrors > 0 ? '#EF4444' : undefined }} />
            <span>Erros Simulações: <strong>{stats.simulatedErrors}</strong></span>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="main-layout">
        {/* Sidebar Collapsible */}
        <aside className={`sidebar ${isSidebarCollapsed ? 'collapsed' : ''}`}>
          <div className="sidebar-header" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            
            {activeWorkspace && userWorkspaces.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'stretch' }} ref={workspaceMenuRef}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <button 
                    onClick={() => setShowWorkspaceMenu(!showWorkspaceMenu)}
                    style={{
                      background: 'rgba(15, 23, 42, 0.6)', border: '1px solid var(--border-color)', color: 'var(--text-main)', 
                      padding: '8px 12px', borderRadius: '8px', outline: 'none', cursor: 'pointer',
                      fontWeight: 500, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                      <Building size={16} style={{ color: '#a3a3a3', flexShrink: 0 }} />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeWorkspace.name}</span>
                    </div>
                    <ChevronLeft size={16} style={{ transform: showWorkspaceMenu ? 'rotate(90deg)' : 'rotate(270deg)', transition: 'transform 0.2s', color: '#666', flexShrink: 0 }} />
                  </button>

                  {showWorkspaceMenu && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, marginTop: '8px',
                      width: '100%', minWidth: '220px', background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                      borderRadius: '8px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', zIndex: 50, overflow: 'hidden',
                      display: 'flex', flexDirection: 'column'
                    }}>
                      <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-color)', fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                        Meus Workspaces
                      </div>
                      <div style={{ maxHeight: '200px', overflowY: 'auto' }}>
                        {userWorkspaces.map(ws => (
                          <button
                            key={ws.id}
                            onClick={() => {
                              setActiveWorkspace(ws);
                              setSelectedEndpoint(null);
                              setShowWorkspaceMenu(false);
                            }}
                            style={{
                              width: '100%', textAlign: 'left', padding: '10px 12px', background: ws.id === activeWorkspace.id ? 'var(--bg-card-hover)' : 'transparent',
                              border: 'none', color: ws.id === activeWorkspace.id ? 'var(--text-main)' : 'var(--text-muted)', cursor: 'pointer', display: 'block', fontSize: '0.9rem'
                            }}
                            onMouseEnter={(e) => { if (ws.id !== activeWorkspace.id) e.currentTarget.style.background = 'var(--bg-card-hover)'; }}
                            onMouseLeave={(e) => { if (ws.id !== activeWorkspace.id) e.currentTarget.style.background = 'transparent'; }}
                          >
                            {ws.name}
                          </button>
                        ))}
                      </div>
                      <div style={{ borderTop: '1px solid var(--border-color)', padding: '8px' }}>
                        <button
                          onClick={() => {
                            setShowWorkspaceMenu(false);
                            setShowSettings(true);
                            setTimeout(() => {
                              const wsTabBtn = document.querySelector('[data-tab="workspaces"]') as HTMLButtonElement;
                              if (wsTabBtn) wsTabBtn.click();
                            }, 100);
                          }}
                          style={{
                            width: '100%', textAlign: 'left', padding: '8px 12px', background: 'transparent',
                            border: 'none', color: '#6366f1', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                            fontSize: '0.85rem', fontWeight: 500, borderRadius: '4px'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(99, 102, 241, 0.1)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                        >
                          <SettingsIcon size={14} /> Gerenciar Workspaces
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button 
                  onClick={() => {
                    setShowSettings(true);
                    setTimeout(() => {
                      const wsTabBtn = document.querySelector('[data-tab="workspaces"]') as HTMLButtonElement;
                      if (wsTabBtn) wsTabBtn.click();
                    }, 100);
                  }}
                  title="Novo Workspace"
                  aria-label="Novo Workspace"
                  style={{
                    background: 'linear-gradient(135deg, var(--primary), var(--primary-hover))', border: 'none', color: '#fff', 
                    width: '38px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                  }}
                >
                  <Plus size={16} />
                </button>
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Buscar rota ou nome..."
                className="search-input"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <button className="btn-primary" onClick={handleCreateNew}>
              <Plus size={16} />
              <span>Novo Mock</span>
            </button>
          </div>

          <div className="endpoint-list">
            {filteredEndpoints.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                Nenhum endpoint encontrado.
              </div>
            ) : (
              filteredEndpoints.map((ep) => (
                <div
                  key={ep.id}
                  className={`endpoint-card ${selectedEndpoint?.id === ep.id ? 'active' : ''}`}
                  onClick={() => selectEndpointItem(ep)}
                >
                  <div className="endpoint-card-header">
                    <span className="endpoint-title">{ep.name}</span>
                    <span className={`method-badge ${ep.method.toLowerCase()}`}>
                      {ep.method}
                    </span>
                  </div>
                  <span className="endpoint-path">{ep.path}</span>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
                    <span className="mode-badge">
                      {ep.mode === 'dynamic' ? '🎲 Dynamic Faker' : ep.mode === 'stateful' ? '💾 SQLite Stateful' : '📌 Estático'}
                    </span>
                    {ep.delayMs > 0 && <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>⏱️ {ep.delayMs}ms</span>}
                  </div>
                </div>
              ))
            )}
          </div>
          
          <div className="sidebar-footer" style={{ display: 'flex', gap: '8px' }}>
            <button className="btn-secondary" onClick={() => setShowSettings(true)} style={{ flex: 1, padding: '8px' }}>
              <SettingsIcon size={14} /> Ajustes & Conta
            </button>
            <button
              className="btn-secondary"
              onClick={handleLogout}
              style={{ padding: '8px', color: '#EF4444', display: 'flex', alignItems: 'center', gap: '6px' }}
              title="Sair"
            >
              <LogOut size={14} /> Sair
            </button>
          </div>
        </aside>

        {/* Editor & Content Panel */}
        <main className="editor-section">
          {/* Notification Toast */}
          {notification && (
            <div role="status" aria-live="polite" style={{
              position: 'fixed',
              top: '72px',
              right: '24px',
              background: notification.type === 'success' ? 'linear-gradient(135deg, #10B981, #059669)' : 'linear-gradient(135deg, #EF4444, #B91C1C)',
              color: 'white',
              padding: '10px 20px',
              borderRadius: '8px',
              boxShadow: '0 10px 25px rgba(0,0,0,0.4)',
              zIndex: 100,
              fontWeight: 600,
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              {notification.type === 'success' ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
              {notification.msg}
            </div>
          )}

          {/* Confirm Dialog */}
          {confirmDialog && (
            <div style={{
              position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 99999,
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <div style={{
                background: '#171717', border: '1px solid #262626',
                borderRadius: '12px', padding: '24px', maxWidth: '400px', width: '100%',
                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.75)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px', color: '#f59e0b' }}>
                  <AlertTriangle size={24} />
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 'bold', margin: 0, color: '#fff' }}>Confirmação</h3>
                </div>
                <p style={{ color: '#a3a3a3', marginBottom: '24px', whiteSpace: 'pre-wrap', lineHeight: '1.5' }}>
                  {confirmDialog.msg}
                </p>
                <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                  <button onClick={() => setConfirmDialog(null)} style={{
                    padding: '8px 16px', background: 'transparent', border: '1px solid #404040',
                    color: '#e5e5e5', borderRadius: '6px', cursor: 'pointer', fontWeight: 500
                  }}>Cancelar</button>
                  <button onClick={() => { confirmDialog.onConfirm(); setConfirmDialog(null); }} style={{
                    padding: '8px 16px', background: '#dc2626', border: 'none',
                    color: 'white', borderRadius: '6px', cursor: 'pointer', fontWeight: 500
                  }}>Confirmar</button>
                </div>
              </div>
            </div>
          )}

          {/* Navigation Tabs Bar with Navigation Arrows */}
          <div className="tabs-container">
            <button className="tab-nav-arrow" onClick={() => scrollTabs('left')} title="Rolar abas para esquerda" aria-label="Rolar abas para esquerda">
              <ChevronLeft size={16} />
            </button>

            <div className="tabs-scroll-area" ref={tabsScrollRef}>
              <button
                className={`tab-btn ${activeTab === 'config' ? 'active' : ''}`}
                onClick={() => setActiveTab('config')}
              >
                <Server size={15} /> Configurações
              </button>
              <button
                className={`tab-btn ${activeTab === 'schema' ? 'active' : ''}`}
                onClick={() => setActiveTab('schema')}
              >
                <Code2 size={15} /> Modelo JSON & Schema
              </button>
              <button
                className={`tab-btn ${activeTab === 'overrides' ? 'active' : ''}`}
                onClick={() => setActiveTab('overrides')}
              >
                <SlidersHorizontal size={15} /> Tipagem & Overrides de Campos
              </button>
              <button
                className={`tab-btn ${activeTab === 'playground' ? 'active' : ''}`}
                onClick={() => setActiveTab('playground')}
              >
                <Play size={15} /> Testador (Playground)
              </button>
              <button
                className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
                onClick={() => setActiveTab('logs')}
              >
                <Terminal size={15} /> Telemetria & Logs
              </button>
              {selectedEndpoint && (
                <button
                  className={`tab-btn ${activeTab === 'versions' ? 'active' : ''}`}
                  onClick={() => setActiveTab('versions')}
                >
                  <Clock size={15} /> Histórico de Versões
                </button>
              )}
            </div>

            <button className="tab-nav-arrow" onClick={() => scrollTabs('right')} title="Rolar abas para direita" aria-label="Rolar abas para direita">
              <ChevronRight size={16} />
            </button>

            <div style={{ display: 'flex', gap: '6px', marginLeft: '6px' }}>
              {selectedEndpoint?.mode === 'stateful' && (
                <button className="btn-secondary btn-sm" onClick={handleResetState} title="Limpa a tabela SQLite deste endpoint">
                  <RotateCcw size={13} /> Resetar Dados
                </button>
              )}
              {selectedEndpoint && (
                <button className="btn-secondary btn-sm" onClick={handleDelete} style={{ color: '#EF4444' }}>
                  <Trash2 size={13} /> Apagar
                </button>
              )}
              <button className="btn-primary btn-sm" onClick={handleSave}>
                <Save size={13} /> Salvar Mock
              </button>
            </div>
          </div>

          {/* Tab Content */}
          <div className="editor-content">
            {/* TAB: CONFIGURAÇÕES */}
            {activeTab === 'config' && (
              <div className="card-panel">
                <h3 className="card-title"><Server size={17} /> Definições da Rota Mock</h3>

                <div className="form-grid">
                  <div className="form-group">
                    <label>Nome do Serviço / Recurso</label>
                    <input
                      type="text"
                      className="form-control"
                      value={formData.name || ''}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Ex: API de Clientes VIP"
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="endpoint-path">Caminho (Path URL)</label>
                    <input
                      id="endpoint-path"
                      type="text"
                      className="form-control font-mono"
                      value={formData.path || ''}
                      onChange={(e) => setFormData({ ...formData, path: e.target.value })}
                      placeholder="/api/v1/clientes/:id ou /api/v1/clientes?status=ativo"
                    />
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      Use <code>:nome</code> para parâmetros e <code>?campo=valor</code> para exigir uma query.
                    </span>
                  </div>

                  <div className="form-group">
                    <label>Método HTTP</label>
                    <select
                      className="form-control"
                      value={formData.method || 'GET'}
                      onChange={(e) => setFormData({ ...formData, method: e.target.value })}
                    >
                      <option value="GET">GET (Listar / Buscar)</option>
                      <option value="POST">POST (Criar)</option>
                      <option value="PUT">PUT (Atualizar)</option>
                      <option value="PATCH">PATCH (Modificar)</option>
                      <option value="DELETE">DELETE (Remover)</option>
                      <option value="ALL">ANY (Todos Métodos)</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Modo de Funcionamento</label>
                    <select
                      className="form-control"
                      value={formData.mode || 'dynamic'}
                      onChange={(e) => setFormData({ ...formData, mode: e.target.value as any })}
                    >
                      <option value="dynamic">🎲 Dynamic Faker (Gera dados novos a cada GET)</option>
                      <option value="stateful">💾 Stateful SQLite (POST salva, GET lista/busca salvos)</option>
                      <option value="static">📌 Estático (Retorna JSON fixo configurado)</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Código Status HTTP</label>
                    <select
                      className="form-control"
                      value={formData.statusCode || 200}
                      onChange={(e) => setFormData({ ...formData, statusCode: Number(e.target.value) })}
                    >
                      <option value={200}>200 OK</option>
                      <option value={201}>201 Created</option>
                      <option value={204}>204 No Content</option>
                      <option value={400}>400 Bad Request</option>
                      <option value={401}>401 Unauthorized</option>
                      <option value={404}>404 Not Found</option>
                      <option value={500}>500 Internal Server Error</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Workspace do Mock</label>
                    <select
                      className="form-control"
                      value={formData.workspaceId || activeWorkspace?.id || ''}
                      onChange={(e) => setFormData({ ...formData, workspaceId: e.target.value })}
                    >
                      {userWorkspaces.map(ws => (
                        <option key={ws.id} value={ws.id}>{ws.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <hr style={{ borderColor: 'var(--border-color)', margin: '6px 0' }} />

                <h4 className="card-title" style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                  ⚡ Simulação de Latência e Resiliência (Caos)
                </h4>

                <div className="form-grid">
                  <div className="form-group">
                    <label>Latência / Delay Artificial: <strong>{formData.delayMs || 0} ms</strong></label>
                    <input
                      type="range"
                      min="0"
                      max="5000"
                      step="50"
                      className="range-slider"
                      value={formData.delayMs || 0}
                      onChange={(e) => setFormData({ ...formData, delayMs: Number(e.target.value) })}
                    />
                  </div>

                  <div className="form-group">
                    <label>Taxa de Falha / Instabilidade Simulada: <strong>{formData.errorRate || 0}%</strong></label>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      className="range-slider"
                      value={formData.errorRate || 0}
                      onChange={(e) => setFormData({ ...formData, errorRate: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <hr style={{ borderColor: 'var(--border-color)', margin: '6px 0' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 className="card-title" style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
                    Headers da Resposta
                  </h4>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setHeaderRows([...headerRows, { name: '', value: '' }])}
                  >
                    <Plus size={13} /> Adicionar header
                  </button>
                </div>
                {headerRows.length === 0 ? (
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
                    Nenhum header customizado. Ex.: <code>X-Total-Count</code>, <code>X-Rate-Limit-Remaining</code>.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {headerRows.map((row, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input
                          type="text"
                          className="form-control font-mono"
                          aria-label={`Nome do header ${idx + 1}`}
                          placeholder="X-Total-Count"
                          value={row.name}
                          onChange={(e) => setHeaderRows(headerRows.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))}
                          style={{ flex: 1 }}
                        />
                        <input
                          type="text"
                          className="form-control font-mono"
                          aria-label={`Valor do header ${idx + 1}`}
                          placeholder="42"
                          value={row.value}
                          onChange={(e) => setHeaderRows(headerRows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Remover header ${row.name || idx + 1}`}
                          title="Remover header"
                          onClick={() => setHeaderRows(headerRows.filter((_, i) => i !== idx))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB: SCHEMA & PREVIEW */}
            {activeTab === 'schema' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', flex: 1, minHeight: '480px' }}>
                {/* Lado Esquerdo: Editor Monaco do Modelo */}
                <div className="card-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 className="card-title"><Code2 size={17} /> Modelo / Estrutura da Classe</h3>
                    <button className="btn-secondary btn-sm" onClick={() => generatePreview(formData.schema)}>
                      <RotateCcw size={13} /> Atualizar Preview
                    </button>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Cole o modelo da documentação. O MockForge infere os tipos automaticamente.
                  </p>
                  <div style={{ flex: 1, minHeight: '360px', border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                    <Editor
                      height="100%"
                      defaultLanguage="json"
                      theme="vs-dark"
                      value={formData.schema || ''}
                      onChange={(val) => {
                        const newSchema = val || '';
                        setFormData({ ...formData, schema: newSchema });
                        if (schemaDebounceRef.current) {
                          clearTimeout(schemaDebounceRef.current);
                        }
                        schemaDebounceRef.current = setTimeout(() => {
                          extractSchemaFields(newSchema, fieldOverridesMap, true);
                        }, 800);
                      }}
                      options={{ minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false }}
                    />
                  </div>
                </div>

                {/* Lado Direito: Live Preview */}
                <div className="card-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 className="card-title"><Zap size={17} /> Visualização da Massa de Dados (Preview)</h3>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <label htmlFor="preview-count" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Qtde:</label>
                      <input
                        id="preview-count"
                        type="number"
                        min={1}
                        max={100}
                        className="form-control"
                        style={{ width: '72px', height: '28px', fontSize: '0.78rem' }}
                        value={previewCount}
                        onChange={(e) => {
                          const n = Math.min(100, Math.max(1, Number(e.target.value) || 1));
                          setPreviewCount(n);
                          generatePreview(formData.schema, n);
                        }}
                      />
                    </div>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Massa de dados que será devolvida pelo servidor para a aplicação cliente.
                  </p>
                  <div style={{ flex: 1, minHeight: '360px', border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                    <Editor
                      height="100%"
                      defaultLanguage="json"
                      theme="vs-dark"
                      value={previewData}
                      options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB: OVERRIDES & TIPAGEM DE CAMPOS */}
            {activeTab === 'overrides' && (
              <div className="card-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <h3 className="card-title"><SlidersHorizontal size={17} /> Mapeador & Ajuste Fino de Tipagem de Campos</h3>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Defina exatamente o formato e gerador de cada campo extraído do seu modelo. (Ex: Altere "cnpjEmpresa" para CNPJ Formatado ou "numeroGtv" para Apenas Números em String).
                    </p>
                  </div>
                  <button className="btn-secondary btn-sm" onClick={() => extractSchemaFields(formData.schema!, fieldOverridesMap)}>
                    <RotateCcw size={13} /> Re-extrair Campos
                  </button>
                </div>

                <div style={{ overflowX: 'auto', marginTop: '10px' }}>
                  <table className="logs-table">
                    <thead>
                      <tr>
                        <th>Caminho do Campo (Field Path)</th>
                        <th>Tipo no Exemplo</th>
                        <th>Gerador / Preset Selecionado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {extractedFields.length === 0 ? (
                        <tr>
                          <td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '16px' }}>
                            Nenhum campo estruturado detectado no modelo JSON. Cole uma estrutura válida na aba "Modelo JSON & Schema".
                          </td>
                        </tr>
                      ) : (
                        extractedFields.map((field) => (
                          <tr key={field.path}>
                            <td className="font-mono" style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                              {field.path}
                            </td>
                            <td>
                              <span style={{
                                fontSize: '0.7rem',
                                padding: '2px 7px',
                                borderRadius: '4px',
                                background: 'rgba(51, 65, 85, 0.5)',
                                color: 'var(--accent-cyan)',
                                fontFamily: 'monospace'
                              }}>
                                {field.detectedType}
                              </span>
                            </td>
                            <td>
                              <select
                                className="form-control"
                                style={{ height: '30px', fontSize: '0.78rem' }}
                                value={fieldOverridesMap[field.path] || 'auto'}
                                onChange={(e) => updateFieldOverride(field.path, e.target.value)}
                              >
                                {PRESET_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB: PLAYGROUND (TESTADOR INTEGRADO) */}
            {activeTab === 'playground' && (
              <div className="card-panel">
                <h3 className="card-title"><Play size={17} /> Testador de API (Playground estilo Postman)</h3>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <select
                    className="form-control"
                    style={{ width: '120px', fontWeight: 'bold' }}
                    value={testMethod}
                    onChange={(e) => setTestMethod(e.target.value)}
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>

                  <input
                    type="text"
                    className="form-control font-mono"
                    style={{ flex: 1 }}
                    value={formData.path || ''}
                    readOnly
                  />

                  <button className="btn-primary btn-sm" onClick={executeTestRequest} disabled={isTesting}>
                    {isTesting ? 'Enviando...' : 'Disparar Request 🚀'}
                  </button>
                </div>

                {['POST', 'PUT', 'PATCH'].includes(testMethod) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                    <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Payload da Requisição (Request Body JSON)</label>
                    <div style={{ height: '130px', border: '1px solid var(--border-color)', borderRadius: '6px', overflow: 'hidden' }}>
                      <Editor
                        height="100%"
                        defaultLanguage="json"
                        theme="vs-dark"
                        value={testBody}
                        onChange={(v) => setTestBody(v || '')}
                        options={{ minimap: { enabled: false }, fontSize: 13 }}
                      />
                    </div>
                  </div>
                )}

                <hr style={{ borderColor: 'var(--border-color)', margin: '10px 0' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Resposta do Servidor (Response)</h4>
                  {testStatus !== null && (
                    <div style={{ display: 'flex', gap: '10px', fontSize: '0.78rem' }}>
                      <span>Status: <strong style={{ color: testStatus < 300 ? '#10B981' : '#EF4444' }}>{testStatus}</strong></span>
                      <span>Tempo: <strong>{testTime} ms</strong></span>
                    </div>
                  )}
                </div>

                {Object.keys(testResponseHeaders).length > 0 && (
                  <div className="font-mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '6px 0', lineHeight: 1.6 }}>
                    {Object.entries(testResponseHeaders).map(([key, value]) => (
                      <div key={key}><strong style={{ color: 'var(--text-main)' }}>{key}:</strong> {value}</div>
                    ))}
                  </div>
                )}

                <div style={{ height: '240px', border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                  <Editor
                    height="100%"
                    defaultLanguage="json"
                    theme="vs-dark"
                    value={testResponse || '// Clique em Disparar Request para testar o mock'}
                    options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13 }}
                  />
                </div>

                <hr style={{ borderColor: 'var(--border-color)', margin: '14px 0' }} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <h4 style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>Gerador de Código (Snippets)</h4>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <select 
                      className="form-control" 
                      style={{ width: '160px', height: '28px', fontSize: '0.75rem', padding: '0 8px' }}
                      value={snippetLanguage}
                      onChange={(e) => setSnippetLanguage(e.target.value)}
                    >
                      <option value="delphi">Delphi (REST Client)</option>
                      <option value="curl">cURL</option>
                      <option value="fetch">Fetch (JS)</option>
                      <option value="axios">Axios (JS)</option>
                      <option value="python">Python (Requests)</option>
                      <option value="java">Java (HttpClient)</option>
                      <option value="php">PHP (cURL)</option>
                      <option value="csharp">C# (HttpClient)</option>
                    </select>
                    <button className="btn-secondary btn-sm" onClick={copySnippet} style={{ padding: '0 8px', height: '28px' }}>
                      <Copy size={14} /> Copiar
                    </button>
                  </div>
                </div>

                <div style={{ height: '180px', border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden' }}>
                  <Editor
                    height="100%"
                    language={snippetLanguage === 'python' ? 'python' : snippetLanguage === 'delphi' ? 'pascal' : snippetLanguage === 'curl' ? 'shell' : snippetLanguage === 'java' ? 'java' : snippetLanguage === 'php' ? 'php' : snippetLanguage === 'csharp' ? 'csharp' : 'javascript'}
                    theme="vs-dark"
                    value={generateSnippet()}
                    options={{ readOnly: true, minimap: { enabled: false }, fontSize: 13 }}
                  />
                </div>
              </div>
            )}

            {/* TAB: LOGS DE REQUISIÇÕES */}
            {activeTab === 'logs' && (
              <div className="card-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h3 className="card-title"><Terminal size={17} /> Histórico de Chamadas e Telemetria</h3>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Acompanhe as requisições recebidas pelo Mock Server em tempo real.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <select
                      className="form-control font-mono"
                      style={{ height: '30px', fontSize: '0.78rem' }}
                      value={selectedEndpoint?.id || ''}
                      onChange={(e) => {
                        const targetEp = endpoints.find(ep => ep.id === e.target.value);
                        if (targetEp) {
                          selectEndpointItem(targetEp);
                        } else {
                          setSelectedEndpoint(null);
                          fetchLogs();
                        }
                      }}
                    >
                      <option value="">🌐 Todos os Mocks</option>
                      {endpoints.map(ep => (
                        <option key={ep.id} value={ep.id}>
                          {ep.method} {ep.path} ({ep.name})
                        </option>
                      ))}
                    </select>

                    <button className="btn-secondary btn-sm" onClick={fetchLogs}>
                      <RotateCcw size={13} /> Atualizar Logs
                    </button>
                    <button className="btn-secondary btn-sm" onClick={handleClearLogs} style={{ color: '#EF4444' }} title="Limpar histórico de requisições">
                      <Trash2 size={13} /> Limpar Logs
                    </button>
                  </div>
                </div>

                <div style={{ overflowX: 'auto', marginTop: '8px' }}>
                  <table className="logs-table">
                    <thead>
                      <tr>
                        <th>Horário</th>
                        <th>Método</th>
                        <th>Path</th>
                        <th>Status</th>
                        <th>Latência</th>
                        <th>Observação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs.filter(log => !selectedEndpoint?.id || log.endpointId === selectedEndpoint.id).length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px' }}>
                            Nenhum log registrado para este filtro.
                          </td>
                        </tr>
                      ) : (
                        logs
                          .filter(log => !selectedEndpoint?.id || log.endpointId === selectedEndpoint.id)
                          .map((log) => (
                            <tr key={log.id}>
                              <td className="font-mono">{new Date(log.timestamp).toLocaleTimeString()}</td>
                              <td><span className={`method-badge ${log.method.toLowerCase()}`}>{log.method}</span></td>
                              <td className="font-mono">{log.path}</td>
                              <td>
                                <span style={{ color: log.statusCode < 300 ? '#10B981' : '#EF4444', fontWeight: 600 }}>
                                  {log.statusCode}
                                </span>
                              </td>
                              <td>{log.responseDelay}ms</td>
                              <td>
                                {log.isSimulatedError === 1 ? (
                                  <span style={{ color: '#EF4444', fontSize: '0.75rem', background: 'rgba(239,68,68,0.1)', padding: '2px 6px', borderRadius: '4px' }}>
                                    ⚠️ Simulated Chaos
                                  </span>
                                ) : (
                                  <span style={{ color: '#10B981', fontSize: '0.75rem' }}>Success</span>
                                )}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'versions' && (
              <div className="card-panel">
                <div>
                  <h3 className="card-title"><Clock size={17} /> Histórico de Versões</h3>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    Cada edição salva no mock gera uma versão anterior aqui. Restaure para recuperar de um edit acidental.
                  </p>
                </div>

                <div style={{ overflowX: 'auto', marginTop: '8px' }}>
                  <table className="logs-table">
                    <thead>
                      <tr>
                        <th>Versão</th>
                        <th>Data</th>
                        <th>Alterado por</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {versions.length === 0 ? (
                        <tr>
                          <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px' }}>
                            Nenhuma versão anterior registrada para este mock ainda.
                          </td>
                        </tr>
                      ) : (
                        versions.map((v) => (
                          <tr key={v.id}>
                            <td className="font-mono">#{v.version}</td>
                            <td className="font-mono">{new Date(v.changedAt).toLocaleString()}</td>
                            <td>{v.changedByName || '—'}</td>
                            <td style={{ textAlign: 'right' }}>
                              <button className="btn-secondary btn-sm" onClick={() => handleRestoreVersion(v)}>
                                <RotateCcw size={13} /> Restaurar
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>

      {showSettings && currentUser && (
        <Settings 
          user={currentUser}
          onClose={() => setShowSettings(false)} 
          apiFetch={apiFetch} 
          showNotification={showNotification}
          setConfirmDialog={setConfirmDialog}
          onWorkspacesChange={fetchCurrentUser}
        />
      )}
    </div>
  );
}

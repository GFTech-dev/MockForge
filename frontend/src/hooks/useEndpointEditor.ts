import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiSend } from '../api';
import { editorSnapshot, headersToRows, newEndpointTemplate, parseOverrides } from '../lib/endpointForm';
import type { Endpoint, EndpointForm, FieldOverrides, HeaderRow, SchemaField } from '../types';

const SCHEMA_DEBOUNCE_MS = 800;

/**
 * Estado do editor de mock: formulário, overrides de campos, headers, preview e campos extraídos do schema.
 * `isDirty` compara o que está na tela com a versão carregada (#22).
 */
export function useEndpointEditor(workspaceId: string | undefined) {
  const [selected, setSelected] = useState<Endpoint | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form, setForm] = useState<EndpointForm>({});
  const [overrides, setOverrides] = useState<FieldOverrides>({});
  const [headerRows, setHeaderRows] = useState<HeaderRow[]>([]);
  const [baseline, setBaseline] = useState<string | null>(null);

  const [extractedFields, setExtractedFields] = useState<SchemaField[]>([]);
  const [previewData, setPreviewData] = useState('');
  const [previewCount, setPreviewCountState] = useState(1);

  // Referências para que callbacks com atraso (debounce) usem sempre os valores atuais.
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const previewCountRef = useRef(previewCount);
  previewCountRef.current = previewCount;
  const schemaRef = useRef(form.schema ?? '');
  schemaRef.current = form.schema ?? '';

  const schemaDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extractRequestRef = useRef(0);
  const previewRequestRef = useRef(0);

  const cancelDebounce = () => {
    if (schemaDebounceRef.current) clearTimeout(schemaDebounceRef.current);
    schemaDebounceRef.current = null;
  };
  useEffect(() => cancelDebounce, []);

  const generatePreview = useCallback(async (schema: string, count: number, fieldOverrides: FieldOverrides) => {
    const requestId = ++previewRequestRef.current;
    try {
      const res = await apiSend('/_admin/preview', 'POST', { schema, count, fieldOverrides });
      const data = await res.json();
      if (requestId !== previewRequestRef.current) return; // resposta de uma chamada anterior
      setPreviewData(res.ok ? JSON.stringify(data, null, 2) : `// ${data?.error || 'Erro ao gerar preview do modelo'}`);
    } catch {
      if (requestId === previewRequestRef.current) setPreviewData('// Erro ao gerar preview do modelo');
    }
  }, []);

  const extractFields = useCallback(async (schema: string) => {
    const requestId = ++extractRequestRef.current;
    try {
      const res = await apiSend('/_admin/extract-fields', 'POST', { schema });
      if (!res.ok || requestId !== extractRequestRef.current) return;
      const fields: SchemaField[] = await res.json();
      if (requestId === extractRequestRef.current) setExtractedFields(Array.isArray(fields) ? fields : []);
    } catch (err) {
      if (requestId === extractRequestRef.current) console.error('Erro ao extrair campos do schema:', err);
    }
  }, []);

  const loadInto = useCallback(
    (data: EndpointForm, saved: Endpoint | null) => {
      cancelDebounce();
      const parsedOverrides = parseOverrides(data.fieldOverrides);
      const rows = headersToRows(data.responseHeaders);
      setSelected(saved);
      setIsNew(!saved);
      setForm(data);
      setOverrides(parsedOverrides);
      setHeaderRows(rows);
      setBaseline(editorSnapshot(data, parsedOverrides, rows, workspaceId));
      setExtractedFields([]);
      extractFields(data.schema ?? '');
      generatePreview(data.schema ?? '', previewCountRef.current, parsedOverrides);
    },
    [workspaceId, extractFields, generatePreview]
  );

  /** Abre um mock salvo para edição. */
  const load = useCallback((endpoint: Endpoint) => loadInto(endpoint, endpoint), [loadInto]);

  /** Abre o formulário de um mock novo. */
  const startNew = useCallback(() => loadInto(newEndpointTemplate(), null), [loadInto]);

  /** Fecha o editor (nenhum mock aberto). */
  const clear = useCallback(() => {
    cancelDebounce();
    setSelected(null);
    setIsNew(false);
    setForm({});
    setOverrides({});
    setHeaderRows([]);
    setBaseline(null);
    setExtractedFields([]);
    setPreviewData('');
  }, []);

  const updateForm = useCallback((patch: EndpointForm) => setForm((prev) => ({ ...prev, ...patch })), []);

  /** Edição do schema no Monaco: re-extrai campos e atualiza o preview depois de uma pausa na digitação. */
  const setSchema = useCallback(
    (schema: string) => {
      setForm((prev) => ({ ...prev, schema }));
      cancelDebounce();
      schemaDebounceRef.current = setTimeout(() => {
        extractFields(schema);
        generatePreview(schema, previewCountRef.current, overridesRef.current);
      }, SCHEMA_DEBOUNCE_MS);
    },
    [extractFields, generatePreview]
  );

  const setOverride = useCallback(
    (fieldPath: string, preset: string) => {
      const updated = { ...overridesRef.current, [fieldPath]: preset };
      setOverrides(updated);
      generatePreview(schemaRef.current, previewCountRef.current, updated);
    },
    [generatePreview]
  );

  const setPreviewCount = useCallback(
    (count: number) => {
      setPreviewCountState(count);
      generatePreview(schemaRef.current, count, overridesRef.current);
    },
    [generatePreview]
  );

  const refreshPreview = useCallback(
    () => generatePreview(schemaRef.current, previewCountRef.current, overridesRef.current),
    [generatePreview]
  );

  const reextractFields = useCallback(() => extractFields(schemaRef.current), [extractFields]);

  const isOpen = Boolean(selected) || isNew;
  const isDirty = useMemo(
    () => isOpen && baseline !== null && editorSnapshot(form, overrides, headerRows, workspaceId) !== baseline,
    [isOpen, baseline, form, overrides, headerRows, workspaceId]
  );

  return {
    selected,
    isNew,
    isOpen,
    isDirty,
    form,
    overrides,
    headerRows,
    extractedFields,
    previewData,
    previewCount,
    load,
    startNew,
    clear,
    updateForm,
    setSchema,
    setOverride,
    setHeaderRows,
    setPreviewCount,
    refreshPreview,
    reextractFields
  };
}

export type EndpointEditor = ReturnType<typeof useEndpointEditor>;

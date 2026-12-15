import { lazy, Suspense } from 'react';
import type { EditorProps } from '@monaco-editor/react';

// O Monaco (vários MB) só é baixado quando um editor aparece na tela.
const MonacoEditor = lazy(() => import('../lib/monaco'));

/** Editor de código do painel: o Editor do @monaco-editor/react com o Monaco local. */
export default function CodeEditor(props: EditorProps) {
  return (
    <Suspense fallback={<div className="editor-loading" role="status">Carregando editor...</div>}>
      <MonacoEditor {...props} />
    </Suspense>
  );
}

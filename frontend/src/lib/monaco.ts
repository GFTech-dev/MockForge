/**
 * Monaco empacotado com o painel, em vez de baixado do jsDelivr em tempo de execução (padrão do
 * @monaco-editor/react): sem JavaScript de CDN de terceiros no painel e funcionando em rede sem internet.
 * Este módulo é carregado sob demanda (ver components/CodeEditor.tsx), então o Monaco não pesa no carregamento inicial.
 */
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  }
};

loader.config({ monaco });

export default Editor;

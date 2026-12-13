import * as monaco from 'monaco-editor/editor/editor.api.js';
import 'monaco-editor/features/register.all.js';
import 'monaco-editor/languages/definitions/python/register.js';
import 'monaco-editor/language/json/monaco.contribution.js';

self.MonacoEnvironment = {
  getWorker(_moduleId, label) {
    const path = label === 'json' ? '/workbench/editor/json.worker.js' : '/workbench/editor/editor.worker.js';
    return new Worker(path + new URL(import.meta.url).search, { type: 'module' });
  },
};
monaco.editor.defineTheme('kernelbench', {
  base: 'vs-dark', inherit: true,
  rules: [{ token: 'keyword', foreground: '91E87D' }, { token: 'string', foreground: 'C2D7A5' }, { token: 'comment', foreground: '7A897E' }],
  colors: { 'editor.background': '#080a08', 'editor.foreground': '#E1E9E0', 'editorLineNumber.foreground': '#637063',
    'editorCursor.foreground': '#91E87D', 'editor.selectionBackground': '#284527', 'editor.lineHighlightBackground': '#121912' },
});
export function createEditor(container, options) {
  return monaco.editor.create(container, {
    ...options, editContext: false, theme: 'kernelbench', automaticLayout: true, minimap: { enabled: false },
    fontSize: 12, lineHeight: 20, padding: { top: 12, bottom: 12 }, scrollBeyondLastLine: false,
    wordWrap: 'off', tabSize: 4, folding: true, renderLineHighlight: 'line',
    stickyScroll: { enabled: false }, overviewRulerLanes: 0, fixedOverflowWidgets: true,
  });
}

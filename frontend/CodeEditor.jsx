import { useEffect, useId, useRef, useState } from 'react';
import { updateCodeContext, removeCodeContext, focusCodeContext } from './copilot-context';

export default function CodeEditor({ name, id, label = 'Python code', value, defaultValue = '', readOnly = false, language = 'python', height = 300, required = false, chrome = true, compactControls = true, metadata, onChange, contextEnabled = true, compactCode = false }) {
  const [text, setText] = useState(value ?? defaultValue);
  const contextId = useId();
  useEffect(() => { if (contextEnabled) updateCodeContext(contextId, { label, source: text, language, readOnly }); else removeCodeContext(contextId); }, [contextId, label, text, language, readOnly, contextEnabled]);
  useEffect(() => () => removeCodeContext(contextId), [contextId]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const container = useRef(null);
  const instance = useRef(null);
  const current = useRef(text);
  current.current = text;
  useEffect(() => {
    let disposed = false;
    let subscription;
    const moduleUrl = '/workbench/editor/monaco.js?v=' + (typeof __EDITOR_VERSION__ === 'undefined' ? 'shared' : __EDITOR_VERSION__);
    import(moduleUrl).then(({ createEditor }) => {
      if (disposed) return;
      const editor = createEditor(container.current, { value: current.current, language, readOnly, ariaLabel: label });
      instance.current = editor;
      subscription = editor.onDidChangeModelContent(() => { setText(editor.getValue()); onChange?.({ target: { value: editor.getValue() } }); });
      setReady(true);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; subscription?.dispose(); const model = instance.current?.getModel(); instance.current?.dispose(); model?.dispose(); instance.current = null; };
  }, []);
  useEffect(() => {
    if (value !== undefined) {
      setText(value);
      const editor = instance.current;
      if (editor && editor.getValue() !== value) {
        const previous = editor.getValue();
        const follow = readOnly && editor.getScrollTop() + editor.getLayoutInfo().height >= editor.getScrollHeight() - 40;
        if (readOnly && value.startsWith(previous)) {
          const end = editor.getModel().getPositionAt(previous.length);
          editor.getModel().applyEdits([{ range: { startLineNumber: end.lineNumber, startColumn: end.column,
            endLineNumber: end.lineNumber, endColumn: end.column }, text: value.slice(previous.length) }]);
        } else editor.setValue(value);
        if (follow) editor.revealLine(editor.getModel().getLineCount());
      }
    }
  }, [value]);
  useEffect(() => {
    instance.current?.updateOptions({ readOnly, ariaLabel: label, fontSize: expanded ? 17 : 12, lineHeight: expanded ? 27 : compactCode ? 19 : 20,
      ...(compactCode ? { glyphMargin: false, folding: false, lineNumbersMinChars: 3, lineDecorationsWidth: 12, padding: { top: 12, bottom: 12 } } : {}),
    });
    instance.current?.layout();
  }, [readOnly, label, ready, expanded, compactCode]);
  useEffect(() => {
    if (!expanded) return;
    const escape = event => { if (event.key === 'Escape') setExpanded(false); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [expanded]);
  const editor = <div className="code-editor" style={{ height: expanded ? '100%' : height }}>
    <div className="monaco-host" ref={container} hidden={!ready} />
    {!ready && <textarea id={id} aria-label={label} value={text} readOnly={readOnly} required={required}
      onChange={event => { setText(event.target.value); onChange?.(event); }} style={{ whiteSpace: 'pre' }} spellCheck={false} maxLength={100000} />}
    {name && <input type="hidden" name={name} value={text} />}
    {!ready && !failed && <span className="editor-loading" role="status">Loading code editor…</span>}
  </div>;
  return <section className={`mac-terminal${expanded ? ' terminal-expanded' : ''}`} aria-label={label} onFocusCapture={() => focusCodeContext(contextId)}>
    <header className="terminal-toolbar">
      <span className="terminal-lights">
        <i aria-hidden="true" />
        <button className="terminal-expand-light" type="button" aria-label={expanded ? `Restore ${label}` : `Expand ${label}`} aria-expanded={expanded} title={expanded ? 'Restore code (Esc)' : 'Expand code'} onClick={() => setExpanded(!expanded)} />
        <i aria-hidden="true" />
      </span>
      <span className="terminal-title">{label}</span>
    </header>
    {editor}
    <footer className="terminal-footer"><span>{language} · {readOnly ? 'Read only' : 'Editable'}{metadata && <span className="terminal-metadata"> · {metadata}</span>}</span><span role="status">{`${text.split('\n').length} lines`}</span></footer>
  </section>;
}

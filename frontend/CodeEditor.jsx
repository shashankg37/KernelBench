import { useEffect, useRef, useState } from 'react';

export default function CodeEditor({ name, id, label = 'Python code', value, defaultValue = '', readOnly = false, language = 'python', height = 300, required = false }) {
  const [text, setText] = useState(value ?? defaultValue);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const container = useRef(null);
  const instance = useRef(null);
  const current = useRef(text);
  current.current = text;
  useEffect(() => {
    let disposed = false;
    let subscription;
    const moduleUrl = '/workbench/editor/monaco.js?v=' + __EDITOR_VERSION__;
    import(moduleUrl).then(({ createEditor }) => {
      if (disposed) return;
      const editor = createEditor(container.current, { value: current.current, language, readOnly, ariaLabel: label });
      instance.current = editor;
      subscription = editor.onDidChangeModelContent(() => setText(editor.getValue()));
      setReady(true);
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; subscription?.dispose(); const model = instance.current?.getModel(); instance.current?.dispose(); model?.dispose(); instance.current = null; };
  }, []);
  useEffect(() => {
    if (value !== undefined) {
      setText(value);
      if (instance.current && instance.current.getValue() !== value) instance.current.setValue(value);
    }
  }, [value]);
  useEffect(() => { instance.current?.updateOptions({ readOnly, ariaLabel: label }); }, [readOnly, label, ready]);
  return <div className="code-editor" style={{ height }}>
    <div className="monaco-host" ref={container} hidden={!ready} />
    {!ready && <textarea id={id} aria-label={label} value={text} readOnly={readOnly} required={required}
      onChange={event => setText(event.target.value)} spellCheck={false} maxLength={100000} />}
    {name && <input type="hidden" name={name} value={text} />}
    {!ready && !failed && <span className="editor-loading" role="status">Loading code editor…</span>}
  </div>;
}

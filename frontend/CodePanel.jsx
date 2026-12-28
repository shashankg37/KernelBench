import CodeEditor from './CodeEditor';

export default function CodePanel({ children, label = 'Recorded evidence', language = 'json' }) {
  const text = typeof children === 'string' ? children : JSON.stringify(children, null, 2);
  return <CodeEditor value={text ?? ''} label={label} language={language} readOnly height={220} />;
}

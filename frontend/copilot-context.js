const entries = new Map();
const listeners = new Set();
let focused = null;
let snapshot = null;
function publish() {
  snapshot = entries.get(focused) || [...entries.values()].find(item => !item.readOnly) || [...entries.values()].find(item => /reference|pytorch/i.test(item.label)) || [...entries.values()][0] || null;
  listeners.forEach(listener => listener());
}
export function updateCodeContext(id, value) { entries.set(id, value); publish(); }
export function removeCodeContext(id) { entries.delete(id); if (focused === id) focused = null; publish(); }
export function focusCodeContext(id) { focused = id; publish(); }
export const subscribeCodeContext = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const getCodeContext = () => snapshot;
export const serverCodeContext = () => null;


export const starterReference = 'import torch\n\ndef reference(x):\n    return torch.relu(x)';
const draftKey = 'kernelbench-reference-draft';
export function getReferenceDraft() {
  try {
    const source = sessionStorage.getItem(draftKey);
    if (source?.trim()) return { label: 'reference.py (draft)', source, language: 'python' };
  } catch {}
  return { label: 'reference.py (ReLU example)', source: starterReference, language: 'python' };
}
export function saveReferenceDraft(source) {
  try { sessionStorage.setItem(draftKey, source); } catch {}
}
export function getActiveRun() {
  try { return sessionStorage.getItem('kernelbench-active-run') || undefined; } catch { return undefined; }
}
export function resolveCodeSource(attachment, editor, run) {
  if (attachment) return attachment;
  if (editor?.source?.trim() && editor.language === 'python') return editor;
  if (run?.spec?.reference_code?.trim()) return { label: 'reference.py', source: run.spec.reference_code, language: 'python' };
  return getReferenceDraft();
}

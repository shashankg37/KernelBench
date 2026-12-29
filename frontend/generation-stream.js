// Decode only complete JSON escapes. A trailing escape is held until the next snapshot.
function readString(text, start) {
  if (text[start] !== '"') return null;
  let value = '';
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i];
    if (char === '"') return { value, end: i + 1, complete: true };
    if (char !== '\\') { value += char; continue; }
    if (i + 1 >= text.length) break;
    const size = text[i + 1] === 'u' ? 6 : 2;
    if (i + size > text.length) break;
    try { value += JSON.parse('"' + text.slice(i, i + size) + '"'); }
    catch { return { value, end: text.length, complete: false }; }
    i += size - 1;
  }
  return { value, end: text.length, complete: false };
}

export function partialCandidates(output = '') {
  const text = output.replace(/^\s*```(?:json)?\s*/i, '');
  const prefix = /^\s*\{\s*"candidates"\s*:\s*\[/.exec(text);
  if (!prefix) return [];
  let cursor = prefix[0].length;
  const candidates = [];
  const whitespace = () => { while (/\s/.test(text[cursor] ?? '') && cursor < text.length) cursor++; };
  while (cursor < text.length && candidates.length < 3) {
    whitespace();
    if (text[cursor++] !== '{') break;
    const candidate = { code: '', strategy_note: '' };
    candidates.push(candidate);
    while (cursor < text.length) {
      whitespace();
      const key = readString(text, cursor);
      if (!key?.complete) return candidates;
      cursor = key.end;
      whitespace();
      if (text[cursor++] !== ':') return candidates;
      whitespace();
      const field = readString(text, cursor);
      if (!field) return candidates;
      if (key.value === 'code' || key.value === 'strategy_note') candidate[key.value] = field.value;
      if (!field.complete) return candidates;
      cursor = field.end;
      whitespace();
      if (text[cursor] === '}') { cursor++; break; }
      if (text[cursor++] !== ',') return candidates;
    }
    whitespace();
    if (text[cursor++] !== ',') break;
  }
  return candidates;
}

export function candidatesWithPreviews(run) {
  const candidates = [...(run?.candidates ?? [])];
  for (const stream of run?.generation_streams ?? []) {
    const recorded = candidates.filter(candidate => candidate.round_index === stream.round_index);
    partialCandidates(stream.output).forEach((candidate, index) => {
      if (index < recorded.length) return;
      candidates.push({ ...candidate, candidate_id: `draft-${stream.round_index}-${index}`,
        round_index: stream.round_index, stream_state: stream.state, evaluations: [] });
    });
  }
  return candidates;
}

export function newestRun(...runs) {
  return runs.filter(Boolean).reduce((latest, run) =>
    (run.events?.at(-1)?.event_id ?? 0) > (latest?.events?.at(-1)?.event_id ?? -1) ? run : latest, null);
}

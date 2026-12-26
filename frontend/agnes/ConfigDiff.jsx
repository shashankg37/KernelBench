import React from "react";
// Configuration JSON is small; an LCS keeps unchanged lines aligned while edits
// appear as explicit additions/removals instead of coloring entire documents.
export function diffLines(before, after) {
  const a = before.split("\n"),
    b = after.split("\n");
  const lengths = Array.from(
    { length: a.length + 1 },
    () => new Uint16Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lengths[i][j] =
        a[i] === b[j]
          ? 1 + lengths[i + 1][j + 1]
          : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  const lines = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ type: "unchanged", text: a[i++] });
      j++;
    } else if (
      i < a.length &&
      (j === b.length || lengths[i + 1][j] >= lengths[i][j + 1])
    )
      lines.push({ type: "removed", text: a[i++] });
    else lines.push({ type: "added", text: b[j++] });
  }
  return lines;
}
export default function ConfigDiff({ before, after }) {
  if (before.length + after.length > 60000 || before.split('\n').length + after.split('\n').length > 800) {
    return <p role="status">This draft is too large for the inline diff. Reduce it to inspect individual changes.</p>;
  }
  return (
    <div className="line-diff" aria-label="Configuration changes">
      <p>− Removed , + Added , Unmarked lines are unchanged</p>
      <pre>
        {diffLines(before, after).map((line, i) => (
          <span key={i} className={line.type}>
            <b aria-label={line.type}>
              {line.type === "added"
                ? "+"
                : line.type === "removed"
                  ? "−"
                  : " "}
            </b>
            {line.text}
            {"\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

// A unified diff per file, folded, with removed and added lines in red and green and long
// unchanged stretches hidden (client 0005 decision 4).
import { useState } from "react";

interface FileDiff {
  name: string;
  lines: string[];
}

/** Splits `git show` / `git diff` output into files; text before the first file (commit headers) is dropped. */
export function splitDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  for (const line of diff.replace(/\r\n/g, "\n").split("\n")) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) {
      cur = { name: m[2]!, lines: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    if (/^(index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename )/.test(line)) continue;
    cur.lines.push(line);
  }
  return files;
}

const KEEP = 3;

function Lines({ lines }: { lines: string[] }) {
  const [shown, setShown] = useState<Set<number>>(new Set());
  const out: React.ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.startsWith(" ") || line === "") {
      let j = i;
      while (j < lines.length && (lines[j]!.startsWith(" ") || lines[j] === "")) j++;
      const run = j - i;
      if (run > KEEP * 2 + 1 && !shown.has(i)) {
        const start = i;
        for (let k = i; k < i + KEEP; k++) out.push(<div key={k} className="diff-line">{lines[k]}</div>);
        out.push(
          <button key={`f${i}`} className="link small diff-fold" onClick={() => setShown(new Set([...shown, start]))}>
            … {run - KEEP * 2} unchanged lines
          </button>,
        );
        for (let k = j - KEEP; k < j; k++) out.push(<div key={k} className="diff-line">{lines[k]}</div>);
      } else for (let k = i; k < j; k++) out.push(<div key={k} className="diff-line">{lines[k]}</div>);
      i = j;
      continue;
    }
    const cls = line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : line.startsWith("@@") ? "hunk" : "";
    out.push(
      <div key={i} className={`diff-line ${cls}`}>
        {line}
      </div>,
    );
    i++;
  }
  return <div className="diff-body">{out}</div>;
}

export function Diff({ diff }: { diff: string }) {
  const files = splitDiff(diff);
  if (!files.length) return <pre className="context small">{diff || "(no changes)"}</pre>;
  return (
    <div className="diff">
      {files.map((f, i) => (
        <details key={`${f.name}-${i}`} className="diff-file">
          <summary>
            <code>{f.name}</code> <span className="ok">+{f.lines.filter((l) => l.startsWith("+")).length}</span> <span className="bad">−{f.lines.filter((l) => l.startsWith("-")).length}</span>
          </summary>
          <Lines lines={f.lines} />
        </details>
      ))}
    </div>
  );
}

/**
 * Unified git diff rendered stacked (one column) or split (old | new), with line numbers.
 * Colours come from CSS variables, so Settings → Diffs → colours (red/green or blue/orange) applies everywhere.
 */
import React, { useMemo } from 'react';

type Kind = 'ctx' | 'add' | 'del' | 'hunk' | 'meta';
interface Line {
  kind: Kind;
  text: string;
  old?: number;
  new?: number;
}

/** Parses a unified diff into typed lines with old/new line numbers. */
export function parseDiff(diff: string): Line[] {
  const out: Line[] = [];
  let oldNo = 0;
  let newNo = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('@@')) {
      const m = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldNo = Number(m[1]);
        newNo = Number(m[2]);
      }
      out.push({ kind: 'hunk', text: raw });
    } else if (raw.startsWith('+++') || raw.startsWith('---') || raw.startsWith('diff ') || raw.startsWith('index ') || raw.startsWith('new file') || raw.startsWith('deleted file') || raw.startsWith('\\')) {
      out.push({ kind: 'meta', text: raw });
    } else if (raw.startsWith('+')) {
      out.push({ kind: 'add', text: raw.slice(1), new: newNo++ });
    } else if (raw.startsWith('-')) {
      out.push({ kind: 'del', text: raw.slice(1), old: oldNo++ });
    } else {
      out.push({ kind: 'ctx', text: raw.startsWith(' ') ? raw.slice(1) : raw, old: oldNo++, new: newNo++ });
    }
  }
  while (out.length && out[out.length - 1].kind === 'ctx' && !out[out.length - 1].text) out.pop();
  return out;
}

/** Pairs deletions with the additions that follow them, so split view lines up edits side by side. */
function toRows(lines: Line[]) {
  const rows: Array<{ left?: Line; right?: Line; full?: Line }> = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.kind === 'hunk' || line.kind === 'meta') {
      if (line.kind === 'hunk') rows.push({ full: line });
      i += 1;
    } else if (line.kind === 'ctx') {
      rows.push({ left: line, right: line });
      i += 1;
    } else {
      const dels: Line[] = [];
      const adds: Line[] = [];
      while (i < lines.length && lines[i].kind === 'del') dels.push(lines[i++]);
      while (i < lines.length && lines[i].kind === 'add') adds.push(lines[i++]);
      for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ left: dels[k], right: adds[k] });
    }
  }
  return rows;
}

const MAX_LINES = 4000;

export function DiffView({ diff, layout }: { diff: string; layout: 'stacked' | 'split' }) {
  const lines = useMemo(() => parseDiff(diff).slice(0, MAX_LINES), [diff]);
  if (!diff.trim()) return <p className="hint diff-empty">—</p>;

  if (layout === 'split') {
    const rows = toRows(lines);
    return (
      <div className="diff is-split" role="table">
        {rows.map((row, i) =>
          row.full ? (
            <div key={i} className="diff-row is-hunk">
              <span className="diff-hunk">{row.full.text}</span>
            </div>
          ) : (
            <div key={i} className="diff-row">
              <span className={`diff-num ${row.left?.kind || 'blank'}`}>{row.left?.old ?? ''}</span>
              <span className={`diff-code ${row.left ? row.left.kind : 'blank'}`}>{row.left?.text ?? ''}</span>
              <span className={`diff-num ${row.right?.kind || 'blank'}`}>{row.right?.new ?? ''}</span>
              <span className={`diff-code ${row.right ? row.right.kind : 'blank'}`}>{row.right?.text ?? ''}</span>
            </div>
          ),
        )}
      </div>
    );
  }

  return (
    <div className="diff is-stacked" role="table">
      {lines
        .filter((l) => l.kind !== 'meta')
        .map((l, i) =>
          l.kind === 'hunk' ? (
            <div key={i} className="diff-row is-hunk">
              <span className="diff-hunk">{l.text}</span>
            </div>
          ) : (
            <div key={i} className={`diff-row ${l.kind}`}>
              <span className="diff-num">{l.old ?? ''}</span>
              <span className="diff-num">{l.new ?? ''}</span>
              <span className={`diff-code ${l.kind}`}>
                <span className="diff-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                {l.text}
              </span>
            </div>
          ),
        )}
    </div>
  );
}

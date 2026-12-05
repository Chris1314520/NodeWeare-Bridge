/**
 * Markdown-lite for phone chat bubbles: fenced code blocks, bullet lines, **bold** and `code`.
 * Returns plain data rendered with <text> nodes (no rich-text/HTML), so agent output can't inject markup.
 */
export function parseBlocks(src) {
  const blocks = [];
  const parts = String(src || '').replace(/\r\n?/g, '\n').split(/```[\w+-]*\n?/);
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      blocks.push({ type: 'code', text: part.replace(/\n$/, '') });
      return;
    }
    const text = part.replace(/^\n+|\n+$/g, '');
    if (!text) return;
    blocks.push({ type: 'text', lines: text.split('\n').map(parseLine) });
  });
  return blocks;
}

function parseLine(line) {
  const bullet = /^\s*[-*+]\s+/.test(line);
  const ordered = line.match(/^\s*(\d+)[.)]\s+/);
  const heading = /^#{1,4}\s+/.test(line);
  const body = line.replace(/^\s*[-*+]\s+|^\s*\d+[.)]\s+|^#{1,4}\s+/, '');
  const spans = [];
  const re = /(\*\*[^*]+\*\*)|(`[^`]+`)/g;
  let last = 0;
  let m;
  while ((m = re.exec(body))) {
    if (m.index > last) spans.push({ t: body.slice(last, m.index) });
    if (m[1]) spans.push({ t: m[1].slice(2, -2), b: true });
    else spans.push({ t: m[2].slice(1, -1), c: true });
    last = m.index + m[0].length;
  }
  if (last < body.length) spans.push({ t: body.slice(last) });
  return { bullet: bullet ? '•' : ordered ? `${ordered[1]}.` : '', heading, spans };
}

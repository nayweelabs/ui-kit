// The YAML view's text work: folding, the comment toggle and colouring, a line at a time and without parsing, so it never disagrees with the schema check.

// contentColumn counts a comment marker toward depth, so a commented-out block folds like the block it is.
export const contentColumn = (line) => /^[ \t]*(?:#[ \t]?)?[ \t]*/.exec(line)[0].length;
// isFoldBlank: an empty line, or a bare comment marker, which must not cut a fold in half.
export const isFoldBlank = (line) => line.slice(contentColumn(line)) === "";

// blockEnd keeps trailing blanks outside the block, so folding does not make the text jump.
export function blockEnd(lines, i) {
  if (isFoldBlank(lines[i])) return i;
  const base = contentColumn(lines[i]);
  let last = i;
  for (let j = i + 1; j < lines.length; j++) {
    if (isFoldBlank(lines[j])) continue;
    if (contentColumn(lines[j]) <= base) break;
    last = j;
  }
  return last;
}

// headerFor is the line heading the block the caret is in, or null, so the key folds nothing else.
export function headerFor(lines, i) {
  let at = i;
  while (at > 0 && isFoldBlank(lines[at])) at--;
  if (isFoldBlank(lines[at])) return null;
  if (blockEnd(lines, at) > at) return at;
  const col = contentColumn(lines[at]);
  for (let j = at - 1; j >= 0; j--) {
    if (isFoldBlank(lines[j])) continue;
    if (contentColumn(lines[j]) < col) return blockEnd(lines, j) >= at ? j : null;
  }
  return null;
}

// foldRows is the lines shown: a closed fold hides its block, and a fold that no longer heads a block draws as a plain line.
export function foldRows(lines, folds) {
  const rows = [];
  for (let i = 0; i < lines.length; ) {
    const end = blockEnd(lines, i);
    const heads = end > i;
    const closed = heads && folds.has(i);
    rows.push({ line: i, text: lines[i], fold: heads ? (closed ? "closed" : "open") : "none", hidden: closed ? end - i : 0 });
    i = closed ? end + 1 : i + 1;
  }
  return rows;
}

export const viewText = (rows) => rows.map((r) => r.text).join("\n");

// viewOffsetOfLine puts the caret back on a line that moved because something above it folded.
export function viewOffsetOfLine(rows, line) {
  let at = 0;
  for (const row of rows) {
    if (row.line === line) return at;
    at += row.text.length + 1;
  }
  return null;
}

export const rowAtViewOffset = (view, offset) => view.slice(0, offset).split("\n").length - 1;

const startsOf = (lines) => {
  const starts = [];
  for (let at = 0, i = 0; i < lines.length; i++) {
    starts.push(at);
    at += lines[i].length + 1;
  }
  return starts;
};

// toTextOf maps an offset in the shown rows to the same place in the whole text.
const toTextOf = (rows, starts, end) => (offset) => {
  let at = 0;
  for (const row of rows) {
    if (offset <= at + row.text.length) return starts[row.line] + (offset - at);
    at += row.text.length + 1;
  }
  return end;
};

// textOffset is where a caret in the shown (folded) text is in the whole text.
export function textOffset(text, folds, offset) {
  const lines = text.split("\n");
  return toTextOf(foldRows(lines, folds), startsOf(lines), text.length)(offset);
}

const lineAt = (starts, offset) => {
  let line = 0;
  while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
  return line;
};

// foldedEdit maps an edit of the shown (folded) text back onto the whole text; the change is found by common prefix and suffix, exact for typing, paste and undo.
export function foldedEdit(text, folds, view) {
  const lines = text.split("\n");
  const rows = foldRows(lines, folds);
  const before = viewText(rows);
  if (view === before) return { text, folds };
  let head = 0;
  while (head < before.length && head < view.length && before[head] === view[head]) head++;
  let tail = 0;
  const room = Math.min(before.length - head, view.length - head);
  while (tail < room && before[before.length - 1 - tail] === view[view.length - 1 - tail]) tail++;
  const starts = startsOf(lines);
  const toText = toTextOf(rows, starts, text.length);
  const ends = before.length - tail;
  const from = toText(head);
  // A range reaching the end of the view reaches the end of the text, but only when non-empty, since an insertion belongs to its line.
  const to = ends === before.length && ends > head ? text.length : toText(ends);
  const put = view.slice(head, view.length - tail);
  const first = lineAt(starts, from);
  const last = lineAt(starts, to);
  const rebuilt = lines[first].slice(0, from - starts[first]) + put + lines[last].slice(to - starts[last]);
  const delta = rebuilt.split("\n").length - (last - first + 1);
  const moved = new Set();
  for (const fold of folds) {
    if (fold <= first) moved.add(fold);
    else if (fold > last) moved.add(fold + delta);
  }
  return { text: text.slice(0, from) + put + text.slice(to), folds: moved };
}

const isBlank = (line) => /^\s*$/.test(line);
const isCommented = (line) => /^\s*#/.test(line);

// toggleComment comments or uncomments every line the selection touches, decided by the block so a half-commented selection is commented;
// uncommenting takes back exactly the "# " commenting wrote, as YAML's structure is its indentation.
export function toggleComment(text, selStart, selEnd) {
  const lineStart = text.lastIndexOf("\n", selStart - 1) + 1;
  const next = text.indexOf("\n", selEnd);
  const lineEnd = next < 0 ? text.length : next;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const carrying = lines.filter((l) => !isBlank(l));
  if (!carrying.length) return { text, selStart, selEnd };
  const column = Math.min(...carrying.map((l) => l.length - l.trimStart().length));
  const edited = carrying.every(isCommented)
    ? lines.map((l) => l.replace(/^(\s*)#[ \t]?/, "$1"))
    : lines.map((l) => (isBlank(l) ? l : l.slice(0, column) + "# " + l.slice(column)));
  const block = edited.join("\n");
  let same = 0;
  while (same < lines[0].length && same < edited[0].length && lines[0][same] === edited[0][same]) same++;
  const firstDelta = edited[0].length - lines[0].length;
  // A caret before the marker has not moved; only positions from the change on shift.
  const moved = (o) => (o - lineStart < same ? o : Math.max(lineStart + same, o + firstDelta));
  const start = moved(selStart);
  return { text: text.slice(0, lineStart) + block + text.slice(lineEnd), selStart: start, selEnd: selStart === selEnd ? start : selEnd + (block.length - lines.join("\n").length) };
}

const isNumber = (s) => /^[-+]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(s) || /^0[xob][0-9a-fA-F_]+$/.test(s);
const isLiteral = (s) => /^(?:true|false|yes|no|on|off|null|~)$/i.test(s);
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;
const opensBlock = (s) => /^[|>][-+]?\d*[-+]?$/.test(s);

// commentAt: a "#" starts a comment only at the start or after whitespace.
function commentAt(s) {
  for (let i = 0; i < s.length; i++) if (s[i] === "#" && (i === 0 || s[i - 1] === " " || s[i - 1] === "\t")) return i;
  return -1;
}

function quoteEnd(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (q === "\"" && s[j] === "\\") { j++; continue; }
    // In single quotes '' is an escaped quote, not the end.
    if (s[j] === q) {
      if (q === "'" && s[j + 1] === "'") { j++; continue; }
      return j;
    }
  }
  return -1;
}

const push = (out, kind, text) => { if (text) out.push({ kind, text }); };

function value(out, rest) {
  const lead = /^[ \t]*/.exec(rest)[0];
  push(out, "plain", lead);
  const body = rest.slice(lead.length);
  if (!body) return;
  if (body[0] === "#") return push(out, "comment", body);
  if (body[0] === "\"" || body[0] === "'") {
    const end = quoteEnd(body, 0);
    // A half-typed quote is coloured as far as it goes, as it is on almost every line mid-keystroke.
    if (end < 0) return push(out, "string", body);
    push(out, "string", body.slice(0, end + 1));
    return value(out, body.slice(end + 1));
  }
  const cut = commentAt(body);
  const scalar = cut < 0 ? body : body.slice(0, cut);
  const word = scalar.trimEnd();
  push(out, opensBlock(word) ? "punct" : isNumber(word) ? "number" : isLiteral(word) ? "literal" : "text", word);
  push(out, "plain", scalar.slice(word.length));
  if (cut >= 0) push(out, "comment", body.slice(cut));
}

function keyAt(s) {
  if (s[0] === "\"" || s[0] === "'") {
    const end = quoteEnd(s, 0);
    if (end < 0) return undefined;
    const gap = /^[ \t]*/.exec(s.slice(end + 1))[0];
    return s[end + 1 + gap.length] === ":" ? { key: s.slice(0, end + 1), colon: end + 1 + gap.length } : undefined;
  }
  // An unquoted key ends at a ":" followed by whitespace or the end of the line.
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "#") return undefined;
    if (s[i] !== ":" || (s[i + 1] !== undefined && s[i + 1] !== " " && s[i + 1] !== "\t")) continue;
    const key = s.slice(0, i).trimEnd();
    return key ? { key, colon: i } : undefined;
  }
  return undefined;
}

// line colours one line and says whether a block scalar goes on after it; a block scalar's body is prose, not structure.
function line(text, block) {
  const out = [];
  const indent = indentOf(text);
  const blank = !text.trim();
  if (block !== undefined && (blank || indent > block)) return { tokens: [{ kind: "text", text }].filter((t) => t.text), block };
  if (blank) return { tokens: [{ kind: "plain", text }].filter((t) => t.text), block: undefined };
  push(out, "plain", text.slice(0, indent));
  let rest = text.slice(indent);
  if (/^(---|\.\.\.)( |$)/.test(rest)) {
    push(out, "punct", rest.slice(0, 3));
    value(out, rest.slice(3));
    return { tokens: out, block: undefined };
  }
  if (rest[0] === "#") return { tokens: [...out, { kind: "comment", text: rest }], block: undefined };
  let at = indent;
  while (rest[0] === "-" && (rest[1] === " " || rest[1] === "\t" || rest.length === 1)) {
    const gap = /^[ \t]*/.exec(rest.slice(1))[0];
    push(out, "punct", "-");
    push(out, "plain", gap);
    at += 1 + gap.length;
    rest = rest.slice(1 + gap.length);
  }
  if (!rest) return { tokens: out, block: undefined };
  const k = keyAt(rest);
  const after = k ? rest.slice(k.colon + 1) : rest;
  if (k) {
    push(out, "key", k.key);
    push(out, "plain", rest.slice(k.key.length, k.colon));
    push(out, "punct", ":");
  }
  value(out, after);
  return { tokens: out, block: opensBlock(after.trim()) ? at : undefined };
}

// highlightYaml is each line's tokens ({ kind, text }); a line's tokens joined are that line.
export function highlightYaml(text) {
  let block;
  return text.split("\n").map((l) => {
    const r = line(l, block);
    block = r.block;
    return r.tokens;
  });
}

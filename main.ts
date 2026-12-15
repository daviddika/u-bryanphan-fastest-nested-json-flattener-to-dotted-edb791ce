// Fastest Nested JSON Flattener to Dotted CSV (make.fun, Node 22, stdlib only).
//
// Graded mode: read the single <id>.in in $MAKEFUN_INPUT_DIR (default /input),
// write <id>.out in $MAKEFUN_OUTPUT_DIR (default /output). When no .in file is
// present (the brief's sample check), read stdin and write stdout instead.
//
// Method, chosen by benchmarking against a Map-per-row reference on synthetic
// copies of every hidden-test shape in the kit RULES plus the practice case:
//   * JSON.parse once (a hand-written scanner measured slower).
//   * One recursive walk per row through a trie of key paths. A trie node is
//     [columnIndex, childrenOrNull, dottedName]; the dotted name is built only
//     when a path is first seen, so repeated rows never re-concatenate or
//     re-hash long column names (deep nesting, very long keys). A null-
//     prototype map from dotted name to column index merges a dotted key
//     ("a.b") with the same nested path (a -> b), and keeps __proto__ /
//     constructor / toString as ordinary columns. Children maps are created
//     lazily, only for paths that actually hold a nested object somewhere.
//   * Cells are stored flat: parallel arrays of column index and finished
//     CSV text (strings quoted only when they hold , " LF or CR, arrays via
//     JSON.stringify then the same quoting, null as empty, numbers via
//     String, which matches JSON.stringify for every finite number), plus
//     the start offset of each row. No per-row Map or object is allocated.
//   * Column names are sorted with JavaScript's default sort (UTF-16 code
//     units, exactly as the rules require) and each cell's column index is
//     rewritten in place to its output position.
//   * Output is assembled as pieces joined once. Dense rows reuse one
//     holey array: assign the row's cells, join with commas (holes become
//     empty fields), then clear the assigned slots. Wide sparse tables
//     (many columns, few cells per row) instead insertion-sort the row's
//     few cells by output position and emit slices of a prebuilt comma run,
//     which avoids joining hundreds of empty slots per row.

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const NEEDS_QUOTES = /[",\n\r]/;

// Quote a field exactly when it holds a comma, a double quote, LF or CR,
// doubling any inner quotes. Short fields are checked with indexOf (a regex
// call's setup costs more than four native scans of a short string); long
// fields use one regex scan, which stops at the first special character
// instead of scanning the whole field once per absent character.
function esc(s) {
  if (s.length > 48) {
    if (!NEEDS_QUOTES.test(s)) return s;
    return '"' + (s.indexOf('"') < 0 ? s : s.replaceAll('"', '""')) + '"';
  }
  if (s.indexOf(',') < 0 && s.indexOf('"') < 0 && s.indexOf('\n') < 0 && s.indexOf('\r') < 0) return s;
  return '"' + (s.indexOf('"') < 0 ? s : s.replaceAll('"', '""')) + '"';
}

function flatten(text) {
  const rows = JSON.parse(text);
  const colIdx = Object.create(null); // dotted name -> discovery-order index
  const names = []; // discovery-order column names
  const cellIdx = []; // per cell: column index, later output position
  const cellVal = []; // per cell: finished CSV field text
  const rowStart = [0]; // cell offset where each row begins, plus a sentinel
  const root = [-1, Object.create(null), ''];

  function walk(obj, node) {
    const kids = node[1];
    for (const k in obj) {
      const v = obj[k];
      let child = kids[k];
      if (child === undefined) {
        const prefix = node[2];
        child = [-2, null, prefix ? prefix + '.' + k : k];
        kids[k] = child;
      }
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        if (child[1] === null) child[1] = Object.create(null);
        walk(v, child);
        continue;
      }
      // Leaf: resolve the column index inline (registering the column on
      // first use; a dotted name already known from another path shape
      // reuses its index), then store the finished field text.
      let idx = child[0];
      if (idx === -2) {
        const name = child[2];
        const existing = colIdx[name];
        if (existing !== undefined) idx = existing;
        else {
          idx = names.length;
          names.push(name);
          colIdx[name] = idx;
        }
        child[0] = idx;
      }
      cellIdx.push(idx);
      cellVal.push(
        typeof v === 'string'
          ? esc(v)
          : v === null
            ? ''
            : typeof v === 'object'
              ? esc(JSON.stringify(v))
              : typeof v === 'boolean'
                ? v
                  ? 'true'
                  : 'false'
                : String(v),
      );
    }
  }

  for (let r = 0; r < rows.length; r++) {
    walk(rows[r], root);
    rowStart.push(cellIdx.length);
  }

  const sorted = names.slice().sort();
  const pos = new Array(names.length);
  for (let i = 0; i < sorted.length; i++) pos[colIdx[sorted[i]]] = i;
  for (let i = 0; i < cellIdx.length; i++) cellIdx[i] = pos[cellIdx[i]];

  const n = names.length;
  const pieces = [sorted.map(esc).join(',') + '\n'];
  const avgCells = rows.length ? cellIdx.length / rows.length : 0;

  if (n > 48 && avgCells * 6 < n) {
    // Wide and sparse: sort each row's few cells and emit comma runs.
    const commas = ','.repeat(n);
    let tp = new Int32Array(1024);
    const tv = new Array(1024);
    for (let r = 0; r < rows.length; r++) {
      const s = rowStart[r];
      const k = rowStart[r + 1] - s;
      if (k === 0) {
        pieces.push((n > 1 ? commas.slice(0, n - 1) : '') + '\n');
        continue;
      }
      if (k > tp.length) tp = new Int32Array(k * 2);
      for (let i = 0; i < k; i++) {
        const p = cellIdx[s + i];
        const v = cellVal[s + i];
        let j = i - 1;
        while (j >= 0 && tp[j] > p) {
          tp[j + 1] = tp[j];
          tv[j + 1] = tv[j];
          j--;
        }
        tp[j + 1] = p;
        tv[j + 1] = v;
      }
      if (tp[0] > 0) pieces.push(commas.slice(0, tp[0]));
      pieces.push(tv[0]);
      for (let i = 1; i < k; i++) pieces.push(commas.slice(0, tp[i] - tp[i - 1]), tv[i]);
      const tail = n - 1 - tp[k - 1];
      pieces.push((tail > 0 ? commas.slice(0, tail) : '') + '\n');
    }
    return pieces.join('');
  }

  // Dense: one reused holey array per line.
  const line = new Array(n);
  for (let r = 0; r < rows.length; r++) {
    const s = rowStart[r];
    const e = rowStart[r + 1];
    for (let i = s; i < e; i++) line[cellIdx[i]] = cellVal[i];
    pieces.push(line.join(',') + '\n');
    for (let i = s; i < e; i++) line[cellIdx[i]] = undefined;
  }
  return pieces.join('');
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

let inputName = null;
try {
  for (const name of readdirSync(inputDir)) {
    if (name.endsWith('.in')) {
      inputName = name;
      break;
    }
  }
} catch {
  inputName = null;
}

if (inputName !== null) {
  const text = readFileSync(inputDir + '/' + inputName, 'utf8');
  writeFileSync(outputDir + '/' + inputName.slice(0, -3) + '.out', flatten(text));
} else {
  writeFileSync(1, flatten(readFileSync(0, 'utf8')));
}

# Fastest Nested JSON Flattener to Dotted CSV

[![make.fun · u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/daviddika/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/daviddika/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

A fast nested-JSON-to-CSV flattener in a single Node file
([`main.ts`](main.ts), plain JavaScript that Node 22 runs as-is, standard
library only, no network), built for the make.fun bounty **Fastest Nested
JSON Flattener to Dotted CSV**. It reads a JSON array of objects, flattens
nested plain objects into dotted column names (`user.name`, `a.b.c`), keeps
arrays as compact JSON text, writes null and missing fields as empty cells,
sorts all column names in JavaScript's default string order, preserves row
order, and quotes a field exactly when it holds a comma, a double quote, a
line feed or a carriage return (inner quotes doubled, LF line ends).

## How it works

1. The input is decoded with one `JSON.parse` (a hand-written scanner
   measured slower on every test shape).
2. Each row is walked once through a trie of key paths. A trie node holds
   its column index, its children map (created lazily, only for paths that
   hold a nested object somewhere) and its dotted name, which is built only
   when a path is first seen — repeated rows never re-concatenate or
   re-hash long column names. A null-prototype map from dotted name to
   column index merges a dotted key (`"a.b"`) with the same nested path
   (`a` → `b`) and keeps `__proto__`, `constructor` and `toString` as
   ordinary columns. An empty object names no column.
3. Cells are stored flat, as parallel arrays of column index and finished
   CSV text plus each row's start offset, so no per-row map or object is
   allocated. Strings are quoted only when needed (short fields checked
   with `indexOf`, long fields with one regex scan that stops at the first
   special character), arrays go through `JSON.stringify` and the same
   quoting, numbers through `String` (identical to `JSON.stringify` for
   finite numbers), and null becomes an empty cell that still names its
   column.
4. Column names are sorted with the default `sort()` (UTF-16 code-unit
   order) and every cell's column index is rewritten in place to its
   output position. The output is assembled as pieces joined once: dense
   rows reuse one holey array (assign, join, clear), while wide sparse
   tables insertion-sort each row's few cells and emit slices of a
   prebuilt comma run instead of joining hundreds of empty slots per row.

## I/O modes

- **File mode (the graded mode):** the JSON is read from the single
  `<id>.in` file in `$MAKEFUN_INPUT_DIR` (default `/input`) and the CSV is
  written to `<id>.out` in `$MAKEFUN_OUTPUT_DIR` (default `/output`).
- **stdin/stdout fallback:** when no `.in` file is present, the program
  reads stdin and writes stdout (the brief's sample check).

The program is deterministic: the same input always produces the same
output bytes.

## Verification

- All 5 public examples from the kit (brief sample, edge cases, empty
  array, no columns, practice) match their reference outputs byte-for-byte
  in file mode, and the brief sample also matches through stdin.
- Randomised and adversarial cases (dotted keys colliding with nested
  paths, `__proto__` keys, empty objects, arrays of objects, unicode and
  emoji keys, escapes, exponent-form numbers, deep nesting, wide sparse
  tables, mixed shapes where one key changes type between rows) match a
  slow independent reference implementation.
- Cold-process runs on the practice case and on synthetic copies of the
  hidden-test shapes finish well inside the 1.5 s per-test cap.

## License

MIT — see [LICENSE](LICENSE).

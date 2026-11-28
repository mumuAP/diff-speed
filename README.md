# Fast makefun-diff drop-in (diff-speed-01-run-20261126)

A faster, dependency-free drop-in for make.fun's `makefun-diff 1.0.0`. `solve.js`
exports `run(input)`, which returns byte-for-byte the same patch string the
reference returns for every `{ old, new }` input; `main.ts` is the harness driver
(reads `/input/cases.json`, writes `/output/answers.json`).

## How it stays identical while being faster
- Lines are interned to integer ids. Newline-terminated lines and a final
  no-newline line live in separate id spaces, so two lines are equal iff their
  code units (newline included) match. The hot path then compares integers.
- Myers's greedy search uses the same algorithm and the same tie-break as the
  reference (furthest-reaching x per diagonal; prefer the deletion when a
  deletion and an insertion reach the same point; no edge-diagonal pruning;
  follow every common run), but runs on a flat `Int32Array` "furthest x" vector
  with a compact per-depth trace instead of allocating a path object and a
  component node per step. This removes the reference's O(D^2) allocation.
- The patch is emitted straight from the split parts (no per-line string rebuild).

## Correctness
Verified byte-identical to the reference on the practice set (4/4) and on 60,000+
randomized differential cases (including empty texts, no-final-newline lines, and
duplicate-heavy inputs that stress the tie-break).

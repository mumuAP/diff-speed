// A faster drop-in for makefun-diff 1.0.0: run(input) returns, for { old, new } two strings,
// exactly the patch string makefun-diff 1.0.0 returns (byte for byte), for every input.
// Pure JavaScript, dependency-free, no WASM and no native code.
//
// How it stays identical while being faster:
//  - Lines are interned to integer ids (newline-terminated lines and a final no-newline line live
//    in separate id spaces, so two lines are equal iff their code units, newline included, match).
//    Every comparison in the hot path is then an Int32Array integer compare, not a string compare.
//  - Myers's greedy search is the same algorithm and the same tie-break as the baseline
//    (furthest-reaching x per diagonal; the deletion when a deletion and an insertion reach the
//    same point; it never moves past either text's end; no edge-diagonal pruning; follow every
//    common run), but it runs on a flat Int32Array "furthest x" vector with a flat per-depth trace
//    (incrementally indexed) instead of allocating a path object and a component node per step, so
//    the baseline's O(D^2) allocation is gone.
//  - The patch is emitted straight from the split parts (no per-line string rebuild on tokenize).

const KEEP = 0, DELETE = 1, INSERT = 2;
const INVALID = -2;
const CONTEXT = 3;

// Reused scratch buffers across run() calls (the harness calls run once per case, sequentially).
let gTrace = new Int32Array(1 << 23);
function growTrace(n) { let cap = gTrace.length; while (cap < n) cap <<= 1; const t = new Int32Array(cap); t.set(gTrace); gTrace = t; }

/** Intern one text's lines to integer ids. Returns { parts, ids, n, noNL }. */
function tokenizeIds(text, mapNL, mapNoNL, counter) {
  const parts = text.split('\n');
  const L = parts.length;
  let n, noNL;
  if (parts[L - 1] === '') { n = L - 1; noNL = false; } else { n = L; noNL = true; }
  const ids = new Int32Array(n);
  let c = counter.v;
  const upto = noNL ? n - 1 : n;
  for (let i = 0; i < upto; i++) {
    const key = parts[i];
    let id = mapNL.get(key);
    if (id === undefined) { id = c++; mapNL.set(key, id); }
    ids[i] = id;
  }
  if (noNL) {
    const key = parts[n - 1];
    let id = mapNoNL.get(key);
    if (id === undefined) { id = c++; mapNoNL.set(key, id); }
    ids[n - 1] = id;
  }
  counter.v = c;
  return { parts, ids, n, noNL };
}

/** Myers edit runs for aIds[aOff..aOff+oldLen) vs bIds[bOff..bOff+newLen); appends [kind,count,...] to out. */
function editRuns(aIds, aOff, oldLen, bIds, bOff, newLen, out) {
  if (oldLen === 0 && newLen === 0) return;
  if (oldLen === 0) { out.push(INSERT, newLen); return; }
  if (newLen === 0) { out.push(DELETE, oldLen); return; }

  const maxEdit = oldLen + newLen;
  const oldM1 = oldLen - 1, newM1 = newLen - 1;
  const aEnd = aOff + oldM1, bEnd = bOff + newM1;

  // The trace is read for the previous depth and written for the current one, all from one flat
  // buffer: row d occupies [d*(d+1)/2 .. +d], slot j (0..d) is diagonal k = -d + 2j.
  let T = gTrace;
  { const need = ((maxEdit + 1) * (maxEdit + 2)) >> 1; if (need > T.length && need <= (1 << 26)) { growTrace(need); T = gTrace; } }

  // d = 0: follow the common run from the start on diagonal 0.
  let ai = aOff - 1, bi = bOff - 1;
  while (ai < aEnd && bi < bEnd && aIds[ai + 1] === bIds[bi + 1]) { ai++; bi++; }
  T[0] = ai - aOff;

  let D = -1, kEnd = 0;
  if (ai >= aEnd && bi >= bEnd) { D = 0; kEnd = 0; }

  if (D < 0) {
    for (let d = 1; d <= maxEdit; d++) {
      const base = (d * (d + 1)) >> 1;
      const prevBase = base - d; // (d-1)*d/2
      if (base + d + 1 > T.length) { growTrace(base + d + 1); T = gTrace; }
      let k = -d;
      for (let j = 0; j <= d; j++, k += 2) {
        const vm = (j > 0) ? T[prevBase + j - 1] : INVALID; // diagonal k-1 (deletion source)
        const vp = (j < d) ? T[prevBase + j] : INVALID;     // diagonal k+1 (insertion source)
        const canRemove = vm !== INVALID && vm + 1 < oldLen;
        const canAdd = vp !== INVALID && vp - k < newLen;
        if (!canRemove && !canAdd) { T[base + j] = INVALID; continue; }
        const byDeletion = canRemove ? vm + 1 : -2;
        const byInsertion = canAdd ? vp : -2;
        let nx = byDeletion >= byInsertion ? vm + 1 : vp;
        // snake: follow the common run along diagonal k
        let pa = aOff + nx, pb = pa - k - aOff + bOff;
        while (pa < aEnd && pb < bEnd && aIds[pa + 1] === bIds[pb + 1]) { pa++; pb++; }
        T[base + j] = pa - aOff;
        if (pa >= aEnd && pb >= bEnd) { D = d; kEnd = k; break; }
      }
      if (D >= 0) break;
    }
  }

  // Backtrack, recomputing the same choice at each (d, k), collecting runs in reverse.
  const rev = [];
  let k = kEnd;
  for (let d = D; d >= 1; d--) {
    const baseD = (d * (d + 1)) >> 1;
    const xEnd = T[baseD + ((k + d) >> 1)];
    const lo = d - 1;
    const baseL = (lo * (lo + 1)) >> 1;
    const km = k - 1, kp = k + 1;
    const vm = (km >= -lo) ? T[baseL + ((km + lo) >> 1)] : INVALID;
    const vp = (kp <= lo) ? T[baseL + ((kp + lo) >> 1)] : INVALID;
    const canRemove = vm !== INVALID && vm + 1 < oldLen;
    const canAdd = vp !== INVALID && vp - k < newLen;
    const byDeletion = canRemove ? vm + 1 : -2;
    const byInsertion = canAdd ? vp : -2;
    let move, moveX, prevK;
    if (byDeletion >= byInsertion) { move = DELETE; moveX = vm + 1; prevK = km; }
    else { move = INSERT; moveX = vp; prevK = kp; }
    const commonLen = xEnd - moveX;
    if (commonLen > 0) rev.push(KEEP, commonLen);
    rev.push(move, 1);
    k = prevK;
  }
  const commonLen0 = T[0] + 1;
  if (commonLen0 > 0) rev.push(KEEP, commonLen0);

  // Emit forward, merging consecutive same-kind runs.
  for (let i = rev.length - 2; i >= 0; i -= 2) {
    const kind = rev[i], cnt = rev[i + 1];
    const n = out.length;
    if (n >= 2 && out[n - 2] === kind) out[n - 1] += cnt;
    else out.push(kind, cnt);
  }
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const counter = { v: 0 };
  const mapNL = new Map();
  const mapNoNL = new Map();
  const A = tokenizeIds(input.old, mapNL, mapNoNL, counter);
  const B = tokenizeIds(input.new, mapNL, mapNoNL, counter);
  const a = A.ids, b = B.ids, n = A.n, m = B.n;

  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push(KEEP, prefix);
  editRuns(a, prefix, n - suffix - prefix, b, prefix, m - suffix - prefix, runs);
  if (suffix > 0) {
    const r = runs.length;
    if (r >= 2 && runs[r - 2] === KEEP) runs[r - 1] += suffix;
    else runs.push(KEEP, suffix);
  }

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const kind = runs[i], cnt = runs[i + 1];
    if (kind === KEEP) { o += cnt; p += cnt; continue; }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) { c = { o, p, dels: 0, ins: 0 }; changes.push(c); }
    if (kind === DELETE) { c.dels += cnt; o += cnt; deleted += cnt; }
    else { c.ins += cnt; p += cnt; inserted += cnt; }
  }

  const hunks = [];
  for (let ci = 0; ci < changes.length; ci++) {
    const c = changes[ci];
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const aParts = A.parts, bParts = B.parts;
  const aLastNo = A.noNL ? n - 1 : -1;
  const bLastNo = B.noNL ? m - 1 : -1;

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = first.o - CONTEXT > 0 ? first.o - CONTEXT : 0;
    const newStart = first.p - (first.o - oldStart);
    let after = n - (last.o + last.dels);
    if (after > CONTEXT) after = CONTEXT;
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push('=' + aParts[at] + (at === aLastNo ? '\n%\n' : '\n'));
      const de = c.o + c.dels;
      for (let idx = c.o; idx < de; idx++) out.push('-' + aParts[idx] + (idx === aLastNo ? '\n%\n' : '\n'));
      const ie = c.p + c.ins;
      for (let idx = c.p; idx < ie; idx++) out.push('+' + bParts[idx] + (idx === bLastNo ? '\n%\n' : '\n'));
      at = de;
    }
    for (; at < oldEnd; at++) out.push('=' + aParts[at] + (at === aLastNo ? '\n%\n' : '\n'));
  }
  return out.join('');
}

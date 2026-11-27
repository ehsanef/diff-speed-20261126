// Fast drop-in for makefun-diff 1.0.0.
// Same answers, same tie-breaks as the reference, much less work:
// lines are compared as strings (no interning: the search compares only
// ~25k line pairs per case, while interning costs 60k Map lookups),
// Myers's greedy search runs over a flat Uint16Array storing only the
// furthest-x V row per edit distance, and the edit script is rebuilt by
// backtracking with the reference's exact rule (deletion wins a tie; no
// move past either text's end; no edge pruning).
//
// Lines. A text is cut after every '\n' (the only separator; a '\r' is
// part of its line), and a last line with no '\n' is a line too. Two lines
// are equal only when they are the same code units, newline or its absence
// included: a bare last line never equals a '\n'-terminated line with the
// same content. The comparison arrays below are the texts' split('\n')
// parts; a line's content is parts[i] and it is bare exactly when it is
// the text's last line and the text does not end in '\n'. Every comparison
// carries that guard (see lineEq).
//
// Note on the Uint16Array: the kit's published generator caps a text at
// 40,000 lines, so every x stored here is below 65,535 and UNREACH
// (0xFFFF) can never collide with one.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const UNREACH = 0xFFFF;

/** Whether old line x and new line y are the same line (see the header). */
function lineEq(A, B, x, y, n1, m1, bareA, bareB) {
  return A[x] === B[y] && ((x === n1 && bareA) === (y === m1 && bareB));
}

/** A cheap hash of each line (a filter only: a match is always verified
 * by string equality, so a collision costs one extra compare, never a
 * wrong answer). Length plus three sampled code units separate nearly
 * every unequal pair; blank lines all hash to 0 and are all equal. */
function hashLines(parts, count) {
  const h = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const s = parts[i];
    const l = s.length;
    h[i] = ((l * 0x9E3779B1) ^ (s.charCodeAt(0) * 0x85EBCA6B) ^ (s.charCodeAt(l - 1) * 0xC2B2AE35) ^ (s.charCodeAt(l >> 1) * 0x27D4EB2F)) >>> 0;
  }
  return h;
}

/** The runs of the edit script of A into B: [{ kind, count }], in order. */
function editRuns(A, B, HA, HB, n1, m1, bareA, bareB) {
  const n = A.length;
  const m = B.length;
  if (n === 0 && m === 0) return [];
  if (n === 0) return [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];

  // Flat V storage: row d starts at d * (d + 1) / 2, holds d + 1 entries.
  // Grown geometrically; a row's entries are x values, UNREACH when none.
  let cap = 1 << 23;
  let V = new Uint16Array(cap);
  const kEnd = n - m;
  let x = 0;
  let y = 0;
  while (x < n && y < m && lineEq(A, B, x, y, n1, m1, bareA, bareB)) { x++; y++; }
  V[0] = x;
  if (x >= n && y >= m) return [{ kind: KEEP, count: n }];

  let D = -1;
  outer: for (let d = 1; ; d++) {
    const prevOff = ((d - 1) * d) >> 1;
    const curOff = (d * (d + 1)) >> 1;
    if (curOff + d + 1 > cap) {
      const NV = new Uint16Array(cap * 2);
      NV.set(V);
      V = NV;
      cap *= 2;
    }
    let xDown = -1;
    let k = -d;
    for (let j = 0; j <= d; j++, k += 2) {
      const xRight = j < d ? V[prevOff + j] : -1;
      let xx;
      if (xDown >= 0 && xRight >= 0) {
        if (xDown < n && xRight - 1 - k < m) xx = xDown >= xRight - 1 ? xDown + 1 : xRight;
        else if (xDown < n) xx = xDown + 1;
        else if (xRight - 1 - k < m) xx = xRight;
        else { V[curOff + j] = UNREACH; xDown = xRight; continue; }
      } else if (xDown >= 0) {
        if (xDown < n) xx = xDown + 1;
        else { V[curOff + j] = UNREACH; xDown = xRight; continue; }
      } else if (xRight >= 0) {
        if (xRight - 1 - k < m) xx = xRight;
        else { V[curOff + j] = UNREACH; xDown = xRight; continue; }
      } else { V[curOff + j] = UNREACH; xDown = xRight; continue; }
      let yy = xx - k;
      if (xx < n && yy < m && HA[xx] === HB[yy] && A[xx] === B[yy] && ((xx === n1 && bareA) === (yy === m1 && bareB))) {
        xx++;
        yy++;
        while (xx + 3 < n && yy + 3 < m && (!bareA || xx + 3 < n1) && (!bareB || yy + 3 < m1) && A[xx] === B[yy] && A[xx + 1] === B[yy + 1] && A[xx + 2] === B[yy + 2] && A[xx + 3] === B[yy + 3]) { xx += 4; yy += 4; }
        while (xx < n && yy < m && A[xx] === B[yy] && ((xx === n1 && bareA) === (yy === m1 && bareB))) { xx++; yy++; }
      }
      V[curOff + j] = xx;
      if (k === kEnd && xx >= n) { D = d; break outer; }
      xDown = xRight;
    }
  }

  // Backtrack from (n, m) at d = D, rebuilding the script in reverse.
  const rev = [];
  x = n;
  y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const j = (k + d) >> 1;
    const prevOff = ((d - 1) * d) >> 1;
    const xDown = j > 0 ? V[prevOff + j - 1] : UNREACH;
    const xRight = j < d ? V[prevOff + j] : UNREACH;
    const canRemove = xDown !== UNREACH && xDown < n;
    const canAdd = xRight !== UNREACH && xRight - 1 - k < m;
    const xEnd = x;
    let x0;
    let kind;
    if (canRemove && (!canAdd || xDown >= xRight - 1)) {
      x0 = xDown + 1;
      kind = DELETE;
      x = xDown;
      y = xDown - (k - 1);
    } else {
      x0 = xRight;
      kind = INSERT;
      x = xRight;
      y = xRight - (k + 1);
    }
    const snake = xEnd - x0;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind, count: 1 });
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  // Reverse and merge adjacent runs of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const partsA = input.old.split('\n');
  const partsB = input.new.split('\n');
  const lastA = partsA.length - 1;
  const lastB = partsB.length - 1;
  const bareA = partsA[lastA] !== '';
  const bareB = partsB[lastB] !== '';
  const n = lastA + (bareA ? 1 : 0);
  const m = lastB + (bareB ? 1 : 0);
  const n1 = n - 1;
  const m1 = m - 1;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && lineEq(partsA, partsB, prefix, prefix, n1, m1, bareA, bareB)) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && lineEq(partsA, partsB, n - 1 - suffix, m - 1 - suffix, n1, m1, bareA, bareB)) suffix++;

  const hashA = hashLines(partsA, n);
  const hashB = hashLines(partsB, m);
  const midA = partsA.slice(prefix, n - suffix);
  const midB = partsB.slice(prefix, m - suffix);
  const midHA = hashA.subarray(prefix, n - suffix);
  const midHB = hashB.subarray(prefix, m - suffix);
  // In the middle slices the only possibly bare lines are their last
  // ones, and only when nothing was trimmed off that end.
  const midBareA = suffix === 0 && bareA;
  const midBareB = suffix === 0 && bareB;
  const midRuns = editRuns(midA, midB, midHA, midHB, midA.length - 1, midB.length - 1, midBareA, midBareB);
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...midRuns);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) { o += r.count; p += r.count; continue; }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) { c.dels += r.count; o += r.count; deleted += r.count; }
    else { c.ins += r.count; p += r.count; inserted += r.count; }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const CONTEXT = 3;
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const w = (op, parts, i, bare) => {
    out.push(op);
    out.push(parts[i]);
    out.push('\n');
    if (bare && i === parts.length - 1) out.push('%\n');
  };
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) w(KEEP, partsA, at, bareA);
      for (let i = 0; i < c.dels; i++) w(DELETE, partsA, c.o + i, bareA);
      for (let i = 0; i < c.ins; i++) w(INSERT, partsB, c.p + i, bareB);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) w(KEEP, partsA, at, bareA);
  }
  return out.join('');
}

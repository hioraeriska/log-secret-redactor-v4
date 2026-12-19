const fs = process.getBuiltinModule('node:fs');
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = fs.readdirSync(inDir)[0];
const s = fs.readFileSync(inDir + '/' + name, 'latin1');
const n = s.length;

// Class bits: 1 key body, 2 email local, 4 email domain, 8 letter, 16 word.
const cls = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  const a = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const d = c >= 48 && c <= 57;
  cls[c] = (a || d || c === 95 || c === 45 ? 1 : 0)
    | (a || d || c === 46 || c === 95 || c === 37 || c === 43 || c === 45 ? 2 : 0)
    | (a || d || c === 46 || c === 45 ? 4 : 0)
    | (a ? 8 : 0)
    | (a || d || c === 95 ? 16 : 0);
}

// Pass 1: keys, anchored on the shared "k_" of sk_ / pk_ / mfk_.
const K = [];
let pos = 0;
for (;;) {
  const i = s.indexOf('k_', pos);
  if (i < 0) break;
  const p = s.charCodeAt(i - 1);
  let st = -1;
  if ((p === 115 || p === 112) && i - 1 >= pos) st = i - 1;
  else if (p === 102 && s.charCodeAt(i - 2) === 109 && i - 2 >= pos) st = i - 2;
  if (st < 0) { pos = i + 2; continue; }
  let e = i + 2;
  while (e < n && (cls[s.charCodeAt(e)] & 1)) e++;
  if (e - i >= 14) { K.push(st, e); pos = e; }
  else pos = e > i + 2 ? e : i + 2;
}

// Pass 2: emails, anchored on "@". A key placeholder is a hard barrier on
// both sides, exactly as the sequential replace would see it.
const E = [];
pos = 0;
let ki = 0;
for (;;) {
  const at = s.indexOf('@', pos);
  if (at < 0) break;
  while (ki < K.length && K[ki + 1] <= at) ki += 2;
  let floor = pos;
  if (ki >= 2 && K[ki - 1] > floor) floor = K[ki - 1];
  let ls = at;
  while (ls > floor && (cls[s.charCodeAt(ls - 1)] & 2)) ls--;
  if (ls === at) { pos = at + 1; continue; }
  const dlim = ki < K.length && K[ki] > at ? K[ki] : n;
  let dot = -1, letters = -1, end = -1;
  for (let p = at + 1; p < dlim; p++) {
    const c = s.charCodeAt(p);
    if (!(cls[c] & 4)) break;
    if (c === 46) { dot = p; letters = 0; }
    else if ((cls[c] & 8) && letters >= 0) {
      letters++;
      if (letters >= 2 && dot > at + 1) end = p + 1;
    } else letters = -1;
  }
  if (end < 0) { pos = at + 1; continue; }
  E.push(ls, end);
  pos = end;
}

// Merge key/email spans into barriers [start, end, kind] for the card pass.
const B = [];
{
  let a = 0, b = 0;
  while (a < K.length || b < E.length) {
    if (b >= E.length || (a < K.length && K[a] < E[b])) { B.push(K[a], K[a + 1], 0); a += 2; }
    else { B.push(E[b], E[b + 1], 1); b += 2; }
  }
}

function shapeAt(st, limit) {
  let p = st;
  for (let g = 0; g < 4; g++) {
    if (g > 0) { const c = s.charCodeAt(p); if (c === 45 || c === 32) p++; }
    if (p + 4 > limit) return -1;
    for (let d = 0; d < 4; d++) {
      const c = s.charCodeAt(p + d);
      if (c < 48 || c > 57) return -1;
    }
    p += 4;
  }
  return p;
}

// Pass 3: cards. The boundary regex finds ordinary cards in the original
// text; cards touching a placeholder (where the original neighbours lie
// about the boundary) are probed directly at each barrier edge.
const C = [];
{
  const re = /\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g;
  let m, bi = 0;
  while ((m = re.exec(s)) !== null) {
    const st = m.index, en = st + m[0].length;
    while (bi < B.length && B[bi + 1] <= st) bi += 3;
    if (bi < B.length && B[bi] < en) { re.lastIndex = st + 1; continue; }
    C.push(st, en);
  }
}
const A = [];
for (let bi = 0; bi < B.length; bi += 3) {
  const bs = B[bi], be = B[bi + 1];
  const prevEnd = bi >= 3 ? B[bi - 2] : 0;
  const nextStart = bi + 3 < B.length ? B[bi + 3] : n;
  for (let st = bs - 19; st <= bs - 16; st++) {
    if (st < prevEnd) continue;
    const c0 = s.charCodeAt(st);
    if (c0 < 48 || c0 > 57) continue;
    if (shapeAt(st, bs) !== bs) continue;
    if (st === 0 || st === prevEnd || !(cls[s.charCodeAt(st - 1)] & 16)) A.push(st, bs);
  }
  if (be < n) {
    const c0 = s.charCodeAt(be);
    if (c0 >= 48 && c0 <= 57) {
      const en = shapeAt(be, nextStart);
      if (en > 0 && (en === n || en === nextStart || !(cls[s.charCodeAt(en)] & 16))) A.push(be, en);
    }
  }
}
// Leftmost-greedy merge of ordinary and barrier-edge card candidates.
const F = [];
{
  let a = 0, b = 0, lastEnd = -1;
  while (a < C.length || b < A.length) {
    let st, en;
    if (b >= A.length || (a < C.length && C[a] <= A[b])) { st = C[a]; en = C[a + 1]; a += 2; }
    else { st = A[b]; en = A[b + 1]; b += 2; }
    if (st >= lastEnd) { F.push(st, en); lastEnd = en; }
  }
}

// One rope assembly over every span in order.
let out = '', last = 0, bi = 0, ci = 0;
while (bi < B.length || ci < F.length) {
  let st, en, ph;
  if (ci >= F.length || (bi < B.length && B[bi] < F[ci])) {
    st = B[bi]; en = B[bi + 1]; ph = B[bi + 2] === 0 ? '[KEY]' : '[EMAIL]'; bi += 3;
  } else {
    st = F[ci]; en = F[ci + 1]; ph = '[CARD]'; ci += 2;
  }
  out += s.slice(last, st) + ph;
  last = en;
}
out += s.slice(last);
const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
fs.writeFileSync(outDir + '/' + outName, out, 'latin1');
process.exit(0);

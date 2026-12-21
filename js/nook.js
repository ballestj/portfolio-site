/* Ink nook — a corner library drawn stroke by stroke.
   Geometry: a small 3D room projected with a two-point camera.
   Ink: perfect-freehand (MIT, Steve Ruiz) variable-width strokes.
   Colour: flat spot fills nudged off the ink (misregistration). */

const getStroke = window.PF_getStroke;
const SVGNS = 'http://www.w3.org/2000/svg';
const INK = '#25252a';
const MX = 2.2, MY = -1.6;               // spot-colour misregistration (px)
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const PAL = {
  wallA: '#e3e4e1', wallB: '#d8dad7', teal: '#2f8f8a', tealL: '#5fb3ab', tealD: '#1f6764',
  red: '#d9553f', yellow: '#f1bd3a', green: '#7fae5a', blue: '#527b98', pink: '#e58aa0',
  orange: '#e98a3a', plum: '#8c6bb1', slate: '#6f8f9a', cream: '#f4ead6', paper: '#fcfbf7',
  wood: '#ecdcbc', woodD: '#d3be97', ginger: '#eaa23c', gingerD: '#c47622'
};
const BOOK_COLS = [PAL.red, PAL.yellow, PAL.teal, PAL.green, PAL.blue, PAL.pink, PAL.orange, PAL.plum, PAL.cream, PAL.slate, PAL.red, PAL.yellow];


/* shelf palettes: ?shelf=teal|seaglass|sage|moss */
const SHELVES = {
  teal:     { desk: ['#2f8f8a', '#5fb3ab', '#1f6764'], tall: ['#2f8f8a', '#5fb3ab', '#1f6764'], back: null },
  seaglass: { desk: ['#3d8f76', '#72b89b', '#286653'], tall: ['#3d8f76', '#72b89b', '#286653'], back: '#dde6d5' },
  sage:     { desk: ['#3d8f76', '#72b89b', '#286653'], tall: ['#7d9f73', '#a8c49b', '#5a7b52'], back: '#e3e8d9' },
  moss:     { desk: ['#74a065', '#a2c590', '#557d4a'], tall: ['#74a065', '#a2c590', '#557d4a'], back: '#eeebd8' }
};
const SHELF = SHELVES[new URLSearchParams(location.search).get('shelf')] || SHELVES.moss;
const shelfCol = (s) => s >= 4.2 ? SHELF.tall : SHELF.desk;

/* ---------- tiny utils ---------- */
const grey = c => { const p = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)); const l = Math.round((p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11) * 0.55 + 0xd6 * 0.45); const h = l.toString(16).padStart(2, '0'); return '#' + h + h + h; };
const hs = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
function mix(c1, c2, k) {
  const p = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const a = p(c1), b = p(c2);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
const f1 = n => n.toFixed(1);

/* ---------- camera ---------- */
const VW = 900, VH = 960;
const CAM = [13.6, 4.6, 13.6], TGT = [1.4, 4.6, 1.4];
const FWD = norm(sub(TGT, CAM)), RIGHT = [-FWD[2], 0, FWD[0]];
const FOC = 1230, CX = VW / 2, CY = 440;
function P(p) {
  const d = sub(p, CAM), zc = dot(d, FWD);
  return [CX + FOC * dot(d, RIGHT) / zc, CY - FOC * d[1] / zc];
}
const depthOf = p => dot(sub(p, CAM), FWD);

/* ---------- ink ---------- */
function outlineToPath(pts) {
  if (pts.length < 4) return '';
  const avg = (a, b) => (a + b) / 2;
  let a = pts[0], b = pts[1], c = pts[2];
  let d = `M${f1(a[0])},${f1(a[1])} Q${f1(b[0])},${f1(b[1])} ${f1(avg(b[0], c[0]))},${f1(avg(b[1], c[1]))} T`;
  for (let i = 2; i < pts.length - 1; i++) { a = pts[i]; b = pts[i + 1]; d += `${f1(avg(a[0], b[0]))},${f1(avg(a[1], b[1]))} `; }
  return d + 'Z';
}
function strokePath(pts, size, taper) {
  return outlineToPath(getStroke(pts, {
    size, thinning: 0.62, smoothing: 0.55, streamline: 0.28, simulatePressure: false, last: true,
    start: { taper: taper, cap: true }, end: { taper: taper * 0.8, cap: true }
  }));
}
const pathEl = (d, fill, extra = '') => d ? `<path d="${d}" fill="${fill}"${extra}/>` : '';

/* A straight edge, wobbled like a hand would: overshoot or fall short at the ends,
   a gentle bow, and pressure that swells in the middle. Same key -> same wobble,
   so a moving book keeps its line character. */
function inkLine(a, b, w, key, color = INK) {
  const r = rng(hs(key));
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.8) return '';
  const dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, px = -dy, py = dx;
  const o0 = r() * 3.2 - 1.0, o1 = r() * 3.2 - 1.0;
  const bow = (r() - 0.5) * Math.min(L * 0.014, 2.6);
  const amp = Math.min(0.35 + r() * 0.7, L * 0.04), fr = 0.7 + r() * 1.3, ph = r() * 6.28;
  const pk = 0.75 + r() * 0.5, n = 10, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, s = -o0 + t * (L + o0 + o1);
    const off = bow * Math.sin(Math.PI * t) + amp * Math.sin(fr * 6.28 * t + ph) * 0.5;
    pts.push([a[0] + dx * s + px * off, a[1] + dy * s + py * off, 0.3 + 0.55 * Math.pow(Math.sin(Math.PI * t), 0.6) * pk]);
  }
  return pathEl(strokePath(pts, w, Math.min(L * 0.25, 10)), color);
}
/* Catmull-Rom through points -> dense list (open or closed) */
function smooth(pts, closed, seg = 7) {
  const out = [], n = pts.length, g = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let k = 0; k < seg; k++) {
      const t = k / seg, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  if (!closed) out.push(pts[n - 1].slice(0, 2));
  return out;
}
/* Curved ink stroke through screen points */
function inkCurve(pts, w, key, closed = false, color = INK) {
  const r = rng(hs(key)), dense = smooth(pts, closed);
  if (closed) dense.push(dense[0], dense[1]);
  const pk = 0.8 + r() * 0.4, ph = r() * 6.28, N = dense.length;
  const withP = dense.map((p, i) => {
    const t = i / (N - 1);
    return [p[0] + Math.sin(t * 9 + ph) * 0.4, p[1] + Math.cos(t * 7 + ph) * 0.4, closed ? 0.5 + 0.25 * Math.sin(t * 12 + ph) * pk : 0.3 + 0.55 * Math.pow(Math.sin(Math.PI * t), 0.6) * pk];
  });
  return pathEl(strokePath(withP, w, closed ? 0 : 8), color);
}
/* Flat spot colour, nudged off the line work */
function spot(poly, color, key, extra = '') {
  const r = rng(hs(key + 'f'));
  const pts = poly.map(p => [p[0] + MX + (r() - 0.5) * 1.6, p[1] + MY + (r() - 0.5) * 1.6]);
  return `<path d="M${pts.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z" fill="${color}"${extra}/>`;
}
function spotSmooth(pts2, color, key) {
  const d = smooth(pts2, true, 5).map(p => [p[0] + MX, p[1] + MY]);
  return `<path d="M${d.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z" fill="${color}"/>`;
}

/* ---------- boxes ---------- */
/* box: centre c, unit axes e[0..2], half sizes h[0..2]; colour(axis, sign) -> fill or null */
function boxCorners(b) {
  const out = [];
  for (let i = 0; i < 8; i++) {
    let p = b.c;
    for (let k = 0; k < 3; k++) p = add(p, mul(b.e[k], b.h[k] * ((i >> k) & 1 ? 1 : -1)));
    out.push(p);
  }
  return out;
}
const FACE_ORDER = (k) => { const a = (k + 1) % 3, bb = (k + 2) % 3; return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => (u << a) | (v << bb)); };
function renderBox(b, key, opt = {}) {
  const C3 = boxCorners(b), C2 = C3.map(P);
  const vis = {};
  let out = '';
  for (let k = 0; k < 3; k++) for (const s of [0, 1]) {
    const n = mul(b.e[k], s ? 1 : -1), fc = add(b.c, mul(n, b.h[k]));
    vis[k + '' + s] = dot(n, sub(CAM, fc)) > 0;
  }
  // fills
  for (let k = 0; k < 3; k++) for (const s of [0, 1]) {
    if (!vis[k + '' + s]) continue;
    const col = b.color(k, s); if (!col) continue;
    const idx = FACE_ORDER(k).map(i => s ? i | (1 << k) : i);
    out += spot(idx.map(i => C2[i]), col, key + 'F' + k + s);
  }
  if (b.detail) out += b.detail(vis, b, key);
  // edges: each once; silhouette heavier than interior (the inker's rule)
  const wS = opt.wS || 2.1, wI = opt.wI || 1.15, ink = opt.ink || INK;
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) {
    if ((i >> k) & 1) continue;
    const j = i | (1 << k);
    const fa = [0, 1, 2].filter(m => m !== k).map(m => vis[m + '' + ((i >> m) & 1)]);
    const nv = fa.filter(Boolean).length;
    if (!nv) continue;
    out += inkLine(C2[i], C2[j], nv === 1 ? wS : wI, key + 'E' + i + k, ink);
  }
  return out;
}
/* point on a face: axis k side s, local u,v in [-1,1] along the other two axes */
function facePt(b, k, s, u, v) {
  const a = (k + 1) % 3, bb = (k + 2) % 3;
  return P(add(add(add(b.c, mul(b.e[k], b.h[k] * (s ? 1 : -1))), mul(b.e[a], b.h[a] * u)), mul(b.e[bb], b.h[bb] * v)));
}

/* ---------- scene data ---------- */
const UP = [0, 1, 0];
const WALLS = {
  A: { along: [1, 0, 0], normal: [0, 0, 1], at: (s, y, d) => [s, y, d] },   // screen right
  B: { along: [0, 0, 1], normal: [1, 0, 0], at: (s, y, d) => [d, y, s] }    // screen left
};
/* The library's contents come from data/library.json (edited in Pages CMS), turned into shelf entries here.
   Desk: what's being read now and books finished this month (up to 3), plus the one paper on my desk. Other papers: the drawers.
   Everything else goes on the shelves, each item always landing in the same spot. */
let ENTRIES = [], THOUGHTS = null, WRITING = null, SETTINGS = { pages: {} };
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function toEntries(items) {
  const now = new Date(), ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const label = it => {
    const paper = it.kind === 'paper' ? ' · paper' : '';
    if (it.status === 'reading') return 'Reading now' + paper;
    if (it.status === 'next') return 'Up next' + paper;
    if (it.status === 'finished') {
      if (it.finished === ym) return 'Finished this month' + paper;
      const [y, m] = String(it.finished || '').split('-');
      return (m ? `Finished ${MONTHS[+m - 1]} ${y}` : 'Finished') + paper;
    }
    return 'On the shelf' + paper;
  };
  const out = items.filter(it => it && it.title).map(it => ({ ...it, statusLabel: label(it) }));
  const deskRank = it => it.status === 'reading' ? 0 : (it.status === 'finished' && it.finished === ym) ? 1 : it.status === 'next' ? 2 : 9;
  const deskBooks = out.filter(it => it.kind !== 'paper' && deskRank(it) < 9).sort((a, b) => deskRank(a) - deskRank(b)).slice(0, 3);
  // the paper on the desk: a reading paper with "On my desk" ticked; if several are, the one edited last
  const deskPaper = out.filter(it => it.kind === 'paper' && it.status === 'reading' && it.desk !== false)
    .sort((a, b) => String(b._edited || '').localeCompare(String(a._edited || '')))[0] || null;
  if (deskPaper) deskPaper.statusLabel = 'On my desk · paper';
  const papers = out.filter(it => it.kind === 'paper' && it !== deskPaper);             // every other paper lives in a drawer
  DRAWER_PLAN = planDrawers(papers, ym);
  out.forEach(it => { it.where = deskBooks.includes(it) ? 'desk' : it === deskPaper ? 'deskpaper' : papers.includes(it) ? 'paper' : 'shelf'; });
  return out;
}

const items = [];       // everything hoverable
const layers = {};
let showGrowth = false;

function bookColors(base, opt = {}) {
  const pages = opt.pages || PAL.cream;
  return (k, s) => {
    if (opt.ghost) return PAL.paper;
    if (k === opt.spineAxis) return s ? base : mix(base, '#000000', 0.25);
    if (k === opt.pageAxis) return pages;
    return mix(base, '#1d1d22', 0.18);
  };
}
function spineDetail(r, base) {
  const style = Math.floor(r() * 5), y1 = 0.55 + r() * 0.25, y2 = -0.65 - r() * 0.2, lab = r() < 0.4;
  const dark = mix(base, '#000000', 0.45);
  return (vis, b, key) => {
    if (!vis['11'] || b.ghost) return '';
    let o = '';
    // spine face is axis 1 (+). Its local axes: u along axis 2 (up), v along axis 0 (thickness)
    const L = (u1, v1, u2, v2, w, kk, col = INK) => inkLine(facePt(b, 1, 1, u1, v1), facePt(b, 1, 1, u2, v2), w, key + kk, col);
    if (style === 0 || style === 3) { o += L(y1, -1, y1, 1, 0.9, 'b1'); o += L(y1 + 0.08, -1, y1 + 0.08, 1, 0.9, 'b2'); }
    if (style === 1) { o += spot([facePt(b, 1, 1, y1, -1), facePt(b, 1, 1, y1, 1), facePt(b, 1, 1, y1 + 0.18, 1), facePt(b, 1, 1, y1 + 0.18, -1)], dark, key + 'bd'); }
    if (style !== 2) { o += L(y2, -1, y2, 1, 0.9, 'b3'); }
    if (style === 4) { o += L(0.82, -1, 0.82, 1, 0.8, 'b5'); o += L(-0.85, -1, -0.85, 1, 0.8, 'b6'); }
    if (lab) {
      const q = [facePt(b, 1, 1, 0.35, -0.55), facePt(b, 1, 1, 0.35, 0.55), facePt(b, 1, 1, -0.05, 0.55), facePt(b, 1, 1, -0.05, -0.55)];
      o += spot(q, PAL.paper, key + 'lab');
      o += inkLine(q[0], q[1], 0.7, key + 'l1') + inkLine(q[1], q[2], 0.7, key + 'l2') + inkLine(q[2], q[3], 0.7, key + 'l3') + inkLine(q[3], q[0], 0.7, key + 'l4');
    }
    return o;
  };
}

/* ---------- build ---------- */
function makeItem(layer, spec) {
  const it = Object.assign({ out: 0, target: 0, lift: 0.05, dist: 0.48 }, spec);
  it.g = document.createElementNS(SVGNS, 'g');
  layers[layer].appendChild(it.g);
  it.layer = layer;
  items.push(it);
  return it;
}
function addShelfBook(wall, s, t, yBase, h, d, key, r) {
  const W = WALLS[wall], base = BOOK_COLS[Math.floor(r() * BOOK_COLS.length)];
  const c = add(W.at(s + t / 2, yBase + h / 2, d / 2 + 0.03), [0, 0, 0]);
  const box = { c, e: [W.along, W.normal, UP], h: [t / 2, d / 2, h / 2], base };
  box.color = bookColors(base, { spineAxis: 1, pageAxis: 2 });
  box.detail = spineDetail(r, base);
  makeItem('wall' + wall, { kind: 'book', key, box, rest: c, dir: W.normal, sort: s });
}
function addLyingBook(layer, c, e0, e1, h, base, key, r, dir, sortKey) {
  const box = { c, e: [e0, e1, UP], h, base };
  box.color = (k, s) => box.ghost ? PAL.paper : k === 2 ? (s ? base : mix(base, '#000000', 0.2)) : k === 1 ? mix(base, '#000000', s ? 0.12 : 0.3) : PAL.cream;
  box.detail = (vis, b, kk) => {
    if (b.ghost) return '';
    let o = '';
    if (vis['01'] || vis['00']) { const s = vis['01'] ? 1 : 0; for (const v of [-0.3, 0.25]) o += inkLine(facePt(b, 0, s, -0.95, v), facePt(b, 0, s, 0.95, v), 0.6, kk + 'pg' + v, '#9b9688'); }
    if (vis['21']) { o += inkLine(facePt(b, 2, 1, 0.78, -1), facePt(b, 2, 1, 0.78, 1), 0.8, kk + 'cv'); }
    return o;
  };
  return makeItem(layer, { kind: 'book', key, box, rest: c, dir, sort: sortKey, dist: 0.42, lift: 0.12 });
}
function fillRow(wall, s0, s1, yBase, gapH, key) {
  const r = rng(hs(key));
  let s = s0 + 0.04, n = 0;
  while (s < s1 - 0.17) {
    const roll = r(), room = s1 - s;
    if (roll < 0.06 && room > 0.9) { s += 0.25 + r() * 0.35; continue; }
    if (roll < 0.15 && room > 1.0) {                                 // a lying stack
      const w = 0.78 + r() * 0.2, cnt = 2 + Math.floor(r() * 3); let y = yBase;
      for (let i = 0; i < cnt; i++) {
        const th = 0.11 + r() * 0.08, len = w - r() * 0.12, dp = 0.55 + r() * 0.2, base = BOOK_COLS[Math.floor(r() * BOOK_COLS.length)];
        const W = WALLS[wall];
        const c = W.at(s + w / 2 + (r() - 0.5) * 0.06, y + th / 2, dp / 2 + 0.05);
        const it = addLyingBook('wall' + wall, c, W.along, W.normal, [len / 2, dp / 2, th / 2], base, key + 'st' + i, r, W.normal, s + i * 0.001);
        it.dist = 0.4; it.lift = 0.02;
        y += th;
      }
      s += w + 0.06; continue;
    }
    if (roll < 0.2 && room > 0.9) {                                  // a storage box
      const w = 0.6 + r() * 0.25, h = 0.42 + r() * 0.25, d = 0.78, W = WALLS[wall];
      const col = [PAL.yellow, PAL.tealL, PAL.red, PAL.cream][Math.floor(r() * 4)];
      const box = { c: W.at(s + w / 2, yBase + h / 2, d / 2 + 0.04), e: [W.along, W.normal, UP], h: [w / 2, d / 2, h / 2] };
      box.color = (k, sg) => k === 1 ? col : k === 2 ? mix(col, '#ffffff', 0.25) : mix(col, '#000000', 0.18);
      box.detail = (vis, b, kk) => {
        if (!vis['11']) return '';
        const q = [facePt(b, 1, 1, 0.3, -0.4), facePt(b, 1, 1, 0.3, 0.4), facePt(b, 1, 1, -0.1, 0.4), facePt(b, 1, 1, -0.1, -0.4)];
        return spot(q, PAL.paper, kk + 'lb') + q.map((p, i) => inkLine(p, q[(i + 1) % 4], 0.8, kk + 'q' + i)).join('');
      };
      makeItem('wall' + wall, { kind: 'decor', key: key + 'bx' + n, box, rest: box.c, dir: W.normal, sort: s, label: 'A box of loose notes' });
      s += w + 0.06; n++; continue;
    }
    const t = 0.15 + r() * 0.2, h = Math.min(gapH - 0.07, 0.74 + r() * 0.4), d = 0.56 + r() * 0.3;
    addShelfBook(wall, s, t, yBase, h, d, key + 'b' + n, r);
    s += t + (r() < 0.12 ? 0.02 : 0.004); n++;
  }
}
function board(layer, wall, s0, s1, y, depth, key) {
  const W = WALLS[wall];
  const box = { c: W.at((s0 + s1) / 2, y, depth / 2), e: [W.along, W.normal, UP], h: [(s1 - s0) / 2, depth / 2, 0.06] };
  const sc = shelfCol(s0);
  box.color = (k, s) => k === 2 ? sc[1] : k === 1 ? sc[0] : sc[2];
  return renderBox(box, key, { wS: 2.4, wI: 1.3 });
}
function panel(wall, s, y0, y1, depth, key) {
  const W = WALLS[wall];
  const box = { c: W.at(s + 0.05, (y0 + y1) / 2, depth / 2), e: [W.along, W.normal, UP], h: [0.05, depth / 2, (y1 - y0) / 2] };
  const sc = shelfCol(s >= 4.2 ? s : 0);
  box.color = (k) => k === 2 ? sc[1] : k === 1 ? sc[0] : sc[2];
  return renderBox(box, key, { wS: 2.4, wI: 1.3 });
}
function hatchUnder(wall, s0, s1, y, key) {     // shadow on the back wall under a board
  const W = WALLS[wall], r = rng(hs(key)); let o = '';
  for (let s = s0 + 0.05; s < s1 - 0.1; s += 0.11 + r() * 0.05) {
    const a = P(W.at(s, y - 0.04, 0.005)), b = P(W.at(s + 0.16, y - 0.3 - r() * 0.15, 0.005));
    o += inkLine(a, b, 0.75, key + s.toFixed(2), '#6c6e70');
  }
  return o;
}

function buildRoom() {
  const RW = 6.45, RH = 9.6;
  let o = '';
  // walls: spot fills with ragged far edges, no outline except the corner and floor
  const r = rng(7);
  const wallPoly = (wall) => {
    const W = WALLS[wall], pts = [];
    pts.push(P(W.at(0, 0, 0)));
    for (let s = 0; s <= RW; s += RW / 6) pts.push(P(W.at(s, RH - r() * 0.5, 0)));
    pts.push(P(W.at(RW, 0, 0)));
    return pts;
  };
  o += spot(wallPoly('B'), PAL.wallB, 'wB');
  o += spot(wallPoly('A'), PAL.wallA, 'wA');
  // floor: a round rug
  const rug = []; for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; rug.push(P([4.6 + Math.cos(a) * 2.3, 0, 4.6 + Math.sin(a) * 2.3])); }
  o += spotSmooth(rug, '#efe2c4', 'rug');
  o += inkCurve(rug, 1.6, 'rugL', true);
  const rug2 = rug.map(p => [p[0], p[1]]).map((p, i) => { const a = i / 18 * 6.283; return P([4.6 + Math.cos(a) * 1.85, 0, 4.6 + Math.sin(a) * 1.85]); });
  o += inkCurve(rug2, 2.6, 'rugL2', true, '#a87a4f');
  const rug3 = rug.map((p, i) => { const a = i / 18 * 6.283; return P([4.6 + Math.cos(a) * 1.55, 0, 4.6 + Math.sin(a) * 1.55]); });
  o += inkCurve(rug3, 1, 'rugL3', true, '#a87a4f');
  for (let i = 0; i < 36; i++) { const a = i / 36 * 6.283; o += inkLine(P([4.6 + Math.cos(a) * 2.05, 0, 4.6 + Math.sin(a) * 2.05]), P([4.6 + Math.cos(a) * 2.28, 0, 4.6 + Math.sin(a) * 2.28]), 0.8, 'fr' + i, '#b08a62'); }
  // corner + skirting lines
  o += inkLine(P([0, 0, 0]), P([0, RH - 0.3, 0]), 2.6, 'corner');
  o += inkLine(P([0, 0, 0]), P([RW - 0.2, 0, 0]), 2.4, 'floorA');
  o += inkLine(P([0, 0, 0]), P([0, 0, RW - 0.2]), 2.4, 'floorB');
  // a framed pinboard on wall B above shelves? keep wall calm: a few pencil hatches near the top corner
  for (let i = 0; i < 7; i++) o += inkLine(P([0, 8.6 + i * 0.12, 0.15]), P([0, 8.9 + i * 0.12, 0.7]), 0.7, 'hc' + i, '#8a8c8e');
  return o;
}

function buildWall(wall) {
  const L = layers['wall' + wall];
  const st = document.createElementNS(SVGNS, 'g');
  L.appendChild(st);
  let o = '';
  const s0 = wall === 'A' ? 1.0 : 0.0;
  const desk = [4.15, 5.45, 6.75, 8.05];
  const tall = [0.15, 1.45, 2.8, 4.15, 5.45, 6.75, 8.05];
  // a soft back inside each unit
  if (SHELF.back) {
    const W = WALLS[wall], unit = (a, b, y0, y1) => spot([P(W.at(a, y0, 0.004)), P(W.at(b, y0, 0.004)), P(W.at(b, y1, 0.004)), P(W.at(a, y1, 0.004))], SHELF.back, wall + 'bk' + a);
    o += unit(s0, 4.05, 4.15, 8.05) + unit(4.3, 6.4, 0.1, 8.05);
  }
  // shadows first
  for (let i = 1; i < desk.length; i++) o += hatchUnder(wall, s0, 4.0, desk[i] - 0.06, wall + 'hd' + i);
  for (let i = 1; i < tall.length; i++) o += hatchUnder(wall, 4.35, 6.35, tall[i] - 0.06, wall + 'ht' + i);
  o += hatchUnder(wall, s0, 4.0, 4.0, wall + 'hdesk');
  for (const y of desk) o += board(L, wall, s0, 4.0, y, 1.0, wall + 'bd' + y);
  for (const y of tall) o += board(L, wall, 4.35, 6.35, y, 1.0, wall + 'bt' + y);
  st.innerHTML = o;
  // books
  for (let i = 0; i < desk.length - 1; i++) fillRow(wall, s0, 4.0, desk[i] + 0.06, desk[i + 1] - desk[i] - 0.12, wall + 'rd' + i);
  for (let i = 0; i < tall.length - 1; i++) fillRow(wall, 4.35, 6.35, tall[i] + 0.06, tall[i + 1] - tall[i] - 0.12, wall + 'rt' + i);
  // side panels drawn as items so the sort places them correctly
  const pans = [[4.0, 4.09, 8.11], [4.25, 0, 8.11], [6.35, 0, 8.11]];
  for (const [s, y0, y1] of pans) {
    const g = document.createElementNS(SVGNS, 'g'); g.innerHTML = panel(wall, s, y0, y1, 1.0, wall + 'p' + s);
    items.push({ kind: 'static', g, sort: s + 0.0001, layer: 'wall' + wall }); L.appendChild(g);
  }
}

function buildDesk() {
  const L = layers.desk; let o = '';
  const top = (x0, x1, z0, z1, key) => {
    const box = { c: [(x0 + x1) / 2, 3.0, (z0 + z1) / 2], e: [[1, 0, 0], [0, 0, 1], UP], h: [(x1 - x0) / 2, (z1 - z0) / 2, 0.08] };
    box.color = (k) => k === 2 ? PAL.wood : PAL.woodD;
    return renderBox(box, key, { wS: 2.5, wI: 1.3 });
  };
  const cab = (x0, x1, z0, z1, front, key) => {
    const box = { c: [(x0 + x1) / 2, 1.46, (z0 + z1) / 2], e: [[1, 0, 0], [0, 0, 1], UP], h: [(x1 - x0) / 2, (z1 - z0) / 2, 1.46] };
    box.color = (k, s) => k === 2 ? SHELF.desk[1] : (k === front ? SHELF.desk[0] : SHELF.desk[2]);
    box.detail = (vis, b, kk) => {
      const s = 1; if (!vis[front + '' + s]) return '';
      let d = '';
      // drawers: face axis=front, local axes (front+1)%3,(front+2)%3; find which is UP
      const a = (front + 1) % 3, upLocal = a === 2 ? 'u' : 'v';
      for (const y of [0.33, -0.33]) {
        const p1 = upLocal === 'u' ? facePt(b, front, 1, y, -0.9) : facePt(b, front, 1, -0.9, y);
        const p2 = upLocal === 'u' ? facePt(b, front, 1, y, 0.9) : facePt(b, front, 1, 0.9, y);
        d += inkLine(p1, p2, 1.2, kk + 'dr' + y);
      }
      for (const y of [0.66, 0, -0.66]) {
        const p = upLocal === 'u' ? facePt(b, front, 1, y, 0) : facePt(b, front, 1, 0, y);
        d += `<ellipse cx="${f1(p[0] + MX)}" cy="${f1(p[1] + MY)}" rx="5" ry="3.2" fill="${PAL.yellow}"/>` + inkCurve([[p[0] - 5, p[1]], [p[0], p[1] - 3], [p[0] + 5, p[1]], [p[0], p[1] + 3]], 1.1, kk + 'kn' + y, true);
      }
      return d;
    };
    return renderBox(box, key, { wS: 2.4, wI: 1.3 });
  };
  o += cab(0, 1.4, 2.9, 4.0, 0, 'cabB');
  o += cab(2.9, 4.05, 0, 1.4, 1, 'cabA');
  const leg = { c: [1.42, 1.46, 1.42], e: [[1, 0, 0], [0, 0, 1], UP], h: [0.05, 0.05, 1.46] }; leg.color = () => PAL.woodD;
  o += renderBox(leg, 'leg', { wS: 1.8 });
  o += top(0, 4.1, 0, 1.5, 'topA');
  o += top(0, 1.5, 1.5, 4.1, 'topB');
  L.innerHTML = o;
}

function buildDeskItems() {
  const r = rng(99);
  const Y = 3.08;
  // lamp (static, drawn in screen space from projected anchors)
  const lampG = document.createElementNS(SVGNS, 'g'); layers.deskStatic.appendChild(lampG);
  {
    const b = P([0.32, Y, 0.32]), s = FOC / depthOf([0.32, Y, 0.32]);
    const k = s * 1.15;
    let o = `<ellipse cx="${f1(b[0] + MX)}" cy="${f1(b[1] + MY)}" rx="${f1(0.32 * k)}" ry="${f1(0.1 * k)}" fill="${PAL.red}"/>`;
    o += inkCurve([[b[0] - 0.32 * k, b[1]], [b[0], b[1] - 0.1 * k], [b[0] + 0.32 * k, b[1]], [b[0], b[1] + 0.1 * k]], 1.8, 'lb', true);
    const j1 = [b[0] + 0.12 * k, b[1] - 0.55 * k], j2 = [b[0] + 0.42 * k, b[1] - 0.82 * k];
    o += inkLine([b[0], b[1] - 0.02 * k], j1, 2.2, 'la1') + inkLine(j1, j2, 2.2, 'la2');
    o += `<circle cx="${f1(j1[0])}" cy="${f1(j1[1])}" r="3.2" fill="${INK}"/>`;
    const shade = [[j2[0] - 0.08 * k, j2[1] - 0.12 * k], [j2[0] + 0.12 * k, j2[1] - 0.1 * k], [j2[0] + 0.34 * k, j2[1] + 0.2 * k], [j2[0] + 0.02 * k, j2[1] + 0.32 * k]];
    o += spot(shade, PAL.yellow, 'lsh');
    o += shade.map((p, i) => inkLine(p, shade[(i + 1) % 4], i === 2 ? 1.4 : 2.0, 'ls' + i)).join('');
    // light rays (pencil)
    for (let i = 0; i < 4; i++) o += inkLine([j2[0] + (0.24 + i * 0.05) * k, j2[1] + (0.34 + i * 0.02) * k], [j2[0] + (0.33 + i * 0.12) * k, j2[1] + (0.7 + i * 0.06) * k], 0.7, 'ray' + i, '#b48a1c');
    lampG.innerHTML = o;
    lampG.setAttribute('transform', `translate(${f1(2 * b[0])},0) scale(-1,1)`);   // arm reaches away from the cat
  }
  // mug
  const mugG = document.createElementNS(SVGNS, 'g'); layers.deskStatic.appendChild(mugG);
  {
    const b = P([0.95, Y, 2.35]), k = FOC / depthOf([0.95, Y, 2.35]);
    const w = 0.2 * k, h = 0.36 * k, e = 0.07 * k;
    const body = [[b[0] - w, b[1] - h], [b[0] + w, b[1] - h], [b[0] + w, b[1]], [b[0] - w, b[1]]];
    let o = spot(body, PAL.blue, 'mug') + `<ellipse cx="${f1(b[0] + MX)}" cy="${f1(b[1] - h + MY)}" rx="${f1(w)}" ry="${f1(e)}" fill="#5b4334"/>`;
    o += inkCurve([[b[0] - w, b[1] - h], [b[0], b[1] - h - e], [b[0] + w, b[1] - h], [b[0], b[1] - h + e]], 1.4, 'mt', true);
    o += inkLine([b[0] - w, b[1] - h], [b[0] - w, b[1]], 2, 'ml') + inkLine([b[0] + w, b[1] - h], [b[0] + w, b[1]], 2, 'mr');
    o += inkCurve([[b[0] - w, b[1]], [b[0], b[1] + e], [b[0] + w, b[1]]], 2, 'mb');
    o += inkCurve([[b[0] + w, b[1] - h * 0.75], [b[0] + w * 1.75, b[1] - h * 0.55], [b[0] + w, b[1] - h * 0.2]], 2, 'mh');
    o += inkCurve([[b[0] - 4, b[1] - h - 12], [b[0] + 3, b[1] - h - 22], [b[0] - 3, b[1] - h - 32]], 0.9, 'st1', false, '#8a8c8e');
    o += inkCurve([[b[0] + 7, b[1] - h - 10], [b[0] + 13, b[1] - h - 20], [b[0] + 8, b[1] - h - 30]], 0.9, 'st2', false, '#8a8c8e');
    mugG.innerHTML = o;
  }
  // reading stack (this month) on wing A
  const toCam = norm([CAM[0] - 3.2, 0, CAM[2] - 0.8]);
  let y = Y; const deskEntries = ENTRIES.filter(e => e.where === 'desk');
  const stackCols = [PAL.slate, PAL.green, PAL.red];
  for (let i = 0; i < 3; i++) {
    const th = [0.16, 0.13, 0.15][i], a = 0.55 + (r() - 0.5) * 0.5;
    const e1 = [Math.sin(a), 0, Math.cos(a)], e0 = [Math.cos(a), 0, -Math.sin(a)];
    const c = [3.25 + (r() - 0.5) * 0.1, y + th / 2, 0.75 + (r() - 0.5) * 0.1];
    const it = addLyingBook('deskItems', c, e0, e1, [0.4 - i * 0.03, 0.29, th / 2], stackCols[i], 'desk' + i, r, toCam, 100 + i);
    it.entry = deskEntries[2 - i]; y += th;
  }
  // the one paper on the desk, paperclipped: the paper I'm thinking about
  const dp = ENTRIES.find(e => e.where === 'deskpaper');
  if (dp) {
    const toCamB = norm([CAM[0] - 0.8, 0, CAM[2] - 3.2]);
    // propped against the wall at the back of the desk, leaning back a little, facing the room
    const t = 0.24, th = 0.014, hw = 0.36, hh = 0.48;
    const n = [Math.cos(t), Math.sin(t), 0], e1 = [-Math.sin(t), Math.cos(t), 0], e0 = [0, 0, 1];
    const c = [0.36 - hh * Math.sin(t), Y + 0.01 + hh * Math.cos(t), 3.3];
    const box = { c, e: [e0, e1, n], h: [hw, hh, th / 2] };
    box.color = (k) => k === 2 ? PAL.paper : '#e2dccb';
    box.detail = (vis, b, kk) => {
      if (!vis['21']) return '';
      let o = inkLine(facePt(b, 2, 1, -0.75, 0.7), facePt(b, 2, 1, 0.2, 0.7), 1.3, kk + 'tt');
      for (let j = 0; j < 7; j++) { const v = 0.45 - j * 0.17; o += inkLine(facePt(b, 2, 1, -0.75, v), facePt(b, 2, 1, j === 6 ? 0.1 : 0.72, v), 0.55, kk + 'tx' + j, '#7a7c80'); }
      // a paperclip over the top edge
      const clip = [[0.5, 1.12], [0.5, 0.62], [0.58, 0.56], [0.66, 0.62], [0.66, 1.02], [0.6, 1.07], [0.555, 1.02], [0.555, 0.72]];
      o += inkCurve(clip.map(([u, v]) => facePt(b, 2, 1, u, v)), 1.3, kk + 'clip', false, '#6f7a80');
      return o;
    };
    makeItem('deskItems', { kind: 'paper', key: 'deskpaper', box, rest: c, dir: toCamB, sort: 200, dist: 0.35, lift: 0.08, entry: dp, catSpot: [1.05, 3.08, 3.45], touchOff: 0 });
  }
}

/* ---------- the paper drawers ----------
   Six drawers in the two desk cabinets. Top left is this month: up next, reading, finished this month.
   The next four hold finished papers, newest first, about ten a drawer, a whole month at a time where it fits,
   each with a label on its front. Whatever is older goes in the archive (bottom right), which opens far longer
   than a drawer should and leads to the reading log. Folders are coloured by status. */
const ROWS = [[1.95, 2.88], [0.99, 1.92], [0.05, 0.96]];
const CABS = {
  L: { front: 1.4, s0: 2.95, s1: 3.95, W: (u, y, s) => [u, y, s], kU: 0, kS: 1 },   // left cabinet: front faces +x, slides along x
  R: { front: 1.4, s0: 2.95, s1: 4.0, W: (u, y, s) => [s, y, u], kU: 1, kS: 0 }    // right cabinet: front faces +z, slides along z
};
const SLOTS = [['L', 0], ['L', 1], ['L', 2], ['R', 0], ['R', 1], ['R', 2]];
const FOLDER_COL = { reading: PAL.teal, next: PAL.yellow, finished: PAL.green };
const DRAWER_CAP = 10, MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let DRAWER_PLAN = [];
function planDrawers(papers, ym) {
  const rank = it => it.status === 'reading' ? 0 : it.status === 'next' ? 1 : 2;
  const now = papers.filter(it => it.status !== 'finished' || it.finished === ym).sort((a, b) => rank(a) - rank(b) || String(a.title).localeCompare(b.title));
  const past = papers.filter(it => it.status === 'finished' && it.finished !== ym)
    .sort((a, b) => String(b.finished || '').localeCompare(String(a.finished || '')) || String(a.title).localeCompare(b.title));
  const byMonth = [];
  past.forEach(it => { const m = /^\d{4}-\d{2}$/.test(it.finished || '') ? it.finished : ''; const last = byMonth[byMonth.length - 1];
    if (last && last.m === m) last.items.push(it); else byMonth.push({ m, items: [it] }); });
  const groups = []; let cur = [], archive = [];
  for (const { items: its } of byMonth) {
    if (groups.length >= 4) { archive.push(...its); continue; }
    if (cur.length && cur.length + its.length > DRAWER_CAP) { groups.push(cur); cur = []; if (groups.length >= 4) { archive.push(...its); continue; } }
    for (const it of its) { if (cur.length >= DRAWER_CAP) { groups.push(cur); cur = []; if (groups.length >= 4) { archive.push(it); continue; } } cur.push(it); }
  }
  if (cur.length) { if (groups.length < 4) groups.push(cur); else archive.push(...cur); }
  const mLabel = m => { const [y, mm] = m.split('-'); return [MON3[+mm - 1], y]; };
  const rangeLabel = (g, short) => {
    const ms = g.map(it => it.finished).filter(m => /^\d{4}-\d{2}$/.test(m || '')).sort();
    if (!ms.length) return 'Undated';
    let [a, ya] = mLabel(ms[0]), [b, yb] = mLabel(ms[ms.length - 1]);
    if (short) { ya = '’' + ya.slice(2); yb = '’' + yb.slice(2); }
    return ms[0] === ms[ms.length - 1] ? `${a} ${ya}` : ya === yb ? `${a}–${b} ${ya}` : `${a} ${ya}–${b} ${yb}`;
  };
  const plan = [{ label: 'This month', title: 'This month', entries: now, current: true }];
  for (let i = 0; i < 4; i++) plan.push(groups[i] ? { label: rangeLabel(groups[i], true), title: rangeLabel(groups[i]), entries: groups[i] } : { label: '', entries: [] });
  plan.push({ label: 'Archive', entries: archive, archive: true });
  return plan;
}
const DRS = [];
function buildDrawer() {
  SLOTS.forEach(([cab, row], i) => {
    const C = CABS[cab], plan = DRAWER_PLAN[i] || { label: '', entries: [] }, [y0, y1] = ROWS[row];
    const D = { i, cab, row, C, y0, y1, plan, out: 0, hold: 0, long: 0, travel: cab === 'R' ? 0.95 : 1.1, depth: 1.0, folders: [], g: null, hitG: null };
    D.item = { isDrawer: true, kind: 'drawer', layer: 'drawer', out: 0, target: 0, drawer: D };
    D.g = document.createElementNS(SVGNS, 'g'); layers.drawer.appendChild(D.g);
    const list = plan.archive ? [] : plan.entries, n = list.length;
    D.folders = list.map((en, k) => {
      const s = C.s0 + 0.08 + (k + 0.5) * (C.s1 - C.s0 - 0.16) / Math.max(n, 1);          // index 0 is furthest back
      const col = FOLDER_COL[en.status] || PAL.cream;
      return { kind: 'paper', isFolder: true, key: `fd${i}_${k}`, idx: k, drawer: D, entry: en, s, col, tab: [-0.28, 0.02, 0.3][k % 3], out: 0, target: 0,
               layer: 'drawer', dir: UP, dist: 0.3, lift: 0, rest: C.W(2.0, 2.6, s), box: { base: col, h: [0.4, 0.02, 0.26] } };
    });
    // where the cat goes to paw a folder in this drawer
    const sMid = (C.s0 + C.s1) / 2;
    D.cat = cab === 'L'
      ? (row === 0 ? { desk: null, via: [1.15, 3.08, 1.15] } : { desk: [1.25, 3.08, 3.9], via: [1.15, 3.08, 1.15], floor: [2.1, 0, 4.4], sit: row === 2 })
      : (row === 0 ? { desk: null } : { desk: [3.95, 3.08, 1.2], floor: [4.5, 0, 2.0], sit: row === 2 });
    DRS.push(D);
  });
  DRS.forEach(renderDrawer);
}
function dBox(D, u0, u1, y0, y1, s0, s1, col, key, opt) {
  if (u1 - u0 < 0.006) return '';
  const a = D.C.W(u0, y0, s0), b = D.C.W(u1, y1, s1);
  const box = { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], e: [[1, 0, 0], [0, 0, 1], UP], h: [Math.abs(b[0] - a[0]) / 2, Math.abs(b[2] - a[2]) / 2, (y1 - y0) / 2] };
  box.color = typeof col === 'function' ? col : () => col;
  return renderBox(box, key, opt || { wS: 1.6, wI: 1 });
}
const hullPath = pts => { const hp = hull(pts.map(P)); return 'M' + hp.map(p => f1(p[0]) + ',' + f1(p[1])).join('L') + 'Z'; };
function drawerLabel(D, uFace) {
  // a small brass label holder near the top of the drawer front, with the drawer's dates
  const { C, y0, y1 } = D, sm = (C.s0 + C.s1) / 2, yc = y1 - 0.17, hw = 0.28, hh = 0.1, u = uFace + 0.006;
  const q = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([ds, dy]) => P(C.W(u, yc + dy, sm + ds)));
  const qi = [[-hw + 0.025, -hh + 0.02], [hw - 0.025, -hh + 0.02], [hw - 0.025, hh - 0.02], [-hw + 0.025, hh - 0.02]].map(([ds, dy]) => P(C.W(u, yc + dy, sm + ds)));
  let o = spot(q, '#c9a24a', `lb${D.i}`) + spot(qi, PAL.paper, `lbi${D.i}`);
  o += q.map((p, i) => inkLine(p, q[(i + 1) % 4], 0.9, `lbe${D.i}${i}`)).join('');
  if (D.plan.label) {
    const O = P(C.W(u, yc, sm)); let ex = sub(P(C.W(u, yc, sm + 1)), O); const ey = sub(P(C.W(u, yc + 1, sm)), O);
    if (ex[0] < 0) ex = mul(ex, -1);                                    // read left to right whichever way the face turns
    const fs = D.plan.label.length > 13 ? 0.062 : D.plan.label.length > 10 ? 0.075 : 0.095;
    o += `<text transform="matrix(${[ex[0], ex[1], -ey[0], -ey[1], O[0], O[1]].map(v => v.toFixed(3)).join(' ')})" font-size="${fs}" text-anchor="middle" dominant-baseline="central" font-family="Newsreader, Georgia, serif" font-style="italic" fill="${INK}">${esc(D.plan.label)}</text>`;
  }
  return o;
}
function renderDrawer(D) {
  if (!D || !D.g) return;
  const { C, y0, y1 } = D, k = D.out, travel = D.travel + D.long;
  const uf = C.front + travel * k, ub = uf - D.depth - D.long, cu0 = Math.max(ub, C.front), sc = SHELF.desk;
  const s0 = C.s0, s1 = C.s1;
  const roleCol = (big, top, edge) => (kk) => kk === C.kS ? big : kk === 2 ? top : edge;
  let o = '', hits = '';
  if (k > 0.01) {
    const face = [[y0, s0 - 0.05], [y0, s1 + 0.05], [y1, s1 + 0.05], [y1, s0 - 0.05]].map(([y, s]) => P(C.W(C.front + 0.003, y, s)));
    o += `<path d="M${face.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z" fill="#2b302c"/>`;
    o += dBox(D, cu0, uf, y0, y0 + 0.05, s0, s1, '#d9cfb6', `dbot${D.i}`);
    if (ub >= C.front) o += dBox(D, ub, ub + 0.04, y0, y1 - 0.12, s0, s1, sc[2], `dback${D.i}`);
    o += dBox(D, cu0, uf, y0, y1 - 0.12, s0, s0 + 0.04, sc[2], `dsideL${D.i}`);
    if (D.plan.archive) {
      // the archive: folders file along the drawer's length, as many as fit in view
      const n = D.plan.entries.length, step = 0.085, first = Math.max(ub + 0.08, C.front + 0.02), last = uf - 0.08;
      const count = Math.min(n, Math.floor((last - first) / step) + 1, 60);
      for (let j = 0; j < count; j++) {
        const u = first + j * step, r = rng(hs('ar' + j));
        const top = y1 + 0.02 + r() * 0.12, en = D.plan.entries[j], c = (en && FOLDER_COL[en.status]) || PAL.green;
        const p = P(C.W(u, top, (s0 + s1) / 2)); if (p[1] > VH + 40 || p[0] < -40 || p[0] > VW + 40) continue;
        o += dBox(D, u - 0.014, u + 0.014, y0 + 0.05, top, s0 + 0.07, s1 - 0.07, (kk) => kk === C.kU ? c : kk === 2 ? mix(c, '#ffffff', 0.3) : mix(c, '#000000', 0.22), `af${j}`, { wS: 1.1, wI: 0.7 });
        const tc = s0 + 0.2 + (j % 4) * 0.2;
        o += dBox(D, u - 0.014, u + 0.014, top, top + 0.09, tc - 0.08, tc + 0.08, (kk) => kk === C.kU ? PAL.paper : mix(c, '#ffffff', 0.35), `at${j}`, { wS: 0.9, wI: 0.6 });
      }
    } else for (const f of D.folders) {                                // far to near
      const lift = 0.42 * Math.max(0, f.out), fy0 = y0 + 0.05 + lift, fy1 = y1 + 0.12 + 0.11 * (D.folders.length - 1 - f.idx) * Math.min(1, 6 / D.folders.length) + lift;
      const fu0 = Math.max(ub + 0.07, C.front), fu1 = uf - 0.07;
      if (fu1 - fu0 < 0.03) continue;
      const c = f.col;
      o += dBox(D, fu0, fu1, fy0, fy1, f.s - 0.02, f.s + 0.02, roleCol(c, mix(c, '#ffffff', 0.3), mix(c, '#000000', 0.22)), f.key, { wS: 1.3, wI: 0.8 });
      const tc = (fu0 + fu1) / 2 + f.tab * (fu1 - fu0), tw = 0.14;
      if (tc - tw > fu0 && tc + tw < fu1) o += dBox(D, tc - tw, tc + tw, fy1, fy1 + 0.13, f.s - 0.02, f.s + 0.02, roleCol(PAL.paper, mix(c, '#ffffff', 0.35), mix(c, '#ffffff', 0.35)), f.key + 't', { wS: 1.1, wI: 0.7 });
      f.rest = C.W((fu0 + fu1) / 2, fy1 - 0.3 - lift, f.s);
      const W = C.W;
      hits += `<path data-drawer="${D.i}" data-folder="${f.idx}" d="${hullPath([W(fu0, fy0, f.s), W(fu1, fy0, f.s), W(fu1, fy1 + 0.1, f.s), W(fu0, fy1 + 0.1, f.s), W(fu0, fy1, f.s + 0.03), W(fu1, fy1, f.s - 0.03)])}"/>`;
    }
    o += dBox(D, cu0, uf, y0, y1 - 0.12, s1 - 0.04, s1, sc[2], `dsideR${D.i}`);
    o += dBox(D, uf - 0.05, uf, y0 - 0.02, y1, s0 - 0.05, s1 + 0.05, (kk) => kk === C.kU ? sc[0] : kk === 2 ? sc[1] : sc[2], `dfront${D.i}`, { wS: 2.2, wI: 1.2 });
    const kn = P(C.W(uf + 0.01, (y0 + y1) / 2, (s0 + s1) / 2));
    o += `<ellipse cx="${f1(kn[0] + MX)}" cy="${f1(kn[1] + MY)}" rx="5" ry="3.2" fill="${PAL.yellow}"/>` + inkCurve([[kn[0] - 5, kn[1]], [kn[0], kn[1] - 3], [kn[0] + 5, kn[1]], [kn[0], kn[1] + 3]], 1.1, `dkn${D.i}`, true);
    o += drawerLabel(D, uf);
  } else o += drawerLabel(D, C.front);
  D.g.innerHTML = o;
  if (D.hitG) {
    const W = C.W, ue = Math.max(uf, C.front + 0.02);
    const box = [W(C.front, y0, s0 - 0.05), W(C.front, y0, s1 + 0.05), W(C.front, y1, s1 + 0.05), W(C.front, y1, s0 - 0.05),
                 W(ue, y0, s0 - 0.05), W(ue, y0, s1 + 0.05), W(ue, y1, s1 + 0.05), W(ue, y1, s0 - 0.05)];
    // update the paths in place: replacing them mid-animation would swallow clicks
    const html = `<path data-drawer="${D.i}" d="${hullPath(box)}"/>` + hits;
    const tmp = document.createElementNS(SVGNS, 'g'); tmp.innerHTML = html;
    const fresh = [...tmp.children], old = [...D.hitG.children];
    if (old.length !== fresh.length) D.hitG.replaceChildren(...fresh);
    else fresh.forEach((p, i) => { if (old[i].getAttribute('d') !== p.getAttribute('d')) old[i].setAttribute('d', p.getAttribute('d')); });
  }
}
const CHAIR_ASIDE = [2.75, 0, 3.75];
let chairK = 0;
function tickDrawer(now, dt) {
  let any = false;
  // the chair sits right in front of the right cabinet: it scoots aside while one of those drawers is open
  const rightOpen = DRS.some(D => D.cab === 'R' && !D.plan.archive && D.out > 0.05 && (D.hold && now - D.hold < 500));
  const ownFetch = selected && selected.isFolder && selected.drawer.cab === 'R';
  if (busy && !ownFetch) chairK = 0;
  else {
    const want = rightOpen || ownFetch ? 1 : 0;
    if (Math.abs(want - chairK) > 0.002) {
      chairK += (want - chairK) * (reduceMotion ? 1 : Math.min(1, dt * 4));
      if (Math.abs(want - chairK) <= 0.002) chairK = want;
      const e = easeIO(chairK);
      chair.pos = lerp3(chair.home, CHAIR_ASIDE, e); drawChair(); any = true;
    }
  }
  for (const D of DRS) {
    const want = D.forced || (active && ((active.isDrawer && active.drawer === D) || (active.isFolder && active.drawer === D))) || (selected && selected.isFolder && selected.drawer === D);
    if (want) D.hold = now;
    const target = (want || now - D.hold < 500) ? 1 : 0;
    let changed = false;
    const rate = D.forced ? 2.2 : 6;
    if (Math.abs(target - D.out) > 0.002) { D.out += (target - D.out) * (reduceMotion ? 1 : Math.min(1, dt * rate)); changed = true; }
    else if (D.out !== target) { D.out = target; changed = true; }
    for (const f of D.folders) {
      if (Math.abs(f.target - f.out) > 0.002) { f.out += (f.target - f.out) * (reduceMotion ? 1 : Math.min(1, dt * 9)); changed = true; }
      else if (f.out !== f.target) { f.out = f.target; changed = true; }
    }
    if (changed) renderDrawer(D);
    if (changed || now - D.hold < 600) any = true;
  }
  return any;
}
async function openArchive(D) {
  if (busy) return;
  busy = true; card.classList.remove('on');
  const n = D.plan.entries.length;
  if (!reduceMotion) {
    const aside = [2.2, 0, 3.75];                                   // the chair rolls out of the drawer's way first
    await rollTo(aside);
    layers.drawerF.appendChild(D.g);                                // now nearer the viewer than the chair
    const L = Math.min(8, 2.2 + n * 0.1);                          // longer the more there is in it
    D.forced = true; D.out = Math.max(D.out, 0.5);
    await tween(1500 + L * 120, k => { D.out = Math.max(D.out, Math.min(1, k * 3)); D.long = L * easeIO(k); renderDrawer(D); });
    await wait(450);
  }
  location.href = 'reading.html';
}
addEventListener('pageshow', e => {                                 // coming back with the Back button: put everything away
  if (!e.persisted || !DRS.length) return;
  const D = DRS[5]; D.forced = false; D.long = 0; D.out = 0; layers.drawer.appendChild(D.g); renderDrawer(D);
  chair.pos = chair.home.slice(); drawChair(); busy = false; kick();
});

/* ---------- the cat ---------- */
const CAT_HOME = [2.15, 3.08, 0.9];
const cat = { g: null, hover: false, t: 0, blink: 0, pos: CAT_HOME.slice(), reach: 0, pawTo: null, riding: false };
function drawCat() {
  const base = cat.pos, a = P(base), S = FOC / depthOf(base) * 1.4;
  const Q = (x, y) => [a[0] + x * S, a[1] - y * S];
  const t = cat.t, sway = Math.sin(t * (cat.hover ? 4.2 : 1.3)) * (cat.hover ? 0.12 : 0.06);
  let o = '';
  // tail, behind then curling in front
  const tail = [Q(0.22, 0.06), Q(0.42, 0.03), Q(0.58, 0.12), Q(0.62 + sway * 0.5, 0.3), Q(0.55 + sway, 0.46 + Math.abs(sway) * 0.3)];
  const dense = smooth(tail, false).map((p, i, arr) => [p[0], p[1], 0.55 + 0.25 * Math.sin(Math.PI * i / arr.length)]);
  o += pathEl(outlineToPath(getStroke(dense, { size: 0.15 * S, thinning: 0.3, smoothing: 0.6, simulatePressure: false, last: true, end: { taper: 0.2 * S } })), INK);
  o += pathEl(outlineToPath(getStroke(dense.map(p => [p[0] + MX * 0.5, p[1] + MY * 0.5, p[2]]), { size: 0.105 * S, thinning: 0.3, smoothing: 0.6, simulatePressure: false, last: true, end: { taper: 0.16 * S } })), PAL.ginger);
  o += inkLine(Q(0.6, 0.25), Q(0.66, 0.24), 1, 'ts1') + inkLine(Q(0.6 + sway * 0.6, 0.36), Q(0.66 + sway * 0.6, 0.37), 1, 'ts2');
  // body
  const body = [Q(-0.27, 0), Q(-0.33, 0.2), Q(-0.27, 0.45), Q(-0.15, 0.6), Q(0.15, 0.6), Q(0.27, 0.45), Q(0.33, 0.2), Q(0.27, 0)];
  o += spotSmooth(body, PAL.ginger, 'cb');
  o += spotSmooth([Q(-0.12, 0.08), Q(-0.15, 0.3), Q(0, 0.5), Q(0.15, 0.3), Q(0.12, 0.08)], PAL.paper, 'chest');
  o += inkCurve(body, 2.3, 'cbl', false);
  o += inkLine(body[0], body[7], 1.4, 'cbase');
  // stripes on the flanks
  for (const [x1, y1, x2, y2, i] of [[-0.31, 0.3, -0.2, 0.28, 1], [-0.32, 0.18, -0.21, 0.15, 2], [0.31, 0.3, 0.2, 0.28, 3], [0.32, 0.18, 0.21, 0.15, 4]])
    o += inkLine(Q(x1, y1), Q(x2, y2), 2.2, 'str' + i, PAL.gingerD);
  // paws
  for (const x of (cat.reach > 0.01 ? [-0.09] : [-0.09, 0.09])) {
    const pw = [Q(x - 0.07, 0), Q(x - 0.07, 0.05), Q(x, 0.08), Q(x + 0.07, 0.05), Q(x + 0.07, 0)];
    o += spotSmooth(pw, PAL.paper, 'pw' + x) + inkCurve(pw, 1.5, 'pwl' + x);
  }
  // head
  const tilt = cat.hover ? 0.03 : 0;
  const H = (x, y) => Q(x + tilt * (y - 0.75) * 2, y);
  const head = [H(-0.21, 0.72), H(-0.19, 0.88), H(-0.21, 1.05), H(-0.06, 0.95), H(0.06, 0.95), H(0.21, 1.05), H(0.19, 0.88), H(0.21, 0.72), H(0.13, 0.58), H(0, 0.55), H(-0.13, 0.58)];
  o += spotSmooth(head, PAL.ginger, 'ch');
  o += spot([H(-0.17, 0.9), H(-0.18, 0.99), H(-0.09, 0.93)], PAL.pink, 'e1') + spot([H(0.17, 0.9), H(0.18, 0.99), H(0.09, 0.93)], PAL.pink, 'e2');
  o += inkCurve(head, 2.3, 'chl', true);
  o += inkLine(H(-0.04, 0.97), H(-0.03, 0.89), 1.6, 'hs1', PAL.gingerD) + inkLine(H(0.04, 0.97), H(0.03, 0.89), 1.6, 'hs2', PAL.gingerD) + inkLine(H(0, 0.98), H(0, 0.9), 1.6, 'hs3', PAL.gingerD);
  // face
  const open = (cat.hover || cat.riding) && cat.blink <= 0;
  if (open) {
    for (const x of [-0.085, 0.085]) { const e = H(x, 0.76); o += `<ellipse cx="${f1(e[0])}" cy="${f1(e[1])}" rx="${f1(0.028 * S)}" ry="${f1(0.038 * S)}" fill="${INK}"/><circle cx="${f1(e[0] + 0.01 * S)}" cy="${f1(e[1] - 0.014 * S)}" r="${f1(0.009 * S)}" fill="#fff"/>`; }
  } else {
    for (const x of [-0.085, 0.085]) o += inkCurve([H(x - 0.045, 0.765), H(x, 0.745), H(x + 0.045, 0.765)], 1.5, 'ey' + x);
  }
  o += spot([H(-0.03, 0.7), H(0.03, 0.7), H(0, 0.675)], PAL.pink, 'ns') + inkLine(H(0, 0.675), H(0, 0.655), 1, 'nl');
  o += inkCurve([H(-0.035, 0.635), H(-0.015, 0.645), H(0, 0.655), H(0.015, 0.645), H(0.035, 0.635)], 1.1, 'mo');
  for (const [s, i] of [[-1, 0], [-1, 1], [1, 2], [1, 3]]) o += inkLine(H(s * 0.07, 0.67 - (i % 2) * 0.02), H(s * 0.3, 0.7 - (i % 2) * 0.07), 0.7, 'wh' + i);
  if (cat.hover) {   // a small "mrrp" in pencil
    const m = Q(0.34, 1.06);
    o += `<text x="${f1(m[0])}" y="${f1(m[1])}" font-family="Caveat, 'Patrick Hand', 'Comic Neue', cursive" font-size="${f1(0.13 * S)}" fill="${INK}" transform="rotate(-8 ${f1(m[0])} ${f1(m[1])})">mrrp</text>`;
  }
  if (cat.reach > 0.01 && cat.pawTo) {     // the reaching paw
    const sh = Q(0.16, 0.42), tx = cat.pawTo[0] - sh[0], ty = cat.pawTo[1] - sh[1], L = Math.hypot(tx, ty);
    const reach = Math.min(L, 0.62 * S) * cat.reach, ux = tx / (L || 1), uy = ty / (L || 1);
    const tip = [sh[0] + ux * reach, sh[1] + uy * reach], mid = [sh[0] + ux * reach * 0.5 - uy * 0.05 * S, sh[1] + uy * reach * 0.5 + ux * 0.05 * S];
    const arm = smooth([sh, mid, tip], false).map(p => [p[0], p[1], 0.6]);
    o += pathEl(outlineToPath(getStroke(arm, { size: 0.13 * S, thinning: 0.2, simulatePressure: false, last: true })), INK);
    o += pathEl(outlineToPath(getStroke(arm.map(p => [p[0] + MX * 0.4, p[1] + MY * 0.4, 0.6]), { size: 0.09 * S, thinning: 0.2, simulatePressure: false, last: true })), PAL.ginger);
    o += `<circle cx="${f1(tip[0] + MX * 0.5)}" cy="${f1(tip[1] + MY * 0.5)}" r="${f1(0.055 * S)}" fill="${PAL.paper}"/>` + inkCurve([[tip[0] - 0.055 * S, tip[1]], [tip[0], tip[1] - 0.055 * S], [tip[0] + 0.055 * S, tip[1]], [tip[0], tip[1] + 0.055 * S]], 1.4, 'paw', true);
  }
  cat.g.innerHTML = o;
  cat.hull = [Q(-0.36, -0.02), Q(0.7, -0.02), Q(0.7, 1.1), Q(-0.36, 1.1)];
  if (cat.hit) cat.hit.setAttribute('d', 'M' + cat.hull.map(p => f1(p[0]) + ',' + f1(p[1])).join('L') + 'Z');
}


/* ---------- the rolling chair ---------- */
const SEAT_Y = 1.9, LEATHER = '#a8703f';
const chair = { g: null, home: [3.35, 0, 3.05], pos: [3.35, 0, 3.05], rot: 0.4 };
function drawChair() {
  const c = chair.pos, fw = norm([CAM[0] - c[0], 0, CAM[2] - c[2]]), sd = [-fw[2], 0, fw[0]];
  let o = '';
  const hub = add(c, [0, 0.3, 0]), ph = P(hub);
  const legs = [];
  for (let i = 0; i < 5; i++) { const a = chair.rot + i * 1.2566; legs.push({ i, e: add(c, [Math.cos(a) * 0.6, 0.14, Math.sin(a) * 0.6]) }); }
  legs.sort((a, b) => depthOf(b.e) - depthOf(a.e));
  const castor = (e) => { const p = P(add(e, [0, -0.07, 0])), k = FOC / depthOf(e); return `<ellipse cx="${f1(p[0])}" cy="${f1(p[1])}" rx="${f1(0.085 * k)}" ry="${f1(0.07 * k)}" fill="${INK}"/><circle cx="${f1(p[0] - 0.02 * k)}" cy="${f1(p[1] - 0.02 * k)}" r="${f1(0.022 * k)}" fill="#8a8c8e"/>`; };
  const far = legs.filter(l => depthOf(l.e) > depthOf(hub)), near = legs.filter(l => depthOf(l.e) <= depthOf(hub));
  for (const { e, i } of far) o += castor(e) + inkLine(ph, P(e), 4.2, 'cl' + i);
  const pt = P(add(c, [0, SEAT_Y - 0.1, 0]));
  o += inkLine(ph, pt, 6.5, 'col') + inkLine([ph[0] + 1.5, ph[1] - 4], [pt[0] + 1.5, pt[1] + 6], 1, 'colh', '#8a8c8e');
  for (const { e, i } of near) o += castor(e) + inkLine(ph, P(e), 4.2, 'cl' + i);
  // backrest on the far side, then the seat
  const strut = add(c, mul(fw, -0.38));
  o += inkLine(P(add(strut, [0, SEAT_Y - 0.05, 0])), P(add(strut, [0, SEAT_Y + 0.45, 0])), 4, 'strut');
  const back = { c: add(strut, [0, SEAT_Y + 0.85, 0]), e: [sd, fw, UP], h: [0.42, 0.07, 0.42] };
  back.color = (k) => k === 1 ? LEATHER : k === 2 ? mix(LEATHER, '#ffffff', 0.2) : mix(LEATHER, '#000000', 0.25);
  back.detail = (vis, b) => vis['11'] ? inkLine(facePt(b, 1, 1, 0.55, -0.7), facePt(b, 1, 1, 0.55, 0.7), 0.9, 'bk1') + inkLine(facePt(b, 1, 1, -0.55, -0.7), facePt(b, 1, 1, -0.55, 0.7), 0.9, 'bk2') : '';
  o += renderBox(back, 'back', { wS: 2.3 });
  const seat = { c: add(c, [0, SEAT_Y - 0.04, 0]), e: [sd, fw, UP], h: [0.47, 0.45, 0.08] };
  seat.color = (k) => k === 2 ? mix(LEATHER, '#ffffff', 0.18) : k === 1 ? LEATHER : mix(LEATHER, '#000000', 0.25);
  o += renderBox(seat, 'seat', { wS: 2.3 });
  chair.g.innerHTML = o;
}

/* ---------- rendering + interaction ---------- */
function renderItem(it) {
  if (it.kind === 'static') return;
  const k = it.out;
  const c = add(add(it.rest, mul(it.dir, it.dist * k)), mul(UP, it.lift * Math.min(k, 1)));
  const b = Object.assign({}, it.box, { c });
  b.ghost = false;
  if (showGrowth && !it.entry && (it.kind === 'book' || it.kind === 'decor')) { const cf = it.box.color; b.color = (k, s) => { const c = cf(k, s); return c ? grey(c) : c; }; b.detail = null; }
  let o = '';
  if (k > 0.01) {   // the slot left behind goes dark
    const C3 = boxCorners(it.box);
    const foot = [0, 1, 3, 2].map(i => P(C3[i]));
    o += `<path d="M${foot.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z" fill="#2a2d31" opacity="${(0.32 * Math.min(k, 1)).toFixed(2)}"/>`;
  }
  o += renderBox(b, it.key, (showGrowth && !it.entry && it.kind !== 'paper') ? { ink: '#8d8f93', wS: 1.7, wI: 1.0 } : { wS: it.kind === 'paper' ? 1.4 : 2.1, wI: it.kind === 'paper' ? 0.8 : 1.15 });
  it.g.innerHTML = o;
}
function hull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/* Painter's order. Every item keeps its home place in its wall's sorted list.
   An item that is out of the shelf is drawn after its row-mates but still before
   the next side panel, so it never ends up painted outside the bookcase, and it
   returns to its home place once it is back. */
const sorted = {};
function sortLayer(name, key) {
  const list = items.filter(it => it.layer === name);
  list.forEach(it => it.sortD = key(it));
  sorted[name] = list.sort((a, b) => a.sortD - b.sortD);
  resortLayer(name);
}
function resortLayer(name) {
  const L = layers[name], list = sorted[name];
  if (!list) return;
  for (const it of list) L.appendChild(it.g);
  for (const it of list) {
    if (it.kind === 'static' || (it.out < 0.001 && it.target === 0)) continue;
    const panelAfter = list.find(o => o.kind === 'static' && o.sortD > it.sortD);
    if (panelAfter) L.insertBefore(it.g, panelAfter.g); else L.appendChild(it.g);
  }
}

const card = document.getElementById('card');
let active = null, raf = 0, selected = null, busy = false, activeSince = 0;
function entryHTML(it) {
  const e = it.entry;
  if (it === cat) return window.CAT3D_ON ? `<div class="k">Resident${window.Cat3D && window.Cat3D.state === 'sleep' && !window.Cat3D.busy ? ' · asleep' : ''}</div><div class="t">Margin</div><div class="b">Tap her for a stretch. Click any book and she'll fetch it.</div>` : `<div class="k">Resident</div><div class="t">The cat</div><div class="b">Not a book. Click any book and she'll fetch it.</div>`;
  if (it.isDrawer) {
    const D = it.drawer, n = D.plan.entries.length, np = `${n} paper${n === 1 ? '' : 's'}`;
    if (D.plan.archive) return `<div class="k">Archive</div><div class="t">The archive</div><div class="b">${n ? `${np}, the oldest ones.` : 'Nothing in here yet.'} Click to open the reading log.</div>`;
    if (D.plan.current) return `<div class="k">Papers · this month</div><div class="t">This month's drawer</div><div class="b">${n ? `${np}: teal for reading, yellow for up next, green for finished.` : 'Empty for now.'}</div>`;
    if (!n) return `<div class="k">Papers</div><div class="t">An empty drawer</div><div class="b">Fills up as papers are finished.</div>`;
    return `<div class="k">Papers · finished</div><div class="t">${esc(D.plan.title)}</div><div class="b">${np}.</div>`;
  }
  if (e) return `<div class="k">${esc(e.statusLabel)}</div><div class="t">${esc(e.title)}</div><div class="b">${esc(e.by)}${e.year ? ' · ' + esc(e.year) : ''}</div>${e.note ? `<div class="n">${esc(e.note)}</div>` : ''}`;
  if (it.label) return `<div class="k">On the shelf</div><div class="t">${it.label}</div>`;
  return `<div class="k">Unclaimed spot</div><div class="t">A future read</div><div class="b">Fills in as the library grows.</div>`;
}
function showCard(it, evt) { card.innerHTML = entryHTML(it); card.classList.add('on'); placeCard(evt); }
function placeCard(evt) {
  const wrap = document.getElementById('wrap').getBoundingClientRect();
  let x = evt.clientX - wrap.left + 18, y = evt.clientY - wrap.top + 18;
  const cw = card.offsetWidth, ch = card.offsetHeight;
  if (x + cw > wrap.width - 8) x = evt.clientX - wrap.left - cw - 18;
  if (y + ch > wrap.height - 8) y = evt.clientY - wrap.top - ch - 18;
  card.style.transform = `translate(${x}px, ${y}px)`;
}
function setActive(it, evt) {
  if (active === it) return;
  if (active && active !== cat && active !== selected) active.target = 0;
  if (active === cat) cat.hover = false;
  active = it; activeSince = performance.now();
  if (!it) { card.classList.remove('on'); kick(); return; }
  if (it === cat) { cat.hover = !busy && !cat.riding; cat.blink = 0; }
  else { it.target = Math.max(it.target, 1); resortLayer(it.layer); }
  if (!document.body.classList.contains('reading')) showCard(it, evt);
  kick();
}
function kick() { if (!raf) raf = requestAnimationFrame(tick); }
let lastT = performance.now();
function tick(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  let moving = false;
  const settled = new Set();
  for (const it of items) {
    if (it.kind === 'static') continue;
    if (Math.abs(it.target - it.out) > 0.002) {
      it.out += (it.target - it.out) * (reduceMotion ? 1 : Math.min(1, dt * 11));
      renderItem(it); moving = true;
    } else if (it.out !== it.target) { it.out = it.target; renderItem(it); if (it.target === 0) settled.add(it.layer); }
  }
  settled.forEach(resortLayer);
  if (tickDrawer(now, dt)) moving = true;
  if (fx.bursts.length || fx.dirty) { drawFx(now); moving = true; }
  if (!reduceMotion && !window.CAT3D_ON) {
    cat.t += dt;
    if (cat.hover) { cat.blink -= dt; if (cat.blink < -2.6) cat.blink = 0.14; }
    drawCat(); moving = true;
  }
  if (moving) raf = requestAnimationFrame(tick);
}

/* ---------- the fetch: cat hops on the chair, rolls over, taps the book ---------- */
const fx = { bursts: [], dirty: false };
function drawFx(now) {
  let o = '';
  fx.bursts = fx.bursts.filter(b => now - b.t0 < 650);
  for (const b of fx.bursts) {
    const k = (now - b.t0) / 650, r = rng(b.seed);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * 6.283 + (r() - 0.5) * 0.5, len = 16 + r() * 22, r0 = 10 + k * 24, r1 = r0 + len * (1 - k * 0.6);
      const col = i % 3 === 0 ? PAL.red : INK;
      o += `<g opacity="${(1 - k).toFixed(2)}">` + inkLine([b.p[0] + Math.cos(a) * r0, b.p[1] + Math.sin(a) * r0], [b.p[0] + Math.cos(a) * r1, b.p[1] + Math.sin(a) * r1], 2.2, 'bu' + i + b.seed, col) + '</g>';
    }
  }
  fx.dirty = fx.bursts.length > 0;
  layers.fx.innerHTML = o;
}
const ease = k => 1 - Math.pow(1 - k, 3), easeIO = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const wait = ms => new Promise(r => setTimeout(r, ms));
function tween(ms, f) {
  return new Promise(res => {
    const t0 = performance.now();
    const st = now => { const k = Math.min(1, (now - t0) / ms); f(k); if (k < 1) requestAnimationFrame(st); else res(); };
    requestAnimationFrame(st);
  });
}
function floorSpotFor(it) {
  if (!it.layer.startsWith('wall')) return chair.home.slice();
  const W = WALLS[it.layer === 'wallA' ? 'A' : 'B'];
  const s = dot(it.rest, W.along);
  const sc = Math.max(2.0, Math.min(5.9, s));
  return W.at(sc, 0, sc < 4.15 ? 2.25 : 1.8);
}
function bookPoint(it) {
  const k = it.out, c = add(add(it.rest, mul(it.dir, it.dist * k)), mul(UP, it.lift * Math.min(k, 1)));
  return P(add(c, mul(it.dir, it.touchOff != null ? it.touchOff : it.box.h[1])));
}
const seatPos = () => add(chair.pos, [0, SEAT_Y + 0.04, 0]);
async function rollTo(dest, onFrame) {
  const start = chair.pos.slice(), r0 = chair.rot, d = Math.hypot(dest[0] - start[0], dest[2] - start[2]);
  if (d < 0.05) return;
  await tween(Math.max(700, d * 620), k => { const e = easeIO(k); chair.pos = lerp3(start, dest, e); chair.rot = r0 + d * e * 1.6; if (cat.riding) cat.pos = seatPos(); drawChair(); if (onFrame) onFrame(k); });
}
function tapBook(it) {
  fx.bursts.push({ p: bookPoint(it), t0: performance.now(), seed: hs(it.key) }); kick();
  it.target = 1.35; kick(); setTimeout(() => { it.target = 1; kick(); }, 130);
}
async function hop(to) {
  const from = cat.pos.slice();
  await tween(460, k => { const e = ease(k), p = lerp3(from, to(), e); p[1] += Math.sin(Math.PI * k) * 0.9; cat.pos = p; });
}
async function fetchBook(it) {
  if (busy || selected) return;
  busy = true; selected = it; it.target = 1; resortLayer(it.layer); kick();
  card.classList.remove('on');
  if (window.CAT3D_ON && !reduceMotion) { await window.Cat3D.fetch(it); await wait(220); }
  else if (!reduceMotion) {
    cat.hover = false;
    await hop(seatPos); cat.riding = true;
    await rollTo(floorSpotFor(it));
    cat.pawTo = bookPoint(it);
    await tween(240, k => { cat.reach = ease(k); cat.pawTo = bookPoint(it); });
    fx.bursts.push({ p: bookPoint(it), t0: performance.now(), seed: hs(it.key) }); kick();
    it.target = 1.35; kick(); await wait(130); it.target = 1; kick();
    await wait(260);
  }
  openPage(it);
  busy = false;
}
async function putBack() {
  const it = selected; if (!it || busy) return;
  busy = true; selected = null;
  if (it !== active) it.target = 0;
  kick();
  if (window.CAT3D_ON && !reduceMotion) { await window.Cat3D.putBack(it); busy = false; return; }
  if (!reduceMotion) {
    await tween(200, k => { cat.reach = 1 - k; });
    cat.reach = 0; cat.pawTo = null;
    await rollTo(chair.home);
    cat.riding = false;
    await hop(() => CAT_HOME.slice());
  }
  cat.pos = CAT_HOME.slice(); drawCat(); busy = false;
}

/* ---------- the book page ---------- */
const page = document.getElementById('page');
function openPage(it) {
  const e = it.entry;
  const p = bookPoint(it), sv = document.getElementById('svg').getBoundingClientRect();
  page.querySelector('.sheet').style.transformOrigin = `${(sv.left + p[0] / VW * sv.width).toFixed(0)}px ${(sv.top + p[1] / VH * sv.height).toFixed(0)}px`;
  let h;
  if (e) {
    const md = txt => (window.marked && window.DOMPurify) ? DOMPurify.sanitize(marked.parse(String(txt)), { FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] }) : `<p>${esc(txt)}</p>`;
    const links = [];
    if (THOUGHTS && SETTINGS.pages.mindmap !== false) THOUGHTS.nodes.filter(n => n.book === e.id).forEach(n => {
      (THOUGHTS.links || []).forEach(l => { const o = l.from === n.id ? l.to : l.to === n.id ? l.from : null; const on = o && THOUGHTS.nodes.find(x => x.id === o);
        if (on && on.title) links.push(`<a href="thoughts.html#${encodeURIComponent(on.id)}">${esc(on.title)}</a>`); });
    });
    if (WRITING && SETTINGS.pages.writing !== false) WRITING.posts.filter(p => !p.draft && (p.books || []).includes(e.id))
      .forEach(p => links.push(`<a href="writing.html#${encodeURIComponent(p.slug)}">✎ ${esc(p.title)}</a>`));
    h = `<div class="k">${esc(e.statusLabel)}</div><h2>${esc(e.title)}</h2><div class="by">${esc(e.by)}${e.year ? ' · ' + esc(e.year) : ''}</div>
    ${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}
    ${e.notes ? `<h3>Notes</h3><div class="md">${md(e.notes)}</div>` : ''}
    ${/^https:\/\//.test(e.link || '') ? `<p class="ph"><a href="${esc(e.link)}" target="_blank" rel="noopener">Find it ↗</a></p>` : ''}
    ${links.length ? `<h3>Connects to</h3><div class="chips">${links.join('')}</div>` : ''}`;
  }
  else if (it.label) h = `<div class="k">On the shelf</div><h2>${it.label}</h2><p class="ph">Stray notes and half-thoughts that haven't become anything yet.</p>`;
  else h = `<div class="k">Unclaimed spot</div><h2>A future read</h2><p class="ph">This spot fills in when a book is shelved here.</p>`;
  page.querySelector('.body').innerHTML = h;
  page.querySelector('.spine').style.background = it.box.base || PAL.cream;
  page.classList.add('open'); document.body.classList.add('reading');
  page.querySelector('.close').focus({ preventScroll: true });
}
function closePage() {
  if (!page.classList.contains('open')) return;
  page.classList.remove('open'); document.body.classList.remove('reading');
  putBack();
}
page.addEventListener('click', e => { if (e.target === page || e.target.closest('.close')) closePage(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closePage(); });

function buildHits() {
  const H = layers.hit; let o = '';
  const all = items.filter(it => it.kind !== 'static');
  const ord = ['wallB', 'wallA', 'deskItems'];
  all.sort((a, b) => ord.indexOf(a.layer) - ord.indexOf(b.layer) || a.sortD - b.sortD);
  all.forEach(it => {
    const hp = hull(boxCorners(it.box).map(P));
    o += `<path data-i="${items.indexOf(it)}" d="M${hp.map(p => f1(p[0]) + ',' + f1(p[1])).join('L')}Z"/>`;
  });
  o += `<g id="hitDrawer"></g><path data-cat="1" d=""/>`;
  H.innerHTML = o;
  cat.hit = H.querySelector('[data-cat]');
  const HD = H.querySelector('#hitDrawer');
  DRS.forEach(D => { D.hitG = document.createElementNS(SVGNS, 'g'); HD.appendChild(D.hitG); renderDrawer(D); });
  if (!window.CAT3D_ON) drawCat();
  const pick = (target) => target.dataset.cat ? cat : target.dataset.folder !== undefined ? DRS[+target.dataset.drawer].folders[+target.dataset.folder] : target.dataset.drawer !== undefined ? DRS[+target.dataset.drawer].item : (target.dataset.i !== undefined ? items[+target.dataset.i] : null);
  H.addEventListener('pointerover', e => { const it = pick(e.target); if (it) setActive(it, e); });
  H.addEventListener('pointermove', e => { if (active) placeCard(e); });
  H.addEventListener('pointerleave', () => setActive(null));
  H.addEventListener('click', e => {
    const it = pick(e.target); if (!it) return;
    if (it === cat) { if (window.CAT3D_ON && window.Cat3D) window.Cat3D.poke(); return; }
    if (e.pointerType === 'touch' && performance.now() - activeSince < 350) return;  // first tap = hover
    if (it.isDrawer) { if (it.drawer.plan.archive) openArchive(it.drawer); return; }
    fetchBook(it);
  });
  document.getElementById('svg').addEventListener('pointerdown', e => { if (!e.target.closest('#hit')) setActive(null); });
}

function init() {
  const svg = document.getElementById('svg');
  svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
  for (const n of ['bg', 'wallB', 'wallA', 'desk', 'deskStatic', 'drawer', 'deskItems', 'chairL', 'drawerF', 'catL', 'fx', 'hit']) {
    const g = document.createElementNS(SVGNS, 'g'); g.id = n === 'hit' ? 'hit' : 'L' + n; svg.appendChild(g); layers[n] = g;
  }
  layers.bg.innerHTML = buildRoom();
  buildWall('B'); buildWall('A');
  buildDesk(); buildDeskItems(); buildDrawer();
  chair.g = document.createElementNS(SVGNS, 'g'); layers.chairL.appendChild(chair.g); drawChair();
  cat.g = document.createElementNS(SVGNS, 'g'); layers.catL.appendChild(cat.g);
  const shelfBooks = items.filter(it => it.kind === 'book' && it.layer.startsWith('wall'));
  const shelfEntries = ENTRIES.filter(e => e.where === 'shelf');
  const r = rng(5);
  shelfEntries.slice(0, shelfBooks.length).forEach(e => { let i = hs(e.id || e.title) % shelfBooks.length; while (shelfBooks[i].entry) i = (i + 1) % shelfBooks.length; shelfBooks[i].entry = e; });
  sortLayer('wallA', it => it.sort);
  sortLayer('wallB', it => it.sort);
  sortLayer('deskItems', it => it.sort);
  items.forEach(renderItem);
  buildHits();
  document.getElementById('count').textContent = `${shelfBooks.length + 3} spots · ${ENTRIES.length} claimed`;
  window.NOOK = {
    P, CAM, TGT, FOC, CX, CY, VW, VH, SEAT_Y, chair, items, rollTo, floorSpotFor, bookPoint, WALLS, dot, tapBook, kick,
    setCatHull(pts) { cat.hull = pts; if (cat.hit) cat.hit.setAttribute('d', 'M' + pts.map(p => f1(p[0]) + ',' + f1(p[1])).join('L') + 'Z'); },
    nearestShelfTop(it, y) {
      const s = dot(it.rest, WALLS[it.layer === 'wallA' ? 'A' : 'B'].along);
      const tops = (s >= 4.2 ? [0.15, 1.45, 2.8, 4.15, 5.45, 6.75] : [4.15, 5.45, 6.75]).map(v => v + 0.06);
      return tops.reduce((a, b) => Math.abs(b - y) < Math.abs(a - y) ? b : a);
    },
    onCat3DReady() { cat.g.innerHTML = ''; }
  };
  dispatchEvent(new Event('nook-ready'));
  document.getElementById('growth').addEventListener('change', e => { showGrowth = e.target.checked; items.forEach(renderItem); });
  kick();
}
Promise.all([window.loadContent(), window.siteSettings || Promise.resolve({ pages: {} })])
  .then(([C, st]) => { ENTRIES = toEntries(C.library.items || []); THOUGHTS = C.thoughts; WRITING = C.writing; SETTINGS = st || { pages: {} }; SETTINGS.pages = SETTINGS.pages || {}; init(); });

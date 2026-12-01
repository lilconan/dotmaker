// The big view of one result: before/after split, zoom and pan, grid, dot-by-dot paint / pick / erase with undo,
// the dot size level and colour count for this picture alone, and the check for stray dots and near-twin colours.
import { L, onLang } from './i18n.js';
import { $, cellRect, cellsOf, toCanvas } from './util.js';

let it = null, api = null;
const ed = {
  tool: 'paint', compare: true, grid: false, check: false, split: 0.5,
  scale: 1, ox: 0, oy: 0, X: null, Y: null, srcCanvas: null, cells: null,
  specks: [], pairs: [], hover: null, space: false,
};
const cv = $('cv'), ctx = cv.getContext('2d');

// ---------- geometry ----------

function edges() {
  const r = it.res, X = new Float64Array(r.width + 1), Y = new Float64Array(r.height + 1);
  for (let i = 0; i < r.width; i++) { const q = cellRect(it, i, 0); X[i] = q[0]; X[i + 1] = q[2]; }
  for (let j = 0; j < r.height; j++) { const q = cellRect(it, 0, j); Y[j] = q[1]; Y[j + 1] = q[3]; }
  ed.X = X; ed.Y = Y;
}
const find = (A, v) => { let lo = 0, hi = A.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (A[m] <= v) lo = m; else hi = m - 1; } return lo; };
const toSrc = (sx, sy) => [(sx - ed.ox) / ed.scale, (sy - ed.oy) / ed.scale];
function cellAt(sx, sy) {
  const [x, y] = toSrc(sx, sy), X = ed.X, Y = ed.Y;
  if (x < X[0] || y < Y[0] || x >= X[X.length - 1] || y >= Y[Y.length - 1]) return -1;
  return find(Y, y) * it.res.width + find(X, x);
}

function fitView() {
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  const w = it.src.w, h = it.src.h;
  ed.scale = Math.min(cv.width / w, cv.height / h) * 0.94;
  ed.ox = (cv.width - w * ed.scale) / 2; ed.oy = (cv.height - h * ed.scale) / 2;
}

// ---------- drawing ----------

function draw() {
  if (!it) return;
  const W = cv.width, H = cv.height, dpr = devicePixelRatio || 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  // checkerboard under transparent dots
  const t = 12 * dpr;
  ctx.fillStyle = '#0d1714'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#13201c';
  for (let y = 0; y < H; y += t) for (let x = (y / t) % 2 ? t : 0; x < W; x += t * 2) ctx.fillRect(x, y, t, t);

  const splitX = ed.compare ? Math.round(W * ed.split) : 0;
  if (ed.compare) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, splitX, H); ctx.clip();
    ctx.imageSmoothingEnabled = ed.scale < 1;
    ctx.drawImage(ed.srcCanvas, ed.ox, ed.oy, it.src.w * ed.scale, it.src.h * ed.scale);
    ctx.restore();
  }
  ctx.save();
  ctx.beginPath(); ctx.rect(splitX, 0, W - splitX, H); ctx.clip();
  const X = ed.X, Y = ed.Y, c = ed.cells, w = it.res.width;
  const [sx0, sy0] = toSrc(splitX, 0), [sx1, sy1] = toSrc(W, H);
  const i0 = find(X, Math.max(X[0], sx0)), i1 = find(X, Math.min(X[X.length - 1] - 1e-6, sx1));
  const j0 = find(Y, Math.max(Y[0], sy0)), j1 = find(Y, Math.min(Y[Y.length - 1] - 1e-6, sy1));
  const px = v => ed.ox + v * ed.scale, py = v => ed.oy + v * ed.scale;
  for (let j = j0; j <= j1; j++) {
    const y0 = Math.floor(py(Y[j])), y1 = Math.floor(py(Y[j + 1]));
    for (let i = i0; i <= i1; i++) {
      const q = (j * w + i) * 4;
      if (!c[q + 3]) continue;
      const x0 = Math.floor(px(X[i])), x1 = Math.floor(px(X[i + 1]));
      ctx.fillStyle = `rgb(${c[q]},${c[q + 1]},${c[q + 2]})`;
      ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    }
  }
  // grid lines, once dots are big enough on screen
  if (ed.grid && (X[1] - X[0]) * ed.scale >= 5) {
    ctx.strokeStyle = 'rgba(159,245,200,.35)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = i0; i <= i1 + 1; i++) { const x = Math.floor(px(X[i])) + 0.5; ctx.moveTo(x, py(Y[j0])); ctx.lineTo(x, py(Y[j1 + 1])); }
    for (let j = j0; j <= j1 + 1; j++) { const y = Math.floor(py(Y[j])) + 0.5; ctx.moveTo(px(X[i0]), y); ctx.lineTo(px(X[i1 + 1]), y); }
    ctx.stroke();
  }
  // check marks: stray dots in red, the hovered near-twin pair in blue
  if (ed.check) {
    const mark = (idx, color) => {
      const i = idx % w, j = (idx - i) / w, x0 = px(X[i]), y0 = py(Y[j]);
      const m = Math.max(4 * dpr, (X[i + 1] - X[i]) * ed.scale);
      ctx.strokeStyle = color; ctx.lineWidth = 2 * dpr;
      ctx.strokeRect(x0 - 1, y0 - 1, m + 2, Math.max(4 * dpr, (Y[j + 1] - Y[j]) * ed.scale) + 2);
    };
    for (const [idx] of ed.specks) mark(idx, '#ff4d6d');
    if (ed.hover) {
      const [a, b] = ed.hover;
      for (let k = 0; k < c.length / 4; k++) if (c[k * 4 + 3] && (keyOf(c, k) === a || keyOf(c, k) === b)) mark(k, '#3ad7ff');
    }
  }
  ctx.restore();
  if (ed.compare) {
    ctx.fillStyle = '#9ff5c8';
    ctx.fillRect(splitX - dpr, 0, 2 * dpr, H);
    ctx.fillRect(splitX - 6 * dpr, H / 2 - 6 * dpr, 12 * dpr, 12 * dpr);
  }
  $('sideA').hidden = $('sideB').hidden = !ed.compare;
}

// ---------- check ----------

const keyOf = (c, k) => (c[k * 4] << 16) | (c[k * 4 + 1] << 8) | c[k * 4 + 2];
const rgbOf = key => [key >> 16, (key >> 8) & 255, key & 255];
const dist = (a, b) => { const A = rgbOf(a), B = rgbOf(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
const hex = key => '#' + key.toString(16).padStart(6, '0');

function runCheck() {
  const c = ed.cells, w = it.res.width, h = it.res.height;
  ed.specks = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    if (!c[k * 4 + 3]) continue;
    const me = keyOf(c, k), tally = new Map();
    let same = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (!c[n * 4 + 3]) continue;
      const v = keyOf(c, n);
      if (v === me) same++; else tally.set(v, (tally.get(v) || 0) + 1);
    }
    if (same) continue;
    let best = -1, bn = 0;
    for (const [v, n] of tally) if (n > bn) { bn = n; best = v; }
    // alone, mostly surrounded by one other colour, and clearly different from it
    if (bn >= 6 && dist(me, best) > 40) ed.specks.push([k, best]);
  }
  const count = new Map();
  for (let k = 0; k < w * h; k++) if (c[k * 4 + 3]) { const v = keyOf(c, k); count.set(v, (count.get(v) || 0) + 1); }
  const keys = [...count.keys()];
  ed.pairs = [];
  for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) {
    if (dist(keys[a], keys[b]) < 40) ed.pairs.push(count.get(keys[a]) >= count.get(keys[b]) ? [keys[a], keys[b]] : [keys[b], keys[a]]);
  }
  $('ckN1').textContent = L('nPlaces', ed.specks.length);
  $('ckN2').textContent = L('nPairs', ed.pairs.length);
  $('ckF1').disabled = !ed.specks.length;
  $('ckF2').disabled = !ed.pairs.length;
  const box = $('ckP');
  box.innerHTML = '';
  for (const [a, b] of ed.pairs.slice(0, 16)) {
    const s = document.createElement('span');
    s.className = 'pair';
    for (const v of [a, b]) { const i = document.createElement('i'); i.style.background = hex(v); s.append(i); }
    s.onpointerenter = () => { ed.hover = [a, b]; draw(); };
    s.onpointerleave = () => { ed.hover = null; draw(); };
    box.append(s);
  }
}

// ---------- editing ----------

let stroke = null;
function setCell(k, rgba) {
  if (k < 0) return;
  const c = ed.cells, cur = [c[k * 4], c[k * 4 + 1], c[k * 4 + 2], c[k * 4 + 3]];
  if (cur.every((v, i) => v === rgba[i]) || (!rgba[3] && !cur[3])) return;
  if (stroke && !stroke.has(k)) stroke.set(k, it.edits.has(k) ? it.edits.get(k) : null);
  it.edits.set(k, rgba);
  c.set(rgba, k * 4);
}
function applyBatch(list) {
  stroke = new Map();
  for (const [k, rgba] of list) setCell(k, rgba);
  endStroke();
}
function endStroke() {
  if (stroke && stroke.size) it.undo.push([...stroke]);
  stroke = null;
  $('undo').disabled = !it.undo.length;
  if (ed.check) runCheck();
  draw();
}
function undo() {
  const last = it.undo.pop();
  if (!last) return;
  for (const [k, prev] of last) { if (prev) it.edits.set(k, prev); else it.edits.delete(k); }
  ed.cells = cellsOf(it);
  $('undo').disabled = !it.undo.length;
  if (ed.check) runCheck();
  draw();
}
const colorRgba = () => { const v = $('color').value; return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16), 255]; };

function useTool(k) {
  if (k < 0) return;
  if (ed.tool === 'pick') {
    const c = ed.cells;
    if (c[k * 4 + 3]) $('color').value = hex(keyOf(c, k));
    return;
  }
  setCell(k, ed.tool === 'erase' ? [0, 0, 0, 0] : colorRgba());
}

// ---------- pointer: paint, pan, drag the split ----------

let drag = null, lastCell = -1;
const pos = e => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; return [(e.clientX - r.left) * d, (e.clientY - r.top) * d]; };
cv.onpointerdown = e => {
  const [x, y] = pos(e);
  cv.setPointerCapture(e.pointerId);
  if (e.button === 1 || e.button === 2 || ed.space) { drag = { kind: 'pan', x, y, ox: ed.ox, oy: ed.oy }; cv.style.cursor = 'grabbing'; return; }
  if (ed.compare && Math.abs(x - cv.width * ed.split) < 10 * (devicePixelRatio || 1)) { drag = { kind: 'split' }; return; }
  if (e.button !== 0) return;
  drag = { kind: 'paint', x, y };
  stroke = new Map();
  lastCell = cellAt(x, y);
  useTool(lastCell);
  draw();
};
cv.onpointermove = e => {
  const [x, y] = pos(e);
  if (!drag) {
    cv.style.cursor = ed.space ? 'grab' : ed.compare && Math.abs(x - cv.width * ed.split) < 10 * (devicePixelRatio || 1) ? 'ew-resize' : 'crosshair';
    return;
  }
  if (drag.kind === 'pan') { ed.ox = drag.ox + x - drag.x; ed.oy = drag.oy + y - drag.y; draw(); }
  else if (drag.kind === 'split') { ed.split = Math.min(1, Math.max(0, x / cv.width)); draw(); }
  else if (drag.kind === 'paint' && ed.tool !== 'pick') {
    // a fast stroke jumps several dots between events: fill in every dot along the way
    const n = Math.ceil(Math.hypot(x - drag.x, y - drag.y) / Math.max(1, (ed.X[1] - ed.X[0]) * ed.scale * 0.4));
    let changed = false;
    for (let s = 1; s <= n; s++) {
      const k = cellAt(drag.x + (x - drag.x) * s / n, drag.y + (y - drag.y) * s / n);
      if (k !== lastCell) { useTool(k); lastCell = k; changed = true; }
    }
    drag.x = x; drag.y = y;
    if (changed) draw();
  }
};
cv.onpointerup = cv.onpointercancel = () => {
  if (drag && drag.kind === 'paint') endStroke();
  drag = null;
  cv.style.cursor = ed.space ? 'grab' : 'crosshair';
};
cv.oncontextmenu = e => e.preventDefault();
cv.onwheel = e => {
  e.preventDefault();
  const [x, y] = pos(e), k = Math.exp(-e.deltaY * 0.0015);
  const s = Math.min(80, Math.max(0.05, ed.scale * k)), f = s / ed.scale;
  ed.ox = x - (x - ed.ox) * f; ed.oy = y - (y - ed.oy) * f; ed.scale = s;
  draw();
};

addEventListener('keydown', e => {
  if (!it) return;
  if (e.key === 'Escape') close();
  else if (e.code === 'Space' && e.target.tagName !== 'INPUT') { ed.space = true; cv.style.cursor = 'grab'; e.preventDefault(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { undo(); e.preventDefault(); }
});
addEventListener('keyup', e => { if (e.code === 'Space') { ed.space = false; cv.style.cursor = 'crosshair'; } });
// the stage changes size (window resized, check bar shown): keep the same picture point in the middle
new ResizeObserver(() => {
  if (!it) return;
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1, W = Math.round(r.width * d), H = Math.round(r.height * d);
  if (!W || !H || (W === cv.width && H === cv.height)) return;
  ed.ox += (W - cv.width) / 2; ed.oy += (H - cv.height) / 2;
  cv.width = W; cv.height = H;
  draw();
}).observe(cv);

// ---------- the toolbar ----------

function syncBar() {
  $('cmp').classList.toggle('on', ed.compare);
  $('grid').classList.toggle('on', ed.grid);
  $('chkB').classList.toggle('on', ed.check);
  $('chk').hidden = !ed.check;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === ed.tool));
  const lv = it.opts.px != null ? null : it.opts.level || 'mid';
  document.querySelectorAll('[data-lv]').forEach(b => b.classList.toggle('on', b.dataset.lv === lv));
  $('mkc').value = String(it.opts.k ?? it.tool.k);
  $('undo').disabled = !it.undo.length;
}

$('cmp').onclick = () => { ed.compare = !ed.compare; syncBar(); draw(); };
$('grid').onclick = () => { ed.grid = !ed.grid; syncBar(); draw(); };
$('chkB').onclick = () => { ed.check = !ed.check; if (ed.check) runCheck(); syncBar(); draw(); };
document.querySelectorAll('[data-tool]').forEach(b => (b.onclick = () => { ed.tool = b.dataset.tool; syncBar(); }));
$('undo').onclick = undo;
$('ckF1').onclick = () => applyBatch(ed.specks.map(([k, v]) => [k, [...rgbOf(v), 255]]));
$('ckF2').onclick = () => {
  const into = new Map();
  for (const [major, minor] of ed.pairs) if (!into.has(minor) && !into.has(major)) into.set(minor, major);
  const c = ed.cells, list = [];
  for (let k = 0; k < c.length / 4; k++) if (c[k * 4 + 3] && into.has(keyOf(c, k))) list.push([k, [...rgbOf(into.get(keyOf(c, k))), 255]]);
  applyBatch(list);
};
// this picture alone: tidy again at another level or colour count (dot edits start over)
function redo(change) {
  Object.assign(it.opts, change);
  const mine = it;
  it.onDone = () => { if (it === mine && it.res) { ed.cells = cellsOf(it); edges(); if (ed.check) runCheck(); syncBar(); draw(); } };
  api.reprocess(it);
  syncBar();
}
document.querySelectorAll('[data-lv]').forEach(b => (b.onclick = () => redo({ level: b.dataset.lv, px: null })));
$('mkc').onchange = e => redo({ k: +e.target.value });
$('msave').onclick = () => api.save(it);
$('close').onclick = () => close();
$('modal').onclick = e => { if (e.target === $('modal')) close(); };

function close() {
  if (!it) return;
  $('modal').classList.remove('open');
  const done = it;
  it.onDone = null;
  it = null;
  api.redraw(done);
}

onLang(() => { if (it) { syncBar(); if (ed.check) runCheck(); } });

export function openEditor(item, a) {
  it = item; api = a;
  ed.srcCanvas = toCanvas(it.src.data, it.src.w, it.src.h);
  ed.cells = cellsOf(it);
  ed.check = false; ed.hover = null; ed.split = 0.5;
  edges();
  $('mname').textContent = it.file.name;
  $('modal').classList.add('open');
  syncBar();
  fitView();
  draw();
}

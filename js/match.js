// The third tool: a tidied character sprite + an AI background. The character's dot size on the background (how big it
// stands there) decides how finely the background is re-split, so both end up with the same dots.
import { L, onLang } from './i18n.js';
import { $, loadPixels, runEngine, enqueue, toCanvas, errText } from './util.js';
import { encodePng, scaled, download } from './save.js';
import { demoFiles, spritePixels } from './demo.js';

const F = { asset: null, bg: null, res: null, px: 0, pos: [0.5, 0.85], split: 0.5, t: 0 };
const cv = () => $('fcv');

// a tidied sprite is a few flat colours in square blocks: find the block size and shrink to one pixel per dot
function oneToOne(src) {
  const { data, w, h } = src, colours = new Set();
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) colours.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  if (colours.size > 256 || !colours.size) return null;
  const same = (a, b) => data[a + 3] === data[b + 3] && (!data[a + 3] || (data[a] === data[b] && data[a + 1] === data[b + 1] && data[a + 2] === data[b + 2]));
  let n = 1;
  for (let k = 32; k > 1; k--) {
    if (w % k || h % k) continue;
    let ok = true;
    for (let y = 0; y < h && ok; y++) for (let x = 0; x < w; x++) {
      if (!same((y * w + x) * 4, (Math.floor(y / k) * k * w + Math.floor(x / k) * k) * 4)) { ok = false; break; }
    }
    if (ok) { n = k; break; }
  }
  const W = w / n, H = h / n, out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.set(data.subarray((y * n * w + x * n) * 4, (y * n * w + x * n) * 4 + 4), (y * W + x) * 4);
  return { data: out, w: W, h: H, canvas: toCanvas(out, W, H) };
}

function setStatus(t) { $('fstatus').textContent = t || ''; }

async function setAsset(blob) {
  const a = oneToOne(await loadPixels(blob));
  if (!a) { setStatus(L('assetBad')); return; }
  F.asset = a;
  const d = $('fadrop');
  d.classList.add('has');
  d.querySelector('.thumb').replaceChildren(a.canvas);
  setStatus('');
  start();
}

async function setBg(blob, name) {
  const src = await loadPixels(blob);
  F.bg = { src, name: (name || 'background').replace(/\.[^.]+$/, ''), canvas: toCanvas(src.data, src.w, src.h), auto: null, fine: null };
  const d = $('fbdrop');
  d.classList.add('has');
  const thumb = toCanvas(src.data, src.w, src.h);
  d.querySelector('.thumb').replaceChildren(thumb);
  setStatus(L('converting'));
  // the background's own dots: the character starts at this size
  try {
    const r = await enqueue(() => runEngine(src, { level: 'mid' }));
    F.bg.auto = r.autoStep; F.bg.fine = r.fineStep;
  } catch { F.bg.auto = F.bg.fine = Math.max(2, Math.round(Math.min(src.w, src.h) / 120)); }
  F.px = Math.max(1, Math.round(F.bg.auto * 2) / 2);
  setStatus('');
  start();
}

function start() {
  if (!F.asset || !F.bg) return;
  if (!F.px) F.px = Math.max(1, Math.round(F.bg.auto * 2) / 2);
  $('fstage').hidden = false;
  $('fctl').hidden = false;
  fit();
  convert();
}

let timer = 0;
function convert() {
  $('fpv').textContent = F.px.toFixed(1) + 'px';
  draw();
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const t = ++F.t, px = F.px;
    $('fsave').disabled = true;
    if (F.bg.fine && px < F.bg.fine * 0.9) { F.res = null; setStatus(L('tooFine')); draw(); return; }
    setStatus(L('converting'));
    try {
      const r = await enqueue(() => runEngine(F.bg.src, { px }));
      if (t !== F.t) return;
      const full = scaled(r.data, r.width, r.height, 0, (i, j) => [r.cols[i], r.rows[j], r.cols[i + 1], r.rows[j + 1]], F.bg.src.w, F.bg.src.h);
      F.res = { r, canvas: toCanvas(full.data, full.w, full.h) };
      setStatus(L('dragHint'));
      $('fsave').disabled = false;
    } catch (e) { if (t === F.t) { F.res = null; setStatus(errText(e)); } }
    draw();
  }, 250);
}

// ---------- the stage ----------

let view = { k: 1, ox: 0, oy: 0 };
function fit() {
  const c = cv(), r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d);
  const k = Math.min(c.width / F.bg.src.w, c.height / F.bg.src.h);
  view = { k, ox: (c.width - F.bg.src.w * k) / 2, oy: (c.height - F.bg.src.h * k) / 2 };
}
// the character's box on screen (its feet at pos)
function charBox() {
  const s = F.px * view.k, w = F.asset.w * s, h = F.asset.h * s;
  const x = view.ox + F.pos[0] * F.bg.src.w * view.k - w / 2, y = view.oy + F.pos[1] * F.bg.src.h * view.k - h;
  return [x, y, w, h];
}
function draw() {
  const c = cv(), x = c.getContext('2d');
  if (!F.asset || !F.bg) return;
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = '#0d1714'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingEnabled = false;
  const W = F.bg.src.w * view.k, H = F.bg.src.h * view.k, sx = Math.round(c.width * F.split);
  x.save(); x.beginPath(); x.rect(0, 0, sx, c.height); x.clip();
  x.imageSmoothingEnabled = view.k < 1;
  x.drawImage(F.bg.canvas, view.ox, view.oy, W, H);
  x.restore();
  x.save(); x.beginPath(); x.rect(sx, 0, c.width - sx, c.height); x.clip();
  x.imageSmoothingEnabled = false;
  x.drawImage(F.res ? F.res.canvas : F.bg.canvas, view.ox, view.oy, W, H);
  x.restore();
  const [bx, by, bw, bh] = charBox();
  x.imageSmoothingEnabled = false;
  x.drawImage(F.asset.canvas, bx, by, bw, bh);
  const d = devicePixelRatio || 1;
  x.fillStyle = '#9ff5c8';
  x.fillRect(sx - d, 0, 2 * d, c.height);
  x.fillRect(sx - 6 * d, c.height / 2 - 6 * d, 12 * d, 12 * d);
}

let drag = null;
function bindStage() {
  const c = cv();
  const pos = e => { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; return [(e.clientX - r.left) * d, (e.clientY - r.top) * d]; };
  c.onpointerdown = e => {
    if (!F.asset || !F.bg) return;
    const [x, y] = pos(e), [bx, by, bw, bh] = charBox();
    c.setPointerCapture(e.pointerId);
    if (x >= bx && x <= bx + bw && y >= by && y <= by + bh) drag = { kind: 'char', x, y, p: [...F.pos] };
    else drag = { kind: 'split' };
    c.onpointermove(e);
  };
  c.onpointermove = e => {
    if (!drag) return;
    const [x, y] = pos(e);
    if (drag.kind === 'split') F.split = Math.min(1, Math.max(0, x / c.width));
    else {
      F.pos = [drag.p[0] + (x - drag.x) / (F.bg.src.w * view.k), drag.p[1] + (y - drag.y) / (F.bg.src.h * view.k)];
    }
    draw();
  };
  c.onpointerup = c.onpointercancel = () => (drag = null);
}

export function initMatch() {
  bindStage();
  const pickFile = (drop, input, fn) => {
    drop.onclick = () => input.click();
    input.onchange = () => { if (input.files[0]) fn(input.files[0], input.files[0].name); input.value = ''; };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => {
      e.preventDefault(); drop.classList.remove('over');
      const f = [...e.dataTransfer.files].find(f => /^image\//.test(f.type));
      if (f) fn(f, f.name);
    };
  };
  pickFile($('fadrop'), $('fafile'), setAsset);
  pickFile($('fbdrop'), $('fbfile'), setBg);
  $('fpo').onclick = () => { F.px = Math.max(1, F.px - 0.5); convert(); };
  $('fpi').onclick = () => { F.px = Math.min(64, F.px + 0.5); convert(); };
  $('fdemo').onclick = async e => {
    e.stopPropagation();
    await setAsset(await spritePixels());
    const [scene] = await demoFiles('scene');
    await setBg(scene, scene.name);
  };
  $('fsave').onclick = async () => {
    if (!F.res) return;
    const r = F.res.r, s = scaled(r.data, r.width, r.height, 1);
    download(await encodePng(s.data, s.w, s.h), F.bg.name + '_matched.png');
  };
  addEventListener('resize', () => { if (F.asset && F.bg) { fit(); draw(); } });
  onLang(() => { if (F.px) $('fpv').textContent = F.px.toFixed(1) + 'px'; });
}

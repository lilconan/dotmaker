// Shared helpers: the engine worker and its queue, loading pictures, canvases, and where each result dot sits.
import { L } from './i18n.js';
import { encodePng, scaled } from './save.js';

export const $ = id => document.getElementById(id);
const MAX_SIDE = 4096;

// ---------- the engine, in a worker ----------

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let nextId = 1;
worker.onmessage = ({ data }) => {
  const p = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.ok) p.resolve(data.res); else p.reject(new Error(data.error));
};
export function runEngine(src, opts) {
  const id = nextId++, copy = src.data.slice();
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, rgba: copy.buffer, w: src.w, h: src.h, opts }, [copy.buffer]);
  });
}
// one picture at a time, in order
let queue = Promise.resolve();
export const enqueue = job => (queue = queue.then(job, job));

export async function loadPixels(blob) {
  const bm = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bm.width, bm.height));
  const w = Math.round(bm.width * k), h = Math.round(bm.height * k);
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bm, 0, 0, w, h);
  return { data: x.getImageData(0, 0, w, h).data, w, h };
}

export const errText = e => {
  const m = e && e.message;
  return ['nogrid', 'small', 'range'].includes(m) ? L('err_' + m) : L('convFail') + (m || e);
};

export function toCanvas(data, w, h, canvas = document.createElement('canvas')) {
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return canvas;
}

// a canvas shown as large as its box allows, at a whole-number zoom when it can be
export function fitCanvas(canvas, box) {
  const bw = box.clientWidth - 16, bh = box.clientHeight - 16;
  let k = Math.min(bw / canvas.width, bh / canvas.height);
  if (k >= 1) k = Math.floor(k);
  canvas.style.width = Math.round(canvas.width * k) + 'px';
  canvas.style.height = Math.round(canvas.height * k) + 'px';
}

// ---------- items: one uploaded picture and its result ----------

// where result dot (i, j) sits in the uploaded picture
export function cellRect(it, i, j) {
  const r = it.res;
  if (!r.box) return [r.cols[i], r.rows[j], r.cols[i + 1], r.rows[j + 1]];
  const [bx, by, bw, bh] = r.box;
  if (bw === r.width && bh === r.height) return [r.cols[bx + i], r.rows[by + j], r.cols[bx + i + 1], r.rows[by + j + 1]];
  const X0 = r.cols[bx], Y0 = r.rows[by], sx = (r.cols[bx + bw] - X0) / r.width, sy = (r.rows[by + bh] - Y0) / r.height;
  return [X0 + i * sx, Y0 + j * sy, X0 + (i + 1) * sx, Y0 + (j + 1) * sy];
}

// the result with the user's own dot edits on top
export function cellsOf(it) {
  const out = new Uint8ClampedArray(it.res.data);
  for (const [i, c] of it.edits) { out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = c[3]; }
  return out;
}

export async function saveBlob(it, scale) {
  const r = it.res, s = scaled(cellsOf(it), r.width, r.height, scale, (i, j) => cellRect(it, i, j), it.src.w, it.src.h);
  return { blob: await encodePng(s.data, s.w, s.h), name: it.name + (it.tool.bg ? '_dot_clear.png' : '_dot.png') };
}

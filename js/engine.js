// DotMaker engine: finds the dot grid hidden in "pixel-style" AI pictures and rebuilds them one colour per dot.
// Pure functions with no DOM, so the same file runs in the Web Worker (js/worker.js) and in Node tests (test/).
//
// tidy(rgba, w, h, opts) → { data, width, height, step, cols, rows, alts, fineStep, autoStep, palette }
//   data        RGBA of the tidied picture, one pixel per dot (width × height dots)
//   step        the dot size used, in source pixels
//   cols / rows cut positions in the source picture (length width+1 / height+1), so the result can be drawn back
//               at the source's own size even when the AI drew its dots unevenly
//   alts        other dot sizes that also looked plausible
//   fineStep    the finest believable grid, autoStep the one picked by default
//
// opts: { px: forced dot size (null = auto), level: 'fine' | 'mid' | 'strong', k: colours (0 = auto),
//         bg: remove a one-colour background, outline: darken the sprite's rim, size: longest side in dots (0 = as is) }

const MIN_STEP = 2;

// ---------- colour ----------

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

// sRGB 0..255 → Oklab (perceptual: equal distances look about equally different)
export function oklab(r, g, b, out = [0, 0, 0]) {
  const lr = LIN[r], lg = LIN[g], lb = LIN[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 1. where the dot edges are ----------

// how much the colour changes across each column boundary (ex[x]: between x-1 and x) and each row boundary
function edgeProfiles(px, w, h) {
  const ex = new Float64Array(w), ey = new Float64Array(h);
  const row = w * 4;
  for (let y = 0; y < h; y++) {
    let o = y * row;
    for (let x = 0; x < w; x++, o += 4) {
      if (x > 0) ex[x] += Math.abs(px[o] - px[o - 4]) + Math.abs(px[o + 1] - px[o - 3]) + Math.abs(px[o + 2] - px[o - 2]) + Math.abs(px[o + 3] - px[o - 1]);
      if (y > 0) { const q = o - row; ey[y] += Math.abs(px[o] - px[q]) + Math.abs(px[o + 1] - px[q + 1]) + Math.abs(px[o + 2] - px[q + 2]) + Math.abs(px[o + 3] - px[q + 3]); }
    }
  }
  return { ex: highpass(ex), ey: highpass(ey) };
}

// keep only what stands above the local average, so big shapes and gradients don't drown the dot edges
function highpass(e, r = 12) {
  const n = e.length, pre = new Float64Array(n + 1), out = new Float64Array(n);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + e[i];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - r), b = Math.min(n, i + r + 1);
    out[i] = Math.max(0, e[i] - (pre[b] - pre[a]) / (b - a));
  }
  return out;
}

// the edge profile's strength at frequency f (normalised to 0..1) and the phase of that rhythm
function fourier(e, f) {
  const n = e.length, wv = 2 * Math.PI * f, c = Math.cos(wv), s = Math.sin(wv);
  let re = 0, im = 0, cr = 1, ci = 0, tot = 0;
  for (let x = 0; x < n; x++) {
    const v = e[x];
    if (v) { re += v * cr; im -= v * ci; tot += v; }
    const t = cr * c - ci * s; ci = cr * s + ci * c; cr = t;
  }
  return { mag: tot ? Math.hypot(re, im) / tot : 0, ang: Math.atan2(im, re) };
}

// a lattice with period s whose phase matches the edges: boundaries sit at phi + k·s
function phaseOf(e, s) {
  const { ang } = fourier(e, 1 / s);
  return ((-ang / (2 * Math.PI)) * s % s + s) % s;
}

// every rhythm the edges could have (periods MIN_STEP..maxStep), strongest first
function rhythmPeaks(ex, ey, maxStep) {
  const n = Math.max(ex.length, ey.length);
  const fLo = 1 / maxStep, fHi = 1 / MIN_STEP, df = 1 / (4 * n);
  const totX = ex.reduce((a, b) => a + b, 0), totY = ey.reduce((a, b) => a + b, 0);
  const useX = totX > 0, useY = totY > 0;
  const fs = [], sc = [];
  for (let f = fLo; f <= fHi + 1e-9; f += df) {
    let v = 0, k = 0;
    if (useX) { v += fourier(ex, f).mag; k++; }
    if (useY) { v += fourier(ey, f).mag; k++; }
    fs.push(f); sc.push(k ? v / k : 0);
  }
  const peaks = [];
  for (let i = 0; i < sc.length; i++) {
    let top = true;
    for (let j = Math.max(0, i - 3); j <= Math.min(sc.length - 1, i + 3); j++) if (sc[j] > sc[i]) { top = false; break; }
    if (!top) continue;
    // parabolic interpolation between neighbours for a sub-sample frequency
    let f = fs[i];
    if (i > 0 && i < sc.length - 1) {
      const a = sc[i - 1], b = sc[i], c = sc[i + 1], d = a - 2 * b + c;
      if (d < 0) f += (0.5 * (a - c) / d) * df;
    }
    peaks.push({ step: 1 / f, score: sc[i] });
  }
  peaks.sort((a, b) => b.score - a.score);
  return peaks;
}

// cut positions along one axis for dot size s: start on the global lattice, then let each cut snap to a nearby strong
// edge (AI pictures drift: their dots are a little uneven), with the drift slowly pulled back to the lattice
function buildCuts(e, n, s, snap) {
  const phi = phaseOf(e, s);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += e[i];
  mean /= n || 1;
  const r = Math.max(1, Math.round(s * 0.3)), minGap = Math.max(1, Math.round(s * 0.5));
  const cuts = [0];
  let drift = 0;
  for (let k = phi < 0.4 * s ? 1 : 0; ; k++) {
    const lattice = phi + k * s;
    if (lattice > n - 0.4 * s) break;
    let c = Math.round(lattice + drift);
    if (snap) {
      let best = -1, bi = c;
      for (let x = c - r; x <= c + r; x++) {
        if (x < 1 || x >= n) continue;
        const v = e[x] - Math.abs(x - (lattice + drift)) * mean * 0.15;   // ties go to the expected spot
        if (v > best) { best = v; bi = x; }
      }
      if (e[bi] > mean * 1.5) c = bi;
    }
    const last = cuts[cuts.length - 1];
    if (c - last < minGap) c = last + minGap;
    if (c >= n) break;
    cuts.push(c);
    drift = (c - lattice) * 0.7;
  }
  if (n - cuts[cuts.length - 1] < Math.max(1, 0.4 * s) && cuts.length > 1) cuts.pop();
  cuts.push(n);
  return cuts;
}

function uniformCuts(e, n, s) {
  const phi = phaseOf(e, s), cuts = [0];
  for (let k = phi < 0.4 * s ? 1 : 0; ; k++) {
    const c = Math.round(phi + k * s);
    if (c > n - 0.4 * s) break;
    if (c > cuts[cuts.length - 1]) cuts.push(c);
  }
  cuts.push(n);
  return cuts;
}

// ---------- 2. one colour per dot ----------

// each cell's colour: the most common colour in its middle (the rim is where AI blur and JPEG noise live)
function sampleCells(px, w, xs, ys) {
  const cw = xs.length - 1, ch = ys.length - 1;
  const out = new Uint8ClampedArray(cw * ch * 4);
  const cnt = new Int32Array(4096), sr = new Float64Array(4096), sg = new Float64Array(4096), sb = new Float64Array(4096);
  const touched = [];
  for (let j = 0; j < ch; j++) {
    const y0 = ys[j], y1 = ys[j + 1], my = y1 - y0 >= 3 ? Math.floor((y1 - y0) * 0.2) : 0;
    for (let i = 0; i < cw; i++) {
      const x0 = xs[i], x1 = xs[i + 1], mx = x1 - x0 >= 3 ? Math.floor((x1 - x0) * 0.2) : 0;
      let clear = 0, all = 0;
      touched.length = 0;
      for (let y = y0 + my; y < y1 - my; y++) {
        let o = (y * w + x0 + mx) * 4;
        for (let x = x0 + mx; x < x1 - mx; x++, o += 4) {
          all++;
          if (px[o + 3] < 128) { clear++; continue; }
          const key = ((px[o] >> 4) << 8) | ((px[o + 1] >> 4) << 4) | (px[o + 2] >> 4);
          if (!cnt[key]) touched.push(key);
          cnt[key]++; sr[key] += px[o]; sg[key] += px[o + 1]; sb[key] += px[o + 2];
        }
      }
      const q = (j * cw + i) * 4;
      if (clear * 2 > all || !touched.length) {
        out[q + 3] = 0;
      } else {
        // the winning bucket, plus its neighbours' pixels that are close to it (a flat colour split by a bucket edge)
        let bk = touched[0];
        for (const k of touched) if (cnt[k] > cnt[bk]) bk = k;
        const mr = sr[bk] / cnt[bk], mg = sg[bk] / cnt[bk], mb = sb[bk] / cnt[bk];
        let ar = 0, ag = 0, ab = 0, an = 0;
        for (const k of touched) {
          const kr = sr[k] / cnt[k], kg = sg[k] / cnt[k], kb = sb[k] / cnt[k];
          if (Math.abs(kr - mr) + Math.abs(kg - mg) + Math.abs(kb - mb) <= 40) { ar += sr[k]; ag += sg[k]; ab += sb[k]; an += cnt[k]; }
        }
        out[q] = ar / an; out[q + 1] = ag / an; out[q + 2] = ab / an; out[q + 3] = 255;
      }
      for (const k of touched) { cnt[k] = 0; sr[k] = sg[k] = sb[k] = 0; }
    }
  }
  return out;
}

// how far the picture is from its tidied version (mean colour difference per pixel): small = the grid fits
function fitError(px, w, h, xs, ys, cells, stride = 1) {
  const cw = xs.length - 1;
  let err = 0, n = 0;
  for (let j = 0; j < ys.length - 1; j++) {
    for (let y = ys[j]; y < ys[j + 1]; y += stride) {
      for (let i = 0; i < cw; i++) {
        const q = (j * cw + i) * 4;
        for (let x = xs[i]; x < xs[i + 1]; x += stride) {
          const o = (y * w + x) * 4;
          if (px[o + 3] < 128 && cells[q + 3] === 0) { n++; continue; }
          err += Math.abs(px[o] - cells[q]) + Math.abs(px[o + 1] - cells[q + 1]) + Math.abs(px[o + 2] - cells[q + 2]) + Math.abs(px[o + 3] - cells[q + 3]);
          n++;
        }
      }
    }
  }
  return n ? err / n : 0;
}

// ---------- 3. fewer colours ----------

// k = 0: merge colours that look almost the same (AI noise makes hundreds of near-twins); k > 0: exactly k colours.
export function quantize(cells, k = 0) {
  const map = new Map();
  for (let i = 0; i < cells.length; i += 4) {
    if (!cells[i + 3]) continue;
    const key = (cells[i] << 16) | (cells[i + 1] << 8) | cells[i + 2];
    map.set(key, (map.get(key) || 0) + 1);
  }
  const keys = [...map.keys()], n = keys.length;
  if (!n) return { cells, palette: [] };
  const lab = new Float64Array(n * 3), rgb = new Float64Array(n * 3), wt = new Float64Array(n);
  const tmp = [0, 0, 0];
  keys.forEach((key, i) => {
    const r = key >> 16, g = (key >> 8) & 255, b = key & 255;
    oklab(r, g, b, tmp);
    lab[i * 3] = tmp[0]; lab[i * 3 + 1] = tmp[1]; lab[i * 3 + 2] = tmp[2];
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    wt[i] = map.get(key);
  });
  const d2 = (i, c, C) => { const a = lab[i * 3] - C[c * 3], b = lab[i * 3 + 1] - C[c * 3 + 1], d = lab[i * 3 + 2] - C[c * 3 + 2]; return a * a + b * b + d * d; };

  let C; // centres in Oklab, flat
  if (k <= 0) {
    // leader clustering, heaviest colours first: a colour joins the nearest group closer than T, else starts one
    const T2 = 0.045 ** 2;
    const order = [...Array(n).keys()].sort((a, b) => wt[b] - wt[a]);
    const cs = [], cw = [];
    for (const i of order) {
      let best = -1, bd = T2;
      for (let c = 0; c < cw.length; c++) { const d = d2(i, c, cs); if (d < bd) { bd = d; best = c; } }
      if (best < 0) { cs.push(lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]); cw.push(wt[i]); }
      else {
        const W = cw[best] + wt[i];
        for (let t = 0; t < 3; t++) cs[best * 3 + t] = (cs[best * 3 + t] * cw[best] + lab[i * 3 + t] * wt[i]) / W;
        cw[best] = W;
      }
    }
    C = Float64Array.from(cs);
  } else if (n <= k) {
    C = Float64Array.from(lab);
  } else {
    // k-means++ seeding (fixed seed: the same picture always gives the same palette)
    const rnd = mulberry32(12345);
    C = new Float64Array(k * 3);
    let first = 0;
    for (let i = 1; i < n; i++) if (wt[i] > wt[first]) first = i;
    C.set(lab.subarray(first * 3, first * 3 + 3), 0);
    const dist = new Float64Array(n).fill(Infinity);
    for (let c = 1; c < k; c++) {
      let sum = 0;
      for (let i = 0; i < n; i++) { dist[i] = Math.min(dist[i], d2(i, c - 1, C)); sum += dist[i] * wt[i]; }
      let r = rnd() * sum, pick = n - 1;
      for (let i = 0; i < n; i++) { r -= dist[i] * wt[i]; if (r <= 0) { pick = i; break; } }
      C.set(lab.subarray(pick * 3, pick * 3 + 3), c * 3);
    }
  }
  // a few k-means rounds, weighted by how many dots use each colour
  const K = C.length / 3, asg = new Int32Array(n);
  for (let it = 0; it < (k > 0 ? 12 : 4); it++) {
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < K; c++) { const d = d2(i, c, C); if (d < bd) { bd = d; best = c; } }
      asg[i] = best;
    }
    const acc = new Float64Array(K * 4);
    for (let i = 0; i < n; i++) { const c = asg[i]; for (let t = 0; t < 3; t++) acc[c * 4 + t] += lab[i * 3 + t] * wt[i]; acc[c * 4 + 3] += wt[i]; }
    for (let c = 0; c < K; c++) if (acc[c * 4 + 3]) for (let t = 0; t < 3; t++) C[c * 3 + t] = acc[c * 4 + t] / acc[c * 4 + 3];
  }
  // each group's colour: the weighted mean of its members in sRGB (what people actually see)
  const prgb = new Float64Array(K * 4);
  for (let i = 0; i < n; i++) { const c = asg[i]; for (let t = 0; t < 3; t++) prgb[c * 4 + t] += rgb[i * 3 + t] * wt[i]; prgb[c * 4 + 3] += wt[i]; }
  const palette = [], idx = new Int32Array(K).fill(-1);
  for (let c = 0; c < K; c++) {
    if (!prgb[c * 4 + 3]) continue;
    idx[c] = palette.length;
    palette.push([0, 1, 2].map(t => Math.round(prgb[c * 4 + t] / prgb[c * 4 + 3])));
  }
  const lut = new Map(keys.map((key, i) => [key, palette[idx[asg[i]]]]));
  const out = new Uint8ClampedArray(cells.length);
  for (let i = 0; i < cells.length; i += 4) {
    if (!cells[i + 3]) continue;
    const p = lut.get((cells[i] << 16) | (cells[i + 1] << 8) | cells[i + 2]);
    out[i] = p[0]; out[i + 1] = p[1]; out[i + 2] = p[2]; out[i + 3] = 255;
  }
  return { cells: out, palette };
}

// ---------- 4. background ----------

const labDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const labAt = (c, i) => oklab(c[i * 4], c[i * 4 + 1], c[i * 4 + 2]);

// a one-colour background touching the edges goes transparent; then crumbs and the halo AI leaves around a sprite go too
export function removeBackground(cells, w, h, { outline = true } = {}) {
  const n = w * h, out = new Uint8ClampedArray(cells);
  // the background: the most common colour along the border
  const tally = new Map();
  const border = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  for (const i of border) {
    if (!out[i * 4 + 3]) continue;
    const key = (out[i * 4] << 16) | (out[i * 4 + 1] << 8) | out[i * 4 + 2];
    tally.set(key, (tally.get(key) || 0) + 1);
  }
  if (!tally.size) return { cells: out, removed: 0, bg: null };
  let bgKey = 0, bgN = 0;
  for (const [key, v] of tally) if (v > bgN) { bgN = v; bgKey = key; }
  const bgRgb = [bgKey >> 16, (bgKey >> 8) & 255, bgKey & 255];
  const bgLab = oklab(...bgRgb);
  const T = 0.07;
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const l = labAt(out, i); lab[i * 3] = l[0]; lab[i * 3 + 1] = l[1]; lab[i * 3 + 2] = l[2]; }
  const near = (i, t) => !out[i * 4 + 3] || Math.hypot(lab[i * 3] - bgLab[0], lab[i * 3 + 1] - bgLab[1], lab[i * 3 + 2] - bgLab[2]) < t;

  // flood from the border through background-coloured dots
  const gone = new Uint8Array(n), stack = [];
  for (const i of border) if (!gone[i] && near(i, T)) { gone[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i - x) / w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !gone[j] && near(j, T)) { gone[j] = 1; stack.push(j); }
    }
  }
  // halo: rim dots that are still closer to the background than anything solid
  for (let pass = 0; pass < 2; pass++) {
    const peel = [];
    for (let i = 0; i < n; i++) {
      if (gone[i]) continue;
      const x = i % w, y = (i - x) / w;
      const rim = (x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (y > 0 && gone[i - w]) || (y < h - 1 && gone[i + w]);
      if (rim && near(i, T * 2)) peel.push(i);
    }
    for (const i of peel) gone[i] = 1;
  }
  // crumbs: tiny islands (≤ 2 dots) left floating in the cleared area
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (gone[s] || seen[s]) continue;
    const comp = [s];
    seen[s] = 1;
    for (let p = 0; p < comp.length && comp.length <= 3; p++) {
      const i = comp[p], x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || gone[j] || seen[j]) continue;
        seen[j] = 1; comp.push(j);
      }
    }
    if (comp.length <= 2) for (const i of comp) gone[i] = 1;
    else for (const i of comp) seen[i] = 1;
  }
  let removed = 0;
  for (let i = 0; i < n; i++) if (gone[i]) { out[i * 4 + 3] = 0; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 0; removed++; }

  // outline: if the sprite already wears a dark rim, make the rim's stray light dots match it
  if (outline) {
    const rim = [];
    for (let i = 0; i < n; i++) {
      if (!out[i * 4 + 3]) continue;
      const x = i % w, y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !out[(i - 1) * 4 + 3] || !out[(i + 1) * 4 + 3] || !out[(i - w) * 4 + 3] || !out[(i + w) * 4 + 3]) rim.push(i);
    }
    const dark = new Map();
    for (const i of rim) {
      if (lab[i * 3] > 0.38) continue;
      const key = (out[i * 4] << 16) | (out[i * 4 + 1] << 8) | out[i * 4 + 2];
      dark.set(key, (dark.get(key) || 0) + 1);
    }
    let dk = -1, dn = 0;
    for (const [key, v] of dark) if (v > dn) { dn = v; dk = key; }
    if (dk >= 0 && dn >= rim.length * 0.35) {
      for (const i of rim) {
        if (lab[i * 3] <= 0.38) continue;
        out[i * 4] = dk >> 16; out[i * 4 + 1] = (dk >> 8) & 255; out[i * 4 + 2] = dk & 255;
      }
    }
  }
  return { cells: out, removed, bg: bgRgb };
}

// crop to the sprite and shrink so its longest side is `size` dots (each new dot: the most common colour it covers)
export function fitSize(cells, w, h, size) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cells[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return { cells, width: w, height: h, box: [0, 0, w, h] };
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const crop = new Uint8ClampedArray(bw * bh * 4);
  for (let y = 0; y < bh; y++) crop.set(cells.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1 + 1) * 4), y * bw * 4);
  if (!size || Math.max(bw, bh) <= size) return { cells: crop, width: bw, height: bh, box: [x0, y0, bw, bh] };
  const k = size / Math.max(bw, bh), nw = Math.max(1, Math.round(bw * k)), nh = Math.max(1, Math.round(bh * k));
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) {
    const sx0 = Math.floor(i * bw / nw), sx1 = Math.max(sx0 + 1, Math.floor((i + 1) * bw / nw));
    const sy0 = Math.floor(j * bh / nh), sy1 = Math.max(sy0 + 1, Math.floor((j + 1) * bh / nh));
    const t = new Map();
    let clear = 0, all = 0;
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) {
      const o = (y * bw + x) * 4;
      all++;
      if (!crop[o + 3]) { clear++; continue; }
      const key = (crop[o] << 16) | (crop[o + 1] << 8) | crop[o + 2];
      t.set(key, (t.get(key) || 0) + 1);
    }
    const q = (j * nw + i) * 4;
    if (clear * 2 > all || !t.size) continue;
    let bk = 0, bn = 0;
    for (const [key, v] of t) if (v > bn) { bn = v; bk = key; }
    out[q] = bk >> 16; out[q + 1] = (bk >> 8) & 255; out[q + 2] = bk & 255; out[q + 3] = 255;
  }
  return { cells: out, width: nw, height: nh, box: [x0, y0, bw, bh] };
}

// ---------- 5. the whole job ----------

export function detectGrid(px, w, h) {
  const { ex, ey } = edgeProfiles(px, w, h);
  const maxStep = Math.max(MIN_STEP + 1, Math.min(64, Math.floor(Math.min(w, h) / 8)));
  const peaks = rhythmPeaks(ex, ey, maxStep);
  if (!peaks.length) return null;
  const top = peaks[0].score;
  // a believable rhythm: clearly there, and not just pixel noise. Uneven AI dots smear one rhythm into a cluster of
  // nearby peaks, so each cluster (periods within 8 %) is represented by its strongest peak.
  const cands = [];
  for (const p of peaks) {
    if (p.score < top * 0.3 || p.score <= 0.08) break;
    if (cands.some(c => Math.abs(c.step - p.step) / c.step < 0.08)) continue;
    cands.push(p);
    if (cands.length === 6) break;
  }
  if (!cands.length) return { ex, ey, cands: [], fine: null, auto: null };
  // how well each grid explains the picture (mean colour error per pixel)
  const stride = Math.max(1, Math.round(Math.sqrt((w * h) / 400000)));
  for (const c of cands) {
    const xs = buildCuts(ex, w, c.step, true), ys = buildCuts(ey, h, c.step, true);
    c.err = fitError(px, w, h, xs, ys, sampleCells(px, w, xs, ys), stride);
  }
  // the real dot is usually the strongest rhythm (its harmonics at ½, ⅓ of the size are weaker once edges are blurred);
  // but when a grid 2× or 3× coarser is also strong and fits about as well, the strong one was a harmonic
  let auto = cands[0];
  for (const c of cands) {
    const m = c.step / auto.step, near = Math.abs(m - Math.round(m)) < 0.12 && Math.round(m) >= 2;
    if (near && c.score >= top * 0.5 && c.err <= auto.err * 1.15 + 1) auto = c;
  }
  const finer = cands.filter(c => c.step < auto.step * 0.9 && c.err <= auto.err).sort((a, b) => a.step - b.step);
  return { ex, ey, cands, fine: finer[0] || auto, auto };
}

// ---------- 6. pictures that were never pixel art (smooth vector or painted illustrations) ----------

// such a picture has no hidden grid: it gets a fresh one. Averaging each cell would smear the thin dark outlines away,
// so the whole picture is first reduced to a palette, and each cell then takes the palette colour it shows most,
// except that a dark outline colour covering a good share of the cell wins (lines survive the shrink).
function pixelateCells(px, w, h, xs, ys, k) {
  const total = w * h, stride = Math.max(1, Math.round(Math.sqrt(total / 250000)));
  const sample = [];
  for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
    const o = (y * w + x) * 4;
    if (px[o + 3] >= 128) sample.push(px[o], px[o + 1], px[o + 2], 255);
  }
  if (!sample.length) return { cells: new Uint8ClampedArray((xs.length - 1) * (ys.length - 1) * 4), palette: [] };
  let pal = quantize(Uint8ClampedArray.from(sample), k).palette;
  const lab = pal.map(c => oklab(c[0], c[1], c[2]));
  const tmp = [0, 0, 0], cache = new Map();
  const nearest = (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let v = cache.get(key);
    if (v === undefined) {
      oklab(r, g, b, tmp);
      let bd = Infinity;
      for (let i = 0; i < lab.length; i++) {
        const d = (tmp[0] - lab[i][0]) ** 2 + (tmp[1] - lab[i][1]) ** 2 + (tmp[2] - lab[i][2]) ** 2;
        if (d < bd) { bd = d; v = i; }
      }
      cache.set(key, v);
    }
    return v;
  };
  // in auto mode, anti-aliasing leaves rare in-between colours: drop them so they don't become dots of their own
  if (!k && pal.length > 2) {
    const use = new Float64Array(pal.length);
    for (let i = 0; i < sample.length; i += 4) use[nearest(sample[i], sample[i + 1], sample[i + 2])]++;
    const keep = pal.map((_, i) => use[i] >= (sample.length / 4) * 0.002);
    if (keep.some(Boolean)) {
      pal = pal.filter((_, i) => keep[i]);
      lab.splice(0, lab.length, ...pal.map(c => oklab(c[0], c[1], c[2])));
      cache.clear();
    }
  }
  const dark = lab.map(l => l[0] < 0.4);
  const cw = xs.length - 1, ch = ys.length - 1, n = cw * ch, cnt = new Int32Array(pal.length);
  // per cell: its most common colour, its most common light colour, its most common dark colour and the dark share
  const mode = new Int32Array(n).fill(-1), light = new Int32Array(n).fill(-1), darkC = new Int32Array(n).fill(-1);
  const share = new Float32Array(n);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    cnt.fill(0);
    let clear = 0, all = 0;
    for (let y = ys[j]; y < ys[j + 1]; y++) {
      let o = (y * w + xs[i]) * 4;
      for (let x = xs[i]; x < xs[i + 1]; x++, o += 4) {
        all++;
        if (px[o + 3] < 128) { clear++; continue; }
        cnt[nearest(px[o], px[o + 1], px[o + 2])]++;
      }
    }
    if (clear * 2 > all) continue;
    const k = j * cw + i;
    let best = 0, dk = -1, lt = -1, dsum = 0;
    for (let c = 0; c < pal.length; c++) {
      if (cnt[c] > cnt[best]) best = c;
      if (dark[c]) { dsum += cnt[c]; if (dk < 0 || cnt[c] > cnt[dk]) dk = c; }
      else if (lt < 0 || cnt[c] > cnt[lt]) lt = c;
    }
    mode[k] = best;
    darkC[k] = dsum ? dk : -1;
    light[k] = lt >= 0 && cnt[lt] ? lt : best;
    share[k] = dsum / (all - clear);
  }

  // outlines: every cell a dark line touches at all is a candidate, which makes lines continuous but two dots thick
  // where they straddle a cell edge; thinning then trims them back to one dot without breaking them. Cells mostly
  // covered by dark stay dark no matter what (hair, hats, thick strokes).
  const fixed = new Uint8Array(n), on = new Uint8Array(n), blob = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    if (mode[k] < 0 || share[k] < 0.2) continue;
    on[k] = 1;
    if (share[k] >= 0.5) fixed[k] = 1;
  }
  // small dark features (eyes, buttons): a clump of covered cells no bigger than 3 × 2 (5 cells at most) is a dot, not a line. It keeps
  // only its darkest cells (an eye 1.5 cells wide is one dot, not a dash) and is never thinned.
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (!on[s] || seen[s]) continue;
    const comp = [s];
    seen[s] = 1;
    let x0 = cw, x1 = 0, y0 = ch, y1 = 0;
    for (let p = 0; p < comp.length; p++) {
      const k = comp[p], x = k % cw, y = (k - x) / cw;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * cw + nx;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch || !on[j] || seen[j]) continue;
        seen[j] = 1; comp.push(j);
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (comp.length > 5 || Math.max(bw, bh) > 3 || Math.min(bw, bh) > 2) continue;
    const top = Math.max(...comp.map(k => share[k]));
    for (const k of comp) { if (share[k] >= top * 0.75) { fixed[k] = 1; blob[k] = 1; } else on[k] = 0; }
  }
  // faintly covered cells (8–20 %) only fill gaps: one joins when it links two line cells that don't touch each other
  // (a thin diagonal line split between cells), but never next to a dot, so eyes don't get tied to the mouth
  const add = [];
  for (let k = 0; k < n; k++) {
    if (on[k] || mode[k] < 0 || share[k] < 0.08) continue;
    const x = k % cw, y = (k - x) / cw, nb = [];
    let nearDot = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, j = ny * cw + nx;
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= cw || ny >= ch || !on[j]) continue;
      if (blob[j]) nearDot = true;
      nb.push([dx, dy]);
    }
    if (nearDot) continue;
    if (nb.some(([ax, ay]) => nb.some(([bx, by]) => Math.max(Math.abs(ax - bx), Math.abs(ay - by)) > 1))) add.push(k);
  }
  for (const k of add) on[k] = 1;
  // a cell may be thinned away only when it is the weaker half of a double line: lightly covered, or clearly less
  // covered than a neighbour. Evenly covered clusters (an eye split over 2 × 2 cells) stay whole.
  for (let k = 0; k < n; k++) {
    if (!on[k] || fixed[k] || share[k] < 0.2) continue;
    const x = k % cw, y = (k - x) / cw;
    let stronger = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, j = ny * cw + nx;
      if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && on[j] && share[j] > share[k] * 1.3) stronger = true;
    }
    if (!stronger) fixed[k] = 1;
  }
  thin(on, fixed, cw, ch);

  const out = new Uint8ClampedArray(n * 4);
  for (let k = 0; k < n; k++) {
    if (mode[k] < 0) continue;
    const c = pal[on[k] ? (darkC[k] >= 0 ? darkC[k] : mode[k]) : light[k]];
    out[k * 4] = c[0]; out[k * 4 + 1] = c[1]; out[k * 4 + 2] = c[2]; out[k * 4 + 3] = 255;
  }
  return { cells: out, palette: pal };
}

// Zhang–Suen thinning on a dot mask: peels removable rim dots in two alternating passes until lines are one dot wide,
// keeping them connected and keeping their ends. Dots marked fixed are never removed.
function thin(on, fixed, w, h) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : on[y * w + x]);
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      const drop = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (!on[k] || fixed[k]) continue;
        // neighbours clockwise from north: p2..p9
        const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const b = p.reduce((a, v) => a + v, 0);
        if (b < 2 || b > 6) continue;
        let a = 0;
        for (let t = 0; t < 8; t++) if (!p[t] && p[(t + 1) % 8]) a++;
        if (a !== 1) continue;
        if (pass === 0 ? p[0] * p[2] * p[4] || p[2] * p[4] * p[6] : p[0] * p[2] * p[6] || p[0] * p[4] * p[6]) continue;
        drop.push(k);
      }
      for (const k of drop) on[k] = 0;
      if (drop.length) changed = true;
    }
  }
}

const evenCuts = (n, s) => {
  const cuts = [];
  for (let c = 0; c < n - 0.4 * s; c += s) cuts.push(Math.round(c));
  cuts.push(n);
  return cuts;
};

// is this pixel art at all? a real hidden grid is a strong rhythm that also explains the colours well
export const isPixelArt = g => !!(g && g.auto && g.auto.score >= 0.33 && g.auto.err <= 35);

export function tidy(px, w, h, opts = {}) {
  const t0 = Date.now();
  const { level = 'mid', k = 0, bg = false, outline = true, size = 0 } = opts;
  let px0 = opts.px > 0 ? opts.px : null;
  const g = detectGrid(px, w, h);
  if (!isPixelArt(g)) return pixelate(px, w, h, opts, t0);
  let step, xs, ys;
  const autoStep = g.auto ? g.auto.step : null, fineStep = g.fine ? g.fine.step : null;
  if (px0 == null) {
    if (!g.auto) throw new Error('nogrid');
    if (level === 'fine') step = fineStep;
    else if (level === 'strong') px0 = Math.round(autoStep * 1.5 * 100) / 100;
    else step = autoStep;
  }
  if (px0 != null) {
    if (px0 < 1) throw new Error('range');
    step = px0;
    // a forced size snaps to the picture's own edges only when it is close to a rhythm the picture really has
    const real = g.cands.some(c => Math.abs(c.step - px0) / px0 < 0.06);
    xs = real ? buildCuts(g.ex, w, step, true) : uniformCuts(g.ex, w, step);
    ys = real ? buildCuts(g.ey, h, step, true) : uniformCuts(g.ey, h, step);
  } else {
    xs = buildCuts(g.ex, w, step, true);
    ys = buildCuts(g.ey, h, step, true);
  }
  const cw = xs.length - 1, ch = ys.length - 1;
  if (cw < 2 || ch < 2) throw new Error('small');
  let cells = sampleCells(px, w, xs, ys);
  let q = quantize(cells, k);
  cells = q.cells;
  let width = cw, height = ch, box = null, removed = 0;
  if (bg) {
    const r = removeBackground(cells, cw, ch, { outline });
    cells = r.cells; removed = r.removed;
    if (outline || size) {
      const f = fitSize(cells, cw, ch, size);
      cells = f.cells; width = f.width; height = f.height; box = f.box;
    }
  }
  const alts = g.cands.map(c => Math.round(c.step * 100) / 100)
    .filter(s => Math.abs(s - step) / step > 0.08)
    .filter((s, i, a) => a.findIndex(t => Math.abs(t - s) / s < 0.08) === i)
    .sort((a, b) => a - b).slice(0, 3);
  return {
    mode: 'tidy', data: cells, width, height, step, cols: xs, rows: ys, box, removed,
    alts, fineStep, autoStep, palette: q.palette.length, ms: Date.now() - t0,
  };
}

// a fresh grid for a picture that never had one: about 112 dots along the long side by default
// (fine: finer, strong: coarser), or the dot size the user typed
function pixelate(px, w, h, opts, t0) {
  const { level = 'mid', k = 0, bg = false, outline = true, size = 0 } = opts;
  const base = Math.max(2, Math.max(w, h) / 112);
  const step = opts.px > 0 ? opts.px : level === 'fine' ? Math.max(2, base * 0.7) : level === 'strong' ? base * 1.5 : base;
  if (step < 1) throw new Error('range');
  const xs = evenCuts(w, step), ys = evenCuts(h, step);
  const cw = xs.length - 1, ch = ys.length - 1;
  if (cw < 2 || ch < 2) throw new Error('small');
  const p = pixelateCells(px, w, h, xs, ys, k);
  let cells = p.cells, width = cw, height = ch, box = null, removed = 0;
  if (bg) {
    const r = removeBackground(cells, cw, ch, { outline });
    cells = r.cells; removed = r.removed;
    if (outline || size) {
      const f = fitSize(cells, cw, ch, size);
      cells = f.cells; width = f.width; height = f.height; box = f.box;
    }
  }
  const r2 = v => Math.round(v * 100) / 100;
  return {
    mode: 'pixelate', data: cells, width, height, step, cols: xs, rows: ys, box, removed,
    alts: [r2(Math.max(2, base * 0.7)), r2(base * 1.5)].filter(s => Math.abs(s - step) / step > 0.08),
    fineStep: Math.max(2, base * 0.7), autoStep: base, palette: p.palette.length, ms: Date.now() - t0,
  };
}

// Example pictures, drawn here in code (no image files): a little pixel scene and a sprite, then roughened the way AI
// pictures come out (uneven dot sizes, blur, noise, JPEG) so the tools have something real to tidy.

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
}

function grid(w, h, fill) {
  const c = new Array(w * h).fill(fill);
  const set = (x, y, v) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < w && y < h) c[y * w + x] = v; };
  const disc = (cx, cy, r, v) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) set(cx + x, cy + y, v); };
  const rect = (x0, y0, x1, y1, v) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, v); };
  return { c, w, h, set, disc, rect };
}

// a forest clearing at dusk: 96 × 64 dots
function scene() {
  const g = grid(96, 64, '#2b2d5c'), r = rng(7);
  const sky = ['#2b2d5c', '#45407a', '#6d4f8f', '#b0618a', '#e98a7a', '#f6b98a'];
  for (let y = 0; y < 36; y++) for (let x = 0; x < 96; x++) g.set(x, y, sky[Math.min(5, (y / 6) | 0)]);
  g.disc(70, 27, 6, '#ffe7a8'); g.disc(70, 27, 4, '#fff6d6');
  for (let i = 0; i < 14; i++) g.set(r() * 96, r() * 14, '#f4f0ff');
  // far hills, near hills
  for (let x = 0; x < 96; x++) {
    const a = 34 + Math.round(4 * Math.sin(x / 9) + 2 * Math.sin(x / 4.3));
    for (let y = a; y < 64; y++) g.set(x, y, '#3a3f6e');
    const b = 42 + Math.round(3 * Math.sin(x / 7 + 2));
    for (let y = b; y < 64; y++) g.set(x, y, y === b ? '#4f8a5b' : '#2f5d44');
  }
  // path
  for (let y = 50; y < 64; y++) { const m = 48 + (y - 50) * 0.8; g.rect(Math.round(m - (y - 46) * 0.7), y, Math.round(m + (y - 46) * 0.7), y, (y & 3) ? '#c9a46b' : '#b88f58'); }
  // trees
  for (const [tx, ty] of [[12, 44], [24, 47], [82, 45], [90, 48], [6, 50]]) {
    g.rect(tx - 1, ty, tx + 1, ty + 7, '#5a3a2a');
    g.disc(tx, ty - 3, 6, '#1f4a36'); g.disc(tx - 1, ty - 4, 4, '#2f6b45'); g.disc(tx - 2, ty - 6, 2, '#58a05c');
  }
  // a small house with a lit window
  g.rect(58, 44, 70, 53, '#8c6a55'); g.rect(59, 45, 69, 53, '#a8816a');
  for (let i = 0; i < 8; i++) g.rect(56 + i, 43 - i, 72 - i, 43 - i, i === 0 ? '#5b2f35' : '#7d3b3f');
  g.rect(61, 47, 63, 49, '#ffd76a'); g.rect(66, 48, 68, 53, '#4a3428');
  // flowers
  for (let i = 0; i < 26; i++) g.set(r() * 96, 52 + r() * 12, ['#ff8fb1', '#ffe17a', '#ffffff'][(r() * 3) | 0]);
  return g;
}

// a potion bottle on a flat background: 32 × 32 dots
function sprite() {
  const g = grid(32, 32, '#e9eef2');
  const O = '#1b1b2a';
  g.disc(16, 20, 9, O); g.disc(16, 20, 8, '#7b3fb8'); g.disc(15, 19, 6, '#9b59d6');
  g.rect(8, 15, 24, 15, O); g.rect(9, 12, 23, 14, '#cfe3ff');                  // the liquid's surface, glass above
  g.disc(16, 20, 9, O);
  for (let y = 11; y <= 29; y++) for (let x = 7; x <= 25; x++) {
    const d = (x - 16) ** 2 + (y - 20) ** 2;
    if (d <= 64) g.set(x, y, y < 15 ? '#cfe3ff' : d > 36 ? '#6a2fa3' : '#9b59d6');
  }
  g.rect(13, 4, 19, 11, O); g.rect(14, 6, 18, 11, '#cfe3ff');                  // neck
  g.rect(12, 2, 20, 5, O); g.rect(13, 3, 19, 4, '#a0703a');                    // cork
  g.rect(11, 17, 12, 20, '#e6c8ff'); g.set(12, 22, '#e6c8ff');                  // shine
  g.disc(19, 24, 1, '#c18ae8');
  return g;
}

async function roughen(g, step, seed) {
  const r = rng(seed);
  const cuts = n => { const a = [0]; let acc = 0; for (let i = 0; i < n; i++) { acc += step * (1 + (r() - 0.5) * 0.12); a.push(Math.round(acc)); } return a; };
  const xs = cuts(g.w), ys = cuts(g.h);
  const W = xs[g.w], H = ys[g.h];
  const a = new OffscreenCanvas(W, H), ax = a.getContext('2d');
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { ax.fillStyle = g.c[j * g.w + i]; ax.fillRect(xs[i], ys[j], xs[i + 1] - xs[i], ys[j + 1] - ys[j]); }
  const b = new OffscreenCanvas(W, H), bx = b.getContext('2d');
  bx.filter = 'blur(0.7px)';
  bx.drawImage(a, 0, 0);
  const im = bx.getImageData(0, 0, W, H), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  bx.putImageData(im, 0, 0);
  return b.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
}

export async function demoFiles(which) {
  if (which === 'scene') return [new File([await roughen(scene(), 6.3, 3)], 'forest.jpg', { type: 'image/jpeg' })];
  if (which === 'sprite') return [new File([await roughen(sprite(), 11.4, 5)], 'potion.jpg', { type: 'image/jpeg' })];
  return [];
}

// for the match tool: the potion already tidied (1 px per dot, transparent background)
export function spritePixels() {
  const g = sprite(), c = new OffscreenCanvas(g.w, g.h), x = c.getContext('2d');
  g.c.forEach((v, i) => { if (v !== '#e9eef2') { x.fillStyle = v; x.fillRect(i % g.w, (i / g.w) | 0, 1, 1); } });
  return c.convertToBlob({ type: 'image/png' });
}

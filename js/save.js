// Saving: our own PNG encoder (a canvas would zero the colour of fully transparent pixels and may colour-manage),
// the four save scales, and a small ZIP writer for saving many pictures at once. No libraries.

const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}
export function crc32(bytes, crc = 0xffffffff) {
  for (let i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return crc;
}
const crcEnd = c => (c ^ 0xffffffff) >>> 0;

async function zlib(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export async function encodePng(rgba, w, h) {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  }
  const idat = await zlib(raw);
  const chunk = (type, data) => {
    const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    b.set(data, 8);
    v.setUint32(8 + data.length, crcEnd(crc32(b.subarray(4, 8 + data.length))));
    return b;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer);
  hv.setUint32(0, w); hv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array())], { type: 'image/png' });
}

// for game engines (×1): transparent pixels take their nearest visible neighbour's colour (still invisible), so a
// texture filtered or mip-mapped by the engine doesn't grow a dark fringe
export function bleed(rgba, w, h) {
  const out = new Uint8ClampedArray(rgba), done = new Uint8Array(w * h);
  let front = [];
  for (let i = 0; i < w * h; i++) if (out[i * 4 + 3]) { done[i] = 1; front.push(i); }
  if (!front.length) return out;
  while (front.length) {
    const next = [];
    for (const i of front) {
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || done[j]) continue;
        done[j] = 1;
        out[j * 4] = out[i * 4]; out[j * 4 + 1] = out[i * 4 + 1]; out[j * 4 + 2] = out[i * 4 + 2]; out[j * 4 + 3] = 0;
        next.push(j);
      }
    }
    front = next;
  }
  return out;
}

// the picture at a save scale: 1, 2, 4, or 0 = the source picture's own size (each dot back on its own cell, so
// uneven AI dots keep their places)
export function scaled(cells, w, h, scale, cellRect, srcW, srcH) {
  if (scale === 1) return { data: bleed(cells, w, h), w, h };
  if (scale > 1) {
    const W = w * scale, H = h * scale, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      const sy = (y / scale) | 0;
      for (let x = 0; x < W; x++) {
        const s = (sy * w + ((x / scale) | 0)) * 4, d = (y * W + x) * 4;
        out[d] = cells[s]; out[d + 1] = cells[s + 1]; out[d + 2] = cells[s + 2]; out[d + 3] = cells[s + 3];
      }
    }
    return { data: out, w: W, h: H };
  }
  const out = new Uint8ClampedArray(srcW * srcH * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [x0, y0, x1, y1] = cellRect(i, j), s = (j * w + i) * 4;
    if (!cells[s + 3]) continue;
    for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) {
      const d = (y * srcW + x) * 4;
      out[d] = cells[s]; out[d + 1] = cells[s + 1]; out[d + 2] = cells[s + 2]; out[d + 3] = 255;
    }
  }
  return { data: out, w: srcW, h: srcH };
}

// a ZIP with no compression (PNGs are already compressed): local headers, data, central directory
export async function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crcEnd(crc32(data));
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    parts.push(new Uint8Array(lh.buffer), name, data);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

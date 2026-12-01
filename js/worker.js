// The engine runs here, off the page's main thread, so the page stays responsive while a big picture is tidied.
// in:  { id, rgba: ArrayBuffer, w, h, opts }   out: { id, ok, res } or { id, ok: false, error }
import { tidy } from './engine.js';

self.onmessage = ({ data: { id, rgba, w, h, opts } }) => {
  try {
    const res = tidy(new Uint8ClampedArray(rgba), w, h, opts);
    self.postMessage({ id, ok: true, res }, [res.data.buffer]);
  } catch (e) {
    self.postMessage({ id, ok: false, error: e.message || String(e) });
  }
};

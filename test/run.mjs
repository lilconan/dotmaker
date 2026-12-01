// Node test runner: reads raw RGBA files written by test/img.py, runs the engine, writes raw results back.
// usage: node test/run.mjs <in.raw> <out.raw> [json opts]
// raw format: 8-byte header (uint32 LE width, height) followed by RGBA bytes.
import { readFileSync, writeFileSync } from 'node:fs';
import { tidy } from '../js/engine.js';

const [, , inp, outp, o] = process.argv;
const buf = readFileSync(inp);
const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4);
const px = new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, w * h * 4);
const r = tidy(px, w, h, o ? JSON.parse(o) : {});
const head = Buffer.alloc(8);
head.writeUInt32LE(r.width, 0); head.writeUInt32LE(r.height, 4);
writeFileSync(outp, Buffer.concat([head, Buffer.from(r.data.buffer, r.data.byteOffset, r.data.byteLength)]));
const { data, cols, rows, ...meta } = r;
console.log(JSON.stringify({ in: [w, h], mode: r.mode, ...meta, step: +r.step.toFixed(3), fineStep: r.fineStep && +r.fineStep.toFixed(3), autoStep: r.autoStep && +r.autoStep.toFixed(3) }));

import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeWav, overdub, type Stereo } from "./wav.ts";

const stereo = (vals: number[]): Stereo => [Float32Array.from(vals), Float32Array.from(vals)];

test("overdub sums the take in place, wrapping past the loop end", () => {
  const loop = stereo([1, 1, 1, 1, 1]);
  overdub(loop, stereo([0.5, 0.25, 0.125]), 3);
  assert.deepEqual([...loop[0]], [1.125, 1, 1, 1.5, 1.25]);
  assert.deepEqual([...loop[1]], [...loop[0]]);
});

test("overdub handles negative offsets (latency shift before frame 0)", () => {
  const loop = stereo([0, 0, 0, 0]);
  overdub(loop, stereo([1, 2]), -1);
  assert.deepEqual([...loop[0]], [2, 0, 0, 1]);
});

test("wav header and samples", () => {
  const buf = encodeWav(stereo([0, 0.5, -1]), 48000);
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(...new Uint8Array(buf, o, 4));
  assert.equal(buf.byteLength, 44 + 3 * 4);
  assert.equal(tag(0), "RIFF");
  assert.equal(tag(8), "WAVE");
  assert.equal(tag(36), "data");
  assert.equal(v.getUint32(4, true), buf.byteLength - 8);
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(40, true), 12);
  assert.equal(v.getInt16(48, true), Math.trunc(0.5 * 0x7fff));
  assert.equal(v.getInt16(52, true), -0x7fff);
});

test("wav normalizes only when layers clip", () => {
  const v = new DataView(encodeWav(stereo([2, -1]), 44100));
  assert.equal(v.getInt16(44, true), Math.trunc(0.98 * 0x7fff));
  assert.equal(v.getInt16(48, true), Math.trunc(-0.49 * 0x7fff));
});

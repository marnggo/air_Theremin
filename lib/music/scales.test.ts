import { test } from "node:test";
import assert from "node:assert/strict";
import { SCALES, SCALE_NAMES, buildLanes, quantize, noteName, midiToFreq } from "./scales.ts";

test("lanes ascend, stay in scale, span exactly two octaves", () => {
  for (const name of SCALE_NAMES) {
    const lanes = buildLanes(name);
    const { root, steps } = SCALES[name];
    assert.equal(lanes.length, steps.length * 2 + 1, name);
    assert.equal(lanes.at(-1)!.midi - lanes[0].midi, 24, name);
    lanes.forEach((l, i) => {
      if (i) assert.ok(l.midi > lanes[i - 1].midi, name);
      assert.ok((steps as readonly number[]).includes((l.midi - root) % 12), `${name} ${l.name}`);
    });
  }
});

test("note names and frequency match the spec labels", () => {
  assert.deepEqual(buildLanes("C Minor Pentatonic").map((l) => l.name).slice(5, 8), ["C4", "Eb4", "F4"]);
  assert.equal(noteName(70), "Bb4");
  assert.equal(midiToFreq(69), 440);
});

test("quantize: top is highest lane, bottom is lowest", () => {
  assert.equal(quantize(0, 11, null), 10);
  assert.equal(quantize(1, 11, null), 0);
  assert.equal(quantize(-5, 11, null), 10);
});

test("quantize: hysteresis holds 0.2 lane past the edge, switches at 0.3", () => {
  const N = 10;
  const y = (pos: number) => 1 - pos / N; // inverse of the quantizer's position mapping
  assert.equal(quantize(y(5.5), N, null), 5);
  assert.equal(quantize(y(6.2), N, 5), 5);
  assert.equal(quantize(y(6.3), N, 5), 6);
  assert.equal(quantize(y(4.8), N, 5), 5);
  assert.equal(quantize(y(4.7), N, 5), 4);
  assert.equal(quantize(0.05, 5, 7), 4); // stale lane index after a scale change re-snaps
});

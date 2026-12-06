import { test } from "node:test";
import assert from "node:assert/strict";
import { assignSides, OneEuro, Pinch, rollToVibrato, toStage, type Pt } from "./hands.ts";

/** A 21-point hand: wrist at (x, 100), middle knuckle 100px above, thumb/index tips `gap` apart. */
function hand(x: number, gap: number, tilt = 0): Pt[] {
  const pts: Pt[] = Array.from({ length: 21 }, () => ({ x, y: 50 }));
  pts[0] = { x, y: 100 };
  pts[9] = { x: x + tilt, y: 0 };
  pts[4] = { x, y: 40 };
  pts[8] = { x: x + gap, y: 40 };
  return pts;
}

test("toStage mirrors x and cover-fits a 4:3 frame into 16:9", () => {
  const [p] = toStage([{ x: 0, y: 0.5 }], 640, 480, 1600, 900);
  // cover scale = 2.5 → 1600×1200, cropped 150px top/bottom; x=0 in the frame lands on the right edge
  assert.equal(p.x, 1600);
  assert.equal(p.y, 450);
});

test("two hands are assigned by screen position, ignoring labels", () => {
  const out = assignSides([
    { pts: hand(100, 50), label: "Right" },
    { pts: hand(800, 50), label: "Right" },
  ]);
  assert.equal(out.find((h) => h.side === "right")!.pts[0].x, 800);
  assert.equal(out.find((h) => h.side === "left")!.pts[0].x, 100);
});

test("one hand trusts the label", () => {
  assert.equal(assignSides([{ pts: hand(100, 50), label: "Left" }])[0].side, "left");
  assert.equal(assignSides([{ pts: hand(100, 50), label: "Right" }])[0].side, "right");
});

test("pinch fires once per close, with hysteresis between 0.25 and 0.40", () => {
  const p = new Pinch();
  assert.equal(p.update(hand(0, 50), 0), false); // open, r = 0.5
  assert.equal(p.update(hand(0, 20), 10), true); // closes, r = 0.2
  assert.equal(p.update(hand(0, 20), 20), false); // held
  assert.equal(p.update(hand(0, 35), 300), false); // r = 0.35, still in the dead band → stays closed
  assert.equal(p.update(hand(0, 20), 310), false); // so no re-fire
  assert.equal(p.update(hand(0, 45), 320), false); // opens
  assert.equal(p.update(hand(0, 20), 330), true); // fires again
});

test("pinch cooldown swallows a re-close within 120 ms", () => {
  const p = new Pinch();
  assert.equal(p.update(hand(0, 20), 0), true);
  p.update(hand(0, 50), 30);
  assert.equal(p.update(hand(0, 20), 60), false);
});

test("vibrato: upright = 0, 40°+ tilt = 1", () => {
  assert.equal(rollToVibrato(hand(0, 50, 0)), 0);
  assert.equal(rollToVibrato(hand(0, 50, 100)), 1); // 45°
  assert.ok(Math.abs(rollToVibrato(hand(0, 50, 100 * Math.tan(Math.PI / 6))) - 2 / 3) < 1e-9); // 30°
});

test("OneEuro calms jitter at rest but follows a fast move", () => {
  const f = new OneEuro();
  let spread = 0;
  for (let i = 0; i < 60; i++) {
    const out = f.filter(100 + (i % 2 ? 3 : -3), i * 33); // ±3 px landmark noise at 30 fps
    if (i > 10) spread = Math.max(spread, Math.abs(out - 100));
  }
  assert.ok(spread < 1.5, `rest jitter ${spread}`);
  let out = 0;
  for (let i = 0; i < 6; i++) out = f.filter(100 + (i + 1) * 60, (60 + i) * 33); // 1800 px/s sweep
  assert.ok(460 - out < 60, `lag ${460 - out}`);
  assert.equal(f.filter(5, 10_000), 5, "resets after the hand was gone");
});

test("toStage zoom < 1 keeps the centre and pulls the frame edges inside the stage", () => {
  const [c, edge] = toStage([{ x: 0.5, y: 0.5 }, { x: 0, y: 0 }], 640, 480, 1600, 900, 0.8);
  assert.deepEqual(c, { x: 800, y: 450 });
  // cover scale 2.5 × 0.8 = 2 → 1280×960 centred: x=0 (mirrored) lands at 160 + 1280, y=0 at 450 - 480
  assert.equal(edge.x, 1440);
  assert.equal(edge.y, -30);
});

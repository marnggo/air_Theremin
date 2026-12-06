import type { Lane } from "@/lib/music/scales";
import { BONES, cover, type Pt } from "@/lib/vision/hands";

/** Camera zoom-out: the stage shows a bit more of the frame than a cover-fit, so hands sit smaller and further from the edges. */
export const CAMERA_ZOOM = 0.82;

export type TrailPoint = { x: number; y: number };
export const TRAIL_LEN = 24;

// Space-separated RGB so alpha can be appended: `rgb(${BONE} / 0.5)`.
export const BONE = "236 232 225";
export const TAPE = "176 141 87";
const RED = "229 67 43";
const ASH = "rgb(142 138 132)";

export type Trail = { pts: TrailPoint[]; rgb: string }; // oldest → newest
export type DrawnHand = { pts: Pt[]; pinched: boolean; side: "left" | "right"; tag: string }; // tag: what this hand controls, shown under it
export type Ring = { x: number; y: number; t: number; rgb: string }; // a drum hit: t = performance.now() when it landed
/** Vertical extent of the lanes in stage px: the gap between the header and the deck. */
export type Band = { top: number; bottom: number };

export type Frame = {
  lanes: Lane[];
  glow: Float32Array; // per lane, 0..1, already smoothed by the loop
  video: HTMLVideoElement | null; // drawn dim + mirrored behind the lanes in webcam mode
  hands: DrawnHand[]; // stage px
  trails: Trail[];
  orb: TrailPoint | null; // the pitch point: cursor or right palm
  font: string;
  band: Band;
  hz: boolean; // write the frequency next to the active lane (when the big readout is hidden)
  rings: Ring[];
  now: number;
  reveal: number; // 0..1: lanes sweep in after audio starts
};

const easeOut = (t: number) => 1 - (1 - Math.min(Math.max(t, 0), 1)) ** 3;

const TIPS = [4, 8, 12, 16, 20];
let bg: { w: number; h: number; grad: CanvasGradient } | null = null;

export function drawStage(ctx: CanvasRenderingContext2D, w: number, h: number, f: Frame) {
  ctx.globalCompositeOperation = "source-over";
  if (!bg || bg.w !== w || bg.h !== h) {
    const grad = ctx.createRadialGradient(w / 2, h * 0.4, 0, w / 2, h * 0.4, Math.max(w, h) * 0.75);
    grad.addColorStop(0, "#2c2a28");
    grad.addColorStop(1, "#121110");
    bg = { w, h, grad };
  }
  ctx.fillStyle = bg.grad;
  ctx.fillRect(0, 0, w, h);

  if (f.video && f.video.videoWidth) {
    const c = cover(f.video.videoWidth, f.video.videoHeight, w, h, CAMERA_ZOOM);
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.translate(w, 0);
    ctx.scale(-1, 1); // mirror, so the player sees themselves like a mirror
    ctx.drawImage(f.video, c.ox, c.oy, c.dw, c.dh);
    ctx.restore();
  }

  const n = f.lanes.length;
  const { top, bottom } = f.band;
  const bh = (bottom - top) / n;
  const lx = w < 640 ? 20 : 48;
  const rootPc = f.lanes[0].midi % 12;
  ctx.textBaseline = "middle";

  for (let i = 0; i < n; i++) {
    const lane = f.lanes[i];
    const g = f.glow[i];
    const y0 = bottom - (i + 1) * bh; // lane 0 at the bottom, same bands the quantizer uses
    const r = easeOut(f.reveal * 1.6 - (i / n) * 0.6); // bottom lane first, each one a beat later
    if (r <= 0) continue;
    ctx.globalAlpha = r;
    if (g > 0.01) {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, `rgb(${BONE} / ${0.1 * g})`);
      grad.addColorStop(0.7, `rgb(${BONE} / ${0.06 * g})`);
      grad.addColorStop(1, `rgb(${BONE} / 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, y0, w, bh);
    }
    ctx.fillStyle = `rgb(255 255 255 / ${lane.midi % 12 === rootPc ? 0.09 : 0.05})`;
    ctx.fillRect(0, Math.round(y0 + bh) - 1, w * r, 1);
    const active = g > 0.5;
    ctx.font = `${active ? 500 : 400} 11px ${f.font}`;
    ctx.fillStyle = active ? `rgb(${BONE})` : ASH;
    ctx.fillText(lane.name, lx + 6 * g, y0 + bh / 2); // the sounding note's label steps forward
    if (active && f.hz) {
      ctx.font = `400 11px ${f.font}`;
      ctx.fillStyle = ASH;
      ctx.fillText(`${lane.freq.toFixed(1)} Hz`, lx + 34, y0 + bh / 2);
    }
  }

  ctx.globalAlpha = 1;

  ctx.globalCompositeOperation = "lighter";
  for (const ring of f.rings) {
    const a = (f.now - ring.t) / 600;
    ctx.strokeStyle = `rgb(${ring.rgb} / ${0.5 * (1 - a)})`;
    ctx.lineWidth = 2 * (1 - a) + 0.5;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, 12 + 90 * easeOut(a), 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const t of f.trails) drawTrail(ctx, t);
  for (const hand of f.hands) drawHand(ctx, hand);
  ctx.globalCompositeOperation = "source-over";
  for (const hand of f.hands) drawTag(ctx, hand, f.font);
  ctx.globalCompositeOperation = "lighter";
  if (f.orb) drawGlow(ctx, f.orb.x, f.orb.y, BONE, 9, 30);
}

function drawTrail(ctx: CanvasRenderingContext2D, { pts, rgb }: Trail) {
  ctx.lineCap = "round";
  for (let i = 1; i < pts.length; i++) {
    const age = i / pts.length; // 0 = oldest
    ctx.strokeStyle = `rgb(${rgb} / ${0.45 * age})`;
    ctx.lineWidth = 1 + 5 * age;
    ctx.beginPath();
    ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
    ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }
}

function strokeBones(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  }
  ctx.stroke();
}

function drawHand(ctx: CanvasRenderingContext2D, { pts, pinched }: DrawnHand) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Wide dim pass + thin bright pass, added together = glow without shadowBlur's cost.
  ctx.strokeStyle = `rgb(${BONE} / 0.08)`;
  ctx.lineWidth = 9;
  strokeBones(ctx, pts);
  ctx.strokeStyle = `rgb(${BONE} / 0.85)`;
  ctx.lineWidth = 1.5;
  strokeBones(ctx, pts);

  ctx.fillStyle = `rgb(${BONE} / 0.95)`;
  for (let i = 0; i < pts.length; i++) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, TIPS.includes(i) ? 3.5 : 2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (pinched) drawGlow(ctx, (pts[4].x + pts[8].x) / 2, (pts[4].y + pts[8].y) / 2, RED, 7, 22);
}

/** A small pill under the wrist naming what this hand controls: right = pitch (bone), left = tone (tape). */
function drawTag(ctx: CanvasRenderingContext2D, { pts, side, tag }: DrawnHand, font: string) {
  const rgb = side === "right" ? BONE : TAPE;
  ctx.font = `500 12px ${font}`;
  const tw = ctx.measureText(tag).width;
  const pw = tw + 26;
  const x = pts[0].x - pw / 2;
  const y = pts[0].y + 18;
  ctx.fillStyle = "rgb(22 21 20 / 0.85)";
  ctx.strokeStyle = `rgb(${rgb} / 0.6)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, pw, 24, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = `rgb(${rgb})`;
  ctx.beginPath();
  ctx.arc(x + 11, y + 12, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(tag, x + 19, y + 12.5);
}

/** Solid core + soft halo. */
function drawGlow(ctx: CanvasRenderingContext2D, x: number, y: number, rgb: string, core: number, r: number) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgb(${rgb} / 1)`);
  grad.addColorStop(core / r, `rgb(${rgb} / 0.95)`);
  grad.addColorStop(Math.min(core / r + 0.08, 1), `rgb(${rgb} / 0.3)`);
  grad.addColorStop(1, `rgb(${rgb} / 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

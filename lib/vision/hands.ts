// Pure hand geometry — no MediaPipe import, so it runs under node:test.

export type Pt = { x: number; y: number };
export type Side = "left" | "right";
export type Hand = { side: Side; pts: Pt[] }; // stage CSS px, already mirrored

/** The 21-landmark skeleton, as [from, to] index pairs. */
export const BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

/** Normalized video landmarks → mirrored stage px, using the same cover-fit the video is drawn with. */
/** zoom < 1 shows more of the camera frame than a plain cover-fit (hands look smaller, less is cropped). */
export function cover(vw: number, vh: number, w: number, h: number, zoom = 1) {
  const s = Math.max(w / vw, h / vh) * zoom;
  return { s, dw: vw * s, dh: vh * s, ox: (w - vw * s) / 2, oy: (h - vh * s) / 2 };
}

export function toStage(lms: Pt[], vw: number, vh: number, w: number, h: number, zoom = 1): Pt[] {
  const c = cover(vw, vh, w, h, zoom);
  return lms.map((p) => ({ x: c.ox + (1 - p.x) * c.dw, y: c.oy + p.y * c.dh }));
}

/**
 * Two hands → by screen position (right of the mirrored view = the player's right hand); robust to label flips.
 * One hand → trust MediaPipe's label, which names the subject's hand for an un-mirrored frame.
 */
export function assignSides(raw: { pts: Pt[]; label: string }[]): Hand[] {
  if (raw.length >= 2) {
    const [a, b] = raw[0].pts[0].x > raw[1].pts[0].x ? [raw[0], raw[1]] : [raw[1], raw[0]];
    return [{ side: "right", pts: a.pts }, { side: "left", pts: b.pts }];
  }
  return raw.map((r) => ({ side: r.label === "Left" ? "left" : "right", pts: r.pts }));
}

const PALM = [0, 5, 9, 13, 17];
/** Palm center: stays put while the fingers pinch, so drumming doesn't bend the pitch. */
export function palm(pts: Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const i of PALM) {
    x += pts[i].x;
    y += pts[i].y;
  }
  return { x: x / PALM.length, y: y / PALM.length };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Hand roll off vertical (wrist → middle knuckle): 0 below 10°, 1 at 40°+. */
export function rollToVibrato(pts: Pt[]): number {
  const deg = (Math.abs(Math.atan2(pts[9].x - pts[0].x, pts[0].y - pts[9].y)) * 180) / Math.PI;
  return Math.min(Math.max((deg - 10) / 30, 0), 1);
}

export const PINCH_CLOSE = 0.25;
export const PINCH_OPEN = 0.4;
export const PINCH_COOLDOWN_MS = 120;

/** Thumb-index pinch with hysteresis + cooldown. Ratio is normalized by hand size, so camera distance doesn't matter. */
export class Pinch {
  closed = false;
  private lastFire = -Infinity;

  /** Returns true exactly once per open → closed transition. */
  update(pts: Pt[], nowMs: number): boolean {
    const r = dist(pts[4], pts[8]) / Math.max(dist(pts[0], pts[9]), 1e-6);
    if (!this.closed && r < PINCH_CLOSE) {
      this.closed = true;
      if (nowMs - this.lastFire >= PINCH_COOLDOWN_MS) {
        this.lastFire = nowMs;
        return true;
      }
    } else if (this.closed && r > PINCH_OPEN) {
      this.closed = false;
    }
    return false;
  }
}

/**
 * One Euro filter: heavy smoothing when the hand is still (kills landmark jitter), light when it moves fast (no lag).
 * Units are stage px and ms.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  private minCutoff = 1.2; // Hz at rest
  private beta = 0.012; // how fast the cutoff opens with speed (per px/s)
  private dCutoff = 1;

  filter(v: number, tMs: number): number {
    if (this.x === null || tMs - this.t > 250) {
      // first sample, or the hand was gone: start fresh instead of gliding from a stale point
      this.x = v;
      this.dx = 0;
      this.t = tMs;
      return v;
    }
    const dt = Math.max((tMs - this.t) / 1000, 1e-3);
    this.t = tMs;
    const a = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.dx += a(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

/** One Euro per landmark coordinate, for a whole hand. */
export class HandFilter {
  private f = Array.from({ length: 42 }, () => new OneEuro());
  apply(pts: Pt[], tMs: number): Pt[] {
    return pts.map((p, i) => ({ x: this.f[i * 2].filter(p.x, tMs), y: this.f[i * 2 + 1].filter(p.y, tMs) }));
  }
}

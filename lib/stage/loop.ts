import type { AudioEngine } from "@/lib/audio/engine";
import { BEATS_PER_BAR, type Looper } from "@/lib/audio/looper";
import type { InstrumentInput } from "@/lib/input";
import type { Lane } from "@/lib/music/scales";
import { assignSides, HandFilter, palm, Pinch, rollToVibrato, toStage, type Hand, type Pt, type Side } from "@/lib/vision/hands";
import type { HandTracker } from "@/lib/vision/tracker";
import { BONE, CAMERA_ZOOM, drawStage, TAPE, TRAIL_LEN, type Band, type DrawnHand, type Ring, type TrailPoint } from "./render";

/** Mutable settings React writes into and the loop reads every frame. `band` is written by the loop (layout). */
export type View = {
  lanes: Lane[];
  reducedMotion: boolean;
  mode: "mouse" | "webcam";
  band: Band;
  startedAt: number | null; // performance.now() when audio started: the lanes sweep in from here
};

type Deps = {
  canvas: HTMLCanvasElement;
  video: HTMLVideoElement;
  input: InstrumentInput;
  engine: AudioEngine;
  tracker: HandTracker;
  view: View;
  looper: Looper;
  root: HTMLElement; // holds the [data-hud] / [data-deck] / [data-note] nodes the loop writes into — telemetry never goes through React state
  header: HTMLElement; // lanes start below this…
  footer: HTMLElement; // …and end above this
};

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);
// Reel geometry in the deck's SVG viewBox (see TransportBar).
const REEL = { l: 110, r: 450, cy: 95, min: 28, max: 58 };
const packR = (full: number) => Math.sqrt(REEL.min ** 2 + (REEL.max ** 2 - REEL.min ** 2) * full); // tape length ∝ area

/** The single rAF loop. Nothing in here touches React state. Returns a stop function. */
export function startLoop({ canvas, video, input, engine, tracker, view, looper, root, header, footer }: Deps) {
  const ctx = canvas.getContext("2d")!;
  const font = getComputedStyle(document.body).getPropertyValue("--font-instrument-sans") || "system-ui";
  let w = 0;
  let h = 0;
  const ro = new ResizeObserver(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = canvas.getBoundingClientRect();
    // Only touch the canvas when its size really changed: assigning width wipes it and drops a frame.
    if (c.width !== w || c.height !== h || canvas.width !== Math.round(c.width * dpr)) {
      w = c.width;
      h = c.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const top = header.getBoundingClientRect().bottom - c.top + 8;
    const bottom = footer.getBoundingClientRect().top - c.top - 8;
    view.band = bottom - top > 120 ? { top, bottom } : { top: 0, bottom: h }; // too squashed (landscape phone): use the full height
  });
  for (const el of [canvas, header, footer]) ro.observe(el);

  let glow = new Float32Array(0);
  const cursorTrail: TrailPoint[] = [];
  const handTrail: Record<Side, TrailPoint[]> = { left: [], right: [] };
  const pinch: Record<Side, Pinch> = { left: new Pinch(), right: new Pinch() };
  const filters: Record<Side, HandFilter> = { left: new HandFilter(), right: new HandFilter() };
  const shown: Record<Side, Pt[] | null> = { left: null, right: null }; // what's drawn: eases toward the filtered hand every display frame
  let raw: Hand[] = []; // straight from the model: pinch reads these so drums never wait on smoothing
  // Fast moves blur the hand and MediaPipe drops it for a frame or two: hold the last good hand that long instead of cutting the note.
  const COAST_MS = 150;
  const lastGood: Record<Side, { pts: Pt[]; t: number } | null> = { left: null, right: null };
  let hands: Hand[] = []; // One Euro filtered: pitch, tone and drawing read these
  let lastVideoTime = -1;
  let inferMs = 0;
  let trackFps = 0;
  let lastDetect = 0;
  let lastHud = 0;
  let raf = 0;

  const one = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  let shownBars = 0; // the deck re-renders its [data-bar] blocks when the loop length changes
  const beatDot = one<HTMLElement>("[data-beat]");
  const playhead = one<HTMLElement>("[data-playhead]");
  const count = one<HTMLElement>("[data-count]");
  const packs = [one<SVGCircleElement>('[data-pack="supply"]'), one<SVGCircleElement>('[data-pack="takeup"]')];
  const hubs = [...root.querySelectorAll<SVGGElement>("[data-hub]")];
  const tape = one<SVGPathElement>("[data-tape]");
  const noteEl = one<HTMLElement>("[data-note]");
  const hzEl = one<HTMLElement>("[data-hz]");
  const vibEl = one<HTMLElement>("[data-vib]");
  const toneEl = one<HTMLElement>("[data-tone]");
  const vu = one<SVGGElement>("[data-vu]");
  let lastOrb: TrailPoint | null = null;
  let litBar = -2;
  let spin = 0;
  let spinVel = 0; // deg/s: eases toward its target like a tape motor, so the reels spin up and coast down
  let needle = 0; // smoothed VU level, 0..1
  let lastFrame = 0;
  let shownTone = -1;
  const rings: Ring[] = []; // drum hits ripple out from where they landed
  let shownLane: number | null | undefined;
  let shownVib = -1;
  // Nodes inside conditionally-rendered markup (the camera pill) come and go, so look them up on each write.
  const hud = (k: string, text: string) => root.querySelectorAll(`[data-hud="${k}"]`).forEach((el) => (el.textContent = text));

  const applyHands = (now: number) => {
    const right = hands.find((x) => x.side === "right");
    const left = hands.find((x) => x.side === "left");
    const { top, bottom } = view.band;
    const rawOf = (side: Side) => raw.find((x) => x.side === side)?.pts; // undefined while coasting: no drum from a held hand
    if (right) {
      input.pitchY = clamp01((palm(right.pts).y - top) / (bottom - top));
      input.vibrato = rollToVibrato(right.pts);
      const r = rawOf("right");
      if (r && pinch.right.update(r, now)) input.hits.push("kick");
    } else {
      input.pitchY = null; // engine's release grace absorbs single-frame dropouts
      input.vibrato = 0;
    }
    if (left) {
      input.expr = clamp01(1 - (palm(left.pts).y - top) / (bottom - top)); // same band as pitch, so the zoomed-out range still reaches both ends
      const l = rawOf("left");
      if (l && pinch.left.update(l, now)) input.hits.push("hat");
    }
  };

  const pushTrail = (trail: TrailPoint[], p: TrailPoint | null) => {
    if (p && !view.reducedMotion) trail.push(p);
    else trail.shift(); // let the tail fade out
    if (trail.length > TRAIL_LEN) trail.shift();
  };

  const drawDeck = (now: number, dt: number) => {
    const pos = looper.ready ? looper.position() : null;
    const bar = pos ? pos.bar : -1;
    const n = looper.bars;
    if (bar !== litBar || n !== shownBars) {
      root.querySelectorAll<HTMLElement>("[data-bar]").forEach((el, i) => (el.dataset.on = String(i === bar)));
      count.textContent = `${bar >= 0 ? bar + 1 : "–"} / ${n}`;
      litBar = bar;
      shownBars = n;
    }
    beatDot.style.opacity = pos ? String(view.reducedMotion ? 1 : (1 - pos.phase) * (pos.beat === 0 ? 1 : 0.5)) : "0";
    const beats = pos ? pos.bar * BEATS_PER_BAR + pos.beat + pos.phase : 0;
    const p = beats / (n * BEATS_PER_BAR);
    playhead.style.opacity = pos ? "1" : "0";
    playhead.style.left = `${p * 100}%`;
    const level = engine.level;
    // Reels: loop running → turn with the beat; live note → a slow monitor creep; otherwise coast to a stop.
    const target = view.reducedMotion ? 0 : pos ? (engine.bpm / 60) * 120 : engine.lane !== null ? 40 : 0;
    spinVel += (target - spinVel) * Math.min(1, dt * 2.5);
    spin = (spin + spinVel * dt) % 360;
    needle += (Math.min(1, Math.sqrt(level) * 1.4) - needle) * Math.min(1, dt * (level > needle ? 18 : 5)); // fast attack, slow fall
    vu.setAttribute("transform", `rotate(${-55 + needle * 110} 280 142)`);
    const rs = packR(1 - p);
    const rt = packR(p);
    packs[0].setAttribute("r", rs.toFixed(1));
    packs[1].setAttribute("r", rt.toFixed(1));
    // Tape leaves each pack low on its inner side, runs over two rollers and the head; it quivers while it moves and with the sound.
    const q = view.reducedMotion ? 0 : Math.sin(now * 0.031) * Math.min(spinVel / 240, 1) * 1.6 + Math.sin(now * 0.087) * needle * 2.2;
    tape.setAttribute(
      "d",
      `M${REEL.l + rs * 0.6} ${REEL.cy + rs * 0.8} Q182 ${147 + q} 220 150 L280 ${156 + q * 0.5} L340 150 Q386 ${142 - q} ${REEL.r - rt * 0.6} ${REEL.cy + rt * 0.8}`,
    );
    hubs[0].setAttribute("transform", `rotate(${spin} ${REEL.l} ${REEL.cy})`);
    hubs[1].setAttribute("transform", `rotate(${spin} ${REEL.r} ${REEL.cy})`);
  };

  const drawReadout = () => {
    const lane = engine.lane;
    if (lane !== shownLane) {
      shownLane = lane;
      const l = lane !== null ? view.lanes[lane] : null;
      noteEl.textContent = l ? l.name : "—";
      hzEl.textContent = l ? `${l.freq.toFixed(1)} Hz` : "Silent";
      if (l && !view.reducedMotion) noteEl.animate([{ transform: "translateY(10px)", opacity: 0.35 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    const tone = Math.round(input.expr * 100);
    if (tone !== shownTone) {
      shownTone = tone;
      toneEl.textContent = `Tone ${tone}%`;
    }
    const cents = lane !== null ? Math.round(input.vibrato * engine.sound.vibratoDepth) : 0;
    if (cents !== shownVib) {
      shownVib = cents;
      vibEl.textContent = cents ? `Vibrato ±${cents} cents` : "No vibrato";
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const webcam = view.mode === "webcam";

    // Only run inference on a new video frame (camera 30–60 fps, display ~60).
    // On a slow machine (inference over 12 ms) a 60 fps camera would eat the frame budget: cap detection at ~30 per second there.
    if (webcam && w && video.readyState >= 2 && video.currentTime !== lastVideoTime && (inferMs <= 12 || now - lastDetect >= 30)) {
      lastVideoTime = video.currentTime;
      const t0 = performance.now();
      const res = tracker.detect(video, now);
      inferMs = inferMs ? inferMs * 0.9 + (performance.now() - t0) * 0.1 : performance.now() - t0;
      if (lastDetect) trackFps = trackFps ? trackFps * 0.9 + (1000 / (now - lastDetect)) * 0.1 : 1000 / (now - lastDetect);
      lastDetect = now;
      raw = res
        ? assignSides(
            res.landmarks.map((l, i) => ({
              pts: toStage(l, video.videoWidth, video.videoHeight, w, h, CAMERA_ZOOM),
              label: res.handedness[i]?.[0]?.categoryName ?? "",
            })),
          )
        : [];
      hands = [];
      for (const side of ["left", "right"] as const) {
        const seen = raw.find((x) => x.side === side);
        if (seen) lastGood[side] = { pts: filters[side].apply(seen.pts, now), t: now };
        const g = lastGood[side];
        if (g && now - g.t <= COAST_MS) hands.push({ side, pts: g.pts });
        else lastGood[side] = null;
      }
      applyHands(now);
    } else if (!webcam) {
      raw = hands = [];
      lastGood.left = lastGood.right = null;
      lastDetect = 0;
    }

    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.1) : 0;
    lastFrame = now;
    engine.update(input, now);
    while (input.hits.length) {
      const kind = input.hits.pop()!;
      engine.hit(kind);
      if (!view.reducedMotion && w) {
        // Kick rings from the pitch point, hat from the left hand's pinch (or the cursor).
        const left = shown.left;
        const at = kind === "hat" && left ? { x: (left[4].x + left[8].x) / 2, y: (left[4].y + left[8].y) / 2 } : (lastOrb ?? { x: w / 2, y: (view.band.top + view.band.bottom) / 2 });
        rings.push({ ...at, t: now, rgb: kind === "hat" ? TAPE : BONE });
        if (rings.length > 6) rings.shift();
      }
    }
    while (rings.length && now - rings[0].t > 600) rings.shift();

    drawDeck(now, dt);
    drawReadout();

    if (now - lastHud > 250) {
      lastHud = now;
      hud("ms", webcam && inferMs ? `${inferMs.toFixed(1)} ms` : "—");
      hud("fps", webcam && lastDetect ? `${Math.round(trackFps)} fps` : "—");
      hud("hands", webcam ? `${hands.length} ${hands.length === 1 ? "hand" : "hands"}` : "—");
      hud("audio", engine.state);
    }
    if (!w || !h) return;

    const { lanes, reducedMotion, band } = view;
    if (glow.length !== lanes.length) glow = new Float32Array(lanes.length);
    const active = engine.lane;
    for (let i = 0; i < glow.length; i++) {
      const target = i === active ? 1 : 0;
      glow[i] = reducedMotion ? target : glow[i] + (target - glow[i]) * 0.15;
    }

    let orb: TrailPoint | null = null;
    const drawn: DrawnHand[] = [];
    const laneName = active !== null ? lanes[active].name : null;
    if (webcam) {
      for (const side of ["left", "right"] as const) {
        const target = hands.find((x) => x.side === side)?.pts ?? null;
        const prev = shown[side];
        // Camera frames come at ~30 fps; easing toward each one draws the hand at display rate instead of in steps.
        const pts = target && prev && !reducedMotion ? prev.map((p, i) => ({ x: p.x + (target[i].x - p.x) * 0.5, y: p.y + (target[i].y - p.y) * 0.5 })) : target;
        shown[side] = pts;
        pushTrail(handTrail[side], pts ? pts[8] : null);
        if (pts) drawn.push({ pts, pinched: pinch[side].closed, side, tag: side === "right" ? (laneName ? `Pitch ${laneName}` : "Pitch") : `Tone ${Math.round(input.expr * 100)}%` });
        if (pts && side === "right") orb = palm(pts);
      }
      cursorTrail.length = 0;
    } else {
      orb = input.pitchY !== null ? { x: input.expr * w, y: band.top + input.pitchY * (band.bottom - band.top) } : null;
      pushTrail(cursorTrail, orb);
      handTrail.left.length = handTrail.right.length = 0;
      shown.left = shown.right = null;
    }
    lastOrb = orb;

    drawStage(ctx, w, h, {
      lanes,
      glow,
      video: webcam ? video : null,
      hands: drawn,
      trails: webcam
        ? [
            { pts: handTrail.left, rgb: TAPE },
            { pts: handTrail.right, rgb: BONE },
          ]
        : [{ pts: cursorTrail, rgb: BONE }],
      orb,
      font,
      band,
      hz: w < 1280, // the big readout only shows from xl up
      rings,
      now,
      // Lanes sweep in once audio starts: 0 before, 1 when done.
      reveal: view.startedAt === null ? 0 : reducedMotion ? 1 : Math.min(1, (now - view.startedAt) / 1100),
    });
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
  };
}

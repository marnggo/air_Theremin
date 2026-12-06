"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { AudioEngine } from "@/lib/audio/engine";
import { Looper, type Phase } from "@/lib/audio/looper";
import { createInput } from "@/lib/input";
import { buildLanes, SCALE_NAMES, type ScaleName } from "@/lib/music/scales";
import SoundPanel, { DEFAULT_PLAYGROUND, type Playground } from "./SoundPanel";
import { startLoop, type View } from "@/lib/stage/loop";
import { HandTracker } from "@/lib/vision/tracker";
import CameraToggle, { type Mode } from "./CameraToggle";
import Hud, { Privacy } from "./Hud";
import TransportBar from "./TransportBar";
import UnlockOverlay from "./UnlockOverlay";

const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

// One instrument per page: the per-frame objects live outside React so nothing hot re-renders.
const engine = new AudioEngine();
const tracker = new HandTracker();
const looper = new Looper();
const input = createInput();
const view: View = { lanes: buildLanes("C Minor Pentatonic"), reducedMotion: false, mode: "mouse", band: { top: 0, bottom: 1 }, startedAt: null };

function cameraError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return "Camera permission denied. Mouse / touch mode still works.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera found. Mouse / touch mode still works.";
  if (name === "NotReadableError") return "Camera is in use by another app.";
  return `Couldn't start hand tracking${e instanceof Error && e.message ? `: ${e.message}` : "."}`;
}

export default function Instrument() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  const playPointer = useRef<number | null>(null); // the touch/pen pointer that plays pitch
  const [pg, setPg] = useState<Playground>({ ...DEFAULT_PLAYGROUND, scale: "C Minor Pentatonic", bpm: 110 });
  const [panel, setPanel] = useState(false);
  const { scale, bpm } = pg;
  const setScale = (s: ScaleName) => setPg((p) => ({ ...p, scale: s }));
  const [audio, setAudio] = useState<"locked" | "starting" | "running">("locked");
  const [mode, setMode] = useState<Mode>("mouse");
  const [progress, setProgress] = useState(0);
  const [backend, setBackend] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loopUi, setLoopUi] = useState<{ phase: Phase; hasLoop: boolean; bars: number; closing: boolean; canUndo: boolean }>({
    phase: "idle",
    hasLoop: false,
    bars: 8,
    closing: false,
    canUndo: false,
  });
  const reducedMotion = useReducedMotion() ?? false;
  const [hint, setHint] = useState<"wait" | "show" | "done">("wait"); // one-time pointer to the camera button
  const running = audio === "running";
  // The power-on moment: once audio starts, the chrome rises into place in order (the lanes sweep in on the canvas).
  const rise = (delay: number, y = 16) =>
    reducedMotion
      ? {}
      : {
          initial: { opacity: 0, y },
          animate: running ? { opacity: 1, y: 0 } : { opacity: 0, y },
          transition: { delay, duration: 0.7, ease: [0.2, 0.8, 0.2, 1] as const },
        };

  useEffect(() => {
    const video = videoRef.current!;
    const stop = startLoop({ canvas: canvasRef.current!, video, input, engine, tracker, view, looper, root: mainRef.current!, header: headerRef.current!, footer: footerRef.current! });
    looper.onChange = () => setLoopUi({ phase: looper.phase, hasLoop: looper.loop !== null, bars: looper.bars, closing: looper.closing, canUndo: looper.canUndo });
    return () => {
      stop();
      looper.onChange = () => {};
      tracker.stopCamera(video);
      view.mode = "mouse";
    };
  }, []);

  useEffect(() => {
    view.reducedMotion = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    view.lanes = buildLanes(scale, pg.octave);
    engine.setLanes(view.lanes);
  }, [scale, pg.octave]);

  useEffect(() => engine.setSound(pg.sound), [pg.sound]);

  useEffect(() => {
    if (running) engine.setBpm(bpm);
  }, [running, bpm]);

  useEffect(() => {
    looper.maxBars = pg.maxBars;
    looper.clickMode = pg.click;
    looper.setLoopVolume(pg.loopVolume <= 0 ? -Infinity : 20 * Math.log10(pg.loopVolume));
    looper.onChange();
  }, [pg.maxBars, pg.click, pg.loopVolume, running]);

  useEffect(() => {
    if (!running || mode !== "mouse" || hint !== "wait") return;
    const t = setTimeout(() => setHint("show"), 1600);
    return () => clearTimeout(t);
  }, [running, mode, hint]);

  useEffect(() => {
    if (hint !== "show") return;
    const t = setTimeout(() => setHint("done"), 12000);
    return () => clearTimeout(t);
  }, [hint]);
  const showHint = hint === "show" && mode === "mouse";

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);

  useEffect(() => {
    // Space is the hat everywhere; swallow keyup too so a focused button doesn't also activate.
    // R / P / U drive the looper, except while typing into a form control.
    const down = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches("input, select, textarea");
      if (!typing && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && looper.ready) {
        const k = e.key.toLowerCase();
        if (k === "r") return void (looper.phase === "recording" ? looper.close() : looper.record());
        if (k === "p") return void (looper.phase === "idle" ? looper.play() : looper.stop());
        if (k === "u") return void looper.undo();
      }
      if (e.code !== "Space") return;
      e.preventDefault();
      if (!e.repeat) input.hits.push("hat");
    };
    const up = (e: KeyboardEvent) => e.code === "Space" && e.preventDefault();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const start = async () => {
    setAudio("starting");
    try {
      await engine.start();
      await looper.init(engine);
      view.startedAt = performance.now();
      setAudio("running");
    } catch {
      setAudio("locked");
    }
  };

  const changeBpm = (b: number) => setPg((p) => ({ ...p, bpm: b }));

  const switchToMouse = () => {
    tracker.stopCamera(videoRef.current);
    view.mode = "mouse";
    input.pitchY = null;
    setMode("mouse");
  };

  const switchToWebcam = async () => {
    if (mode !== "mouse") return;
    setHint("done");
    input.pitchY = null; // silence the live note now: the pointer was last over the top-right corner, a high note
    playPointer.current = null;
    setMode("loading");
    setError(null);
    try {
      await tracker.startCamera(videoRef.current!);
      await tracker.load((p) => setProgress((prev) => (Math.round(p * 100) === Math.round(prev * 100) ? prev : p)));
      setBackend(tracker.delegate);
      input.pitchY = null;
      view.mode = "webcam";
      setMode("webcam");
    } catch (e) {
      switchToMouse();
      setError(cameraError(e));
    }
  };

  const setFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (view.mode === "webcam" || mode === "loading") return; // hands own pitch + expression (and nothing plays while the camera starts); clicks still drum
    const r = e.currentTarget.getBoundingClientRect();
    const { top, bottom } = view.band; // lanes sit between the header and the deck
    input.pitchY = clamp01((e.clientY - r.top - top) / (bottom - top));
    input.expr = clamp01((e.clientX - r.left) / r.width);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse") {
      setFromPointer(e);
      if (e.button === 0) input.hits.push("kick");
    } else if (playPointer.current === null) {
      playPointer.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setFromPointer(e);
    } else {
      input.hits.push("kick"); // second finger = drum (D4)
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" || e.pointerId === playPointer.current) setFromPointer(e);
  };

  const onPointerEnd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "mouse" ? e.type === "pointerleave" : e.pointerId === playPointer.current) {
      playPointer.current = null;
      if (view.mode !== "webcam") input.pitchY = null;
    }
  };

  return (
    <main ref={mainRef} className="relative h-full w-full select-none">
      <video ref={videoRef} className="hidden" playsInline muted />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 size-full touch-none cursor-crosshair"
        aria-label="Instrument stage: vertical position sets pitch, horizontal sets tone and volume"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onPointerLeave={onPointerEnd}
      />

      <header
        ref={headerRef}
        className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 pt-5 sm:px-12 sm:pt-10"
      >
        <motion.div {...rise(0.05, -12)} className="flex items-center gap-3 sm:gap-4">
          <svg viewBox="0 0 44 22" className="h-[18px] w-9 shrink-0 sm:h-[22px] sm:w-11" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            <circle cx="11" cy="11" r="9.5" />
            <circle cx="33" cy="11" r="9.5" />
            <circle cx="11" cy="11" r="2.5" fill="currentColor" />
            <circle cx="33" cy="11" r="2.5" fill="currentColor" />
            <path d="M11 1.5h22" />
          </svg>
          <div className="sm:border-l sm:border-line sm:pl-4">
            <h1 className="text-sm font-medium whitespace-nowrap">Air Theremin</h1>
            {/* What each hand (or axis) does, coloured like its trail on the stage: bone = pitch, tape = tone. */}
            <p className="mt-0.5 hidden items-center gap-x-3.5 text-xs whitespace-nowrap text-ash sm:flex">
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-bone" aria-hidden />
                {mode === "webcam" ? "Right hand: pitch" : "Up and down: pitch"}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-tape" aria-hidden />
                {mode === "webcam" ? "Left hand: tone" : "Left and right: tone"}
              </span>
              <span>{mode === "webcam" ? "Pinch: drums" : "Click: drum"}</span>
            </p>
          </div>
        </motion.div>

        <motion.label {...rise(0.15, 0)} className="pointer-events-auto order-last flex basis-full flex-col items-start lg:absolute lg:top-10 lg:left-1/2 lg:basis-auto lg:-translate-x-1/2 lg:items-center">
          <span className="hidden text-xs text-ash lg:block">Scale</span>
          <span className="relative inline-flex items-center">
            <select
              aria-label="Scale"
              value={scale}
              onChange={(e) => setScale(e.target.value as ScaleName)}
              className="cursor-pointer appearance-none rounded bg-transparent py-0.5 pr-6 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone"
            >
              {SCALE_NAMES.map((name) => (
                <option key={name} value={name} className="bg-panel text-bone">
                  {name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-0 size-3.5 text-ash" strokeWidth={1.75} aria-hidden />
          </span>
        </motion.label>

        <motion.div {...rise(0.25, -12)} className="pointer-events-auto relative flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPanel((o) => !o)}
            aria-expanded={panel}
            className="flex h-10 items-center gap-2 rounded-full border border-line bg-panel px-3.5 text-[13px] font-medium transition-colors hover:border-ash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone sm:h-12 sm:px-4"
          >
            <SlidersHorizontal className="size-4 text-tape" strokeWidth={1.75} aria-hidden />
            Sound
          </button>
          <CameraToggle mode={mode} progress={progress} attention={showHint} onMouse={switchToMouse} onWebcam={switchToWebcam} />
          <AnimatePresence>
            {showHint && (
              <motion.div
                role="note"
                className="absolute top-full right-0 z-20 mt-3 flex w-64 items-start gap-2 rounded-xl border border-tape/50 bg-panel p-3 pr-2 text-[13px] leading-snug shadow-[0_12px_40px_rgb(0_0_0/0.5)]"
                initial={{ opacity: 0, y: reducedMotion ? 0 : -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reducedMotion ? 0 : -8 }}
              >
                <span className="absolute -top-1.5 right-10 size-3 rotate-45 border-t border-l border-tape/50 bg-panel" aria-hidden />
                <p>
                  Play with your hands: turn on the camera. Your right hand sets the pitch, your left hand the tone.
                </p>
                <button
                  type="button"
                  onClick={() => setHint("done")}
                  aria-label="Dismiss"
                  className="grid size-6 shrink-0 place-items-center rounded-full text-ash hover:text-bone focus-visible:outline-2 focus-visible:outline-bone"
                >
                  <X className="size-3.5" strokeWidth={1.75} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </header>

      <footer
        ref={footerRef}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 px-5 pb-5 sm:pb-8 xl:grid xl:grid-cols-[1fr_auto_1fr] xl:items-end xl:px-12 xl:pb-12"
      >
        <AnimatePresence>
          {error && (
            <motion.div
              role="alert"
              className="absolute inset-x-0 bottom-full mx-auto mb-4 w-fit max-w-[90vw] rounded-lg border border-rec/40 bg-panel px-4 py-2.5 text-sm"
              initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div {...rise(0.35)} className="hidden xl:block" aria-hidden>
          <p data-note className="text-7xl leading-none font-medium tracking-[-0.04em]">
            —
          </p>
          <p data-hz className="mt-2 text-sm text-bone/70 tabular-nums">
            Silent
          </p>
          <p data-vib className="text-sm text-ash">
            No vibrato
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-tape tabular-nums">
            <span className="size-1.5 rounded-full bg-tape" />
            <span data-tone>Tone 60%</span>
          </p>
        </motion.div>

        <motion.div {...rise(0.2, 40)} className="pointer-events-auto">
          <TransportBar
            phase={loopUi.phase}
            hasLoop={loopUi.hasLoop}
            bars={loopUi.bars}
            closing={loopUi.closing}
            canUndo={loopUi.canUndo}
            onClose={() => looper.close()}
            onUndo={() => looper.undo()}
            ready={audio === "running"}
            bpm={bpm}
            onBpm={changeBpm}
            onRecord={() => void looper.record()}
            onPlayStop={() => (looper.phase === "idle" ? looper.play() : looper.stop())}
            onClear={() => looper.clear()}
            onExport={() => looper.exportWav(bpm)}
          />
        </motion.div>

        <motion.div {...rise(0.45)} className="hidden xl:block xl:justify-self-end">
          <Hud backend={backend} />
        </motion.div>
        <Privacy className="xl:hidden" />
      </footer>

      <SoundPanel open={panel} onClose={() => setPanel(false)} value={pg} onChange={setPg} loopLocked={loopUi.hasLoop || loopUi.phase !== "idle"} />

      <UnlockOverlay show={audio !== "running"} starting={audio === "starting"} onStart={start} />
    </main>
  );
}


"use client";

import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Dices, RotateCcw, X } from "lucide-react";
import clsx from "clsx";
import { DEFAULT_SOUND, INSTRUMENT_NAMES, type InstrumentName, type Sound } from "@/lib/audio/engine";
import { MAX_BAR_CHOICES, type Click } from "@/lib/audio/looper";
import { SCALE_NAMES, type ScaleName } from "@/lib/music/scales";

export type Playground = {
  sound: Sound;
  scale: ScaleName;
  octave: number;
  bpm: number;
  maxBars: number;
  click: Click;
  loopVolume: number; // 0..1
};

export const DEFAULT_PLAYGROUND: Omit<Playground, "scale" | "bpm"> = { sound: DEFAULT_SOUND, octave: 0, maxBars: 8, click: "record", loopVolume: 0.85 };

// Each instrument is shown as one cycle of its wave, drawn in a 48×20 box.
const WAVES: Record<InstrumentName, string> = {
  "Tape lead": "M2 16L14 4V16L26 4V16L38 4V16L46 8",
  Theremin: "M2 10C6 2 10 2 14 10S22 18 26 10 34 2 38 10 46 18 46 10",
  Chiptune: "M2 16V4H12V16H22V4H32V16H42V4H46",
  "Glass bell": "M2 10C4 1 6 1 8 10S12 17 14 10 18 4 20 10 24 14 26 10 30 7 32 10 38 12 46 10",
  Organ: "M2 16L8 4L14 16L20 4L26 16L32 4L38 16L44 4",
  "Wobble pad": "M2 16V4H5V16H14V4H20V16H26V4H35V16H38V4H46",
};

const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone";
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
const rnd = (lo: number, hi: number, step = 0.01) => Math.round((lo + Math.random() * (hi - lo)) / step) * step;

function Slider({
  label,
  value,
  min,
  max,
  step,
  show,
  disabled,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  disabled?: boolean;
  hint?: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className={clsx("block", disabled && "opacity-55")}>
      <span className="flex items-baseline justify-between text-[13px]">
        {label}
        <output className="text-xs text-ash tabular-nums">{show(value)}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={show(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className={clsx("mt-1.5 h-6 w-full cursor-pointer accent-tape disabled:cursor-not-allowed", ring)}
      />
      {hint && <span className="text-xs text-ash">{hint}</span>}
    </label>
  );
}

function Choice<T extends string | number>({
  legend,
  options,
  value,
  show = String,
  disabled,
  hint,
  onChange,
}: {
  legend: string;
  options: readonly T[];
  value: T;
  show?: (v: T) => string;
  disabled?: boolean;
  hint?: string;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset disabled={disabled} className={clsx(disabled && "opacity-55")}>
      <legend className="text-[13px]">{legend}</legend>
      <div className="mt-1.5 flex rounded-lg border border-line p-0.5">
        {options.map((o) => (
          <label
            key={o}
            className="relative flex-1 cursor-pointer rounded-md px-1 py-1.5 text-center text-xs tabular-nums text-ash transition-colors has-checked:bg-bone has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-bone hover:text-bone has-checked:hover:text-ink"
          >
            <input type="radio" name={legend} className="sr-only" checked={o === value} onChange={() => onChange(o)} />
            {show(o)}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-ash">{hint}</p>}
    </fieldset>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * The playground drawer. Non-modal: it sits over the right edge so you can keep playing while you turn knobs.
 */
export default function SoundPanel({
  open,
  onClose,
  value,
  onChange,
  loopLocked,
}: {
  open: boolean;
  onClose: () => void;
  value: Playground;
  onChange: (p: Playground) => void;
  loopLocked: boolean; // a loop exists: tempo and length are fixed until it's cleared
}) {
  const reduced = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const { sound } = value;
  const set = (patch: Partial<Playground>) => onChange({ ...value, ...patch });
  const setSound = (patch: Partial<Sound>) => set({ sound: { ...sound, ...patch } });

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);

  const surprise = () =>
    onChange({
      ...value,
      scale: pick(SCALE_NAMES),
      octave: pick([-1, 0, 0, 1]),
      sound: {
        instrument: pick(INSTRUMENT_NAMES),
        volume: sound.volume,
        glide: rnd(0, 0.3),
        reverb: rnd(0.05, 0.7),
        echo: rnd(0, 0.5),
        echoRepeats: rnd(0.1, 0.7),
        vibratoSpeed: rnd(3, 9, 0.5),
        vibratoDepth: rnd(15, 80, 5),
        drums: sound.drums,
      },
      ...(loopLocked ? {} : { bpm: rnd(80, 140, 1) }),
    });

  const reset = () => onChange({ ...value, ...DEFAULT_PLAYGROUND, maxBars: loopLocked ? value.maxBars : 8, scale: "C Minor Pentatonic", bpm: loopLocked ? value.bpm : 110 });

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-label="Sound settings"
          className="absolute top-0 right-0 bottom-0 z-30 flex w-[min(360px,100vw)] flex-col border-l border-line bg-panel/95 shadow-[-24px_0_60px_rgb(0_0_0/0.45)] backdrop-blur outline-none"
          initial={{ x: reduced ? 0 : 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: reduced ? 0 : 40, opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
            <h2 className="text-sm font-medium">Sound</h2>
            <div className="flex items-center gap-1">
              <button type="button" onClick={surprise} className={clsx("flex h-8 items-center gap-1.5 rounded-full bg-tape px-3 text-xs font-medium text-ink hover:bg-[#c29d63]", ring)}>
                <Dices className="size-3.5" strokeWidth={2} aria-hidden />
                Surprise me
              </button>
              <button type="button" onClick={reset} aria-label="Reset sound settings" title="Reset" className={clsx("grid size-8 place-items-center rounded-full text-ash hover:text-bone", ring)}>
                <RotateCcw className="size-4" strokeWidth={1.75} />
              </button>
              <button type="button" onClick={onClose} aria-label="Close sound settings" title="Close (Esc)" className={clsx("grid size-8 place-items-center rounded-full text-ash hover:text-bone", ring)}>
                <X className="size-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-7 overflow-y-auto px-5 py-5">
            <fieldset>
              <legend className="text-[13px]">Instrument</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {INSTRUMENT_NAMES.map((name) => (
                  <label
                    key={name}
                    className="group flex cursor-pointer flex-col gap-2 rounded-lg border border-line p-2.5 text-xs transition-colors hover:border-ash has-checked:border-tape has-checked:bg-tape/10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bone"
                  >
                    <input type="radio" name="instrument" className="sr-only" checked={sound.instrument === name} onChange={() => setSound({ instrument: name })} />
                    <svg viewBox="0 0 48 20" className="h-5 w-12 text-ash group-has-checked:text-tape" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
                      <path d={WAVES[name]} />
                    </svg>
                    {name}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="space-y-4">
              <label className="block">
                <span className="text-[13px]">Scale</span>
                <select
                  value={value.scale}
                  onChange={(e) => set({ scale: e.target.value as ScaleName })}
                  className={clsx("mt-1.5 w-full cursor-pointer rounded-lg border border-line bg-panel px-2.5 py-2 text-sm", ring)}
                >
                  {SCALE_NAMES.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <Choice legend="Octave" options={[-2, -1, 0, 1, 2] as const} value={value.octave as -2} show={(o) => (o > 0 ? `+${o}` : String(o))} onChange={(octave) => set({ octave })} />
              <Slider label="Volume" value={sound.volume} min={0} max={1} step={0.01} show={pct} onChange={(volume) => setSound({ volume })} />
              <Slider label="Glide between notes" value={sound.glide} min={0} max={0.4} step={0.01} show={(v) => (v ? `${Math.round(v * 1000)} ms` : "Off")} onChange={(glide) => setSound({ glide })} />
            </div>

            <div className="space-y-4">
              <h3 className="text-[13px] text-ash">Effects</h3>
              <Slider label="Reverb" value={sound.reverb} min={0} max={1} step={0.01} show={pct} onChange={(reverb) => setSound({ reverb })} />
              <Slider label="Echo" value={sound.echo} min={0} max={0.8} step={0.01} show={pct} onChange={(echo) => setSound({ echo })} />
              <Slider label="Echo repeats" value={sound.echoRepeats} min={0} max={0.85} step={0.01} show={pct} onChange={(echoRepeats) => setSound({ echoRepeats })} />
              <Slider label="Vibrato speed" value={sound.vibratoSpeed} min={1} max={12} step={0.5} show={(v) => `${v} Hz`} onChange={(vibratoSpeed) => setSound({ vibratoSpeed })} />
              <Slider label="Vibrato depth" value={sound.vibratoDepth} min={0} max={100} step={5} show={(v) => `±${v} cents`} onChange={(vibratoDepth) => setSound({ vibratoDepth })} />
              <Slider label="Drums" value={sound.drums} min={0} max={1} step={0.01} show={pct} onChange={(drums) => setSound({ drums })} />
            </div>

            <div className="space-y-4">
              <h3 className="text-[13px] text-ash">Loop</h3>
              <Slider
                label="Tempo"
                value={value.bpm}
                min={60}
                max={180}
                step={1}
                show={(v) => `${v} bpm`}
                disabled={loopLocked}
                hint={loopLocked ? "Clear the loop to change tempo" : undefined}
                onChange={(bpm) => set({ bpm })}
              />
              <Choice
                legend="Longest take"
                options={MAX_BAR_CHOICES}
                value={value.maxBars as 8}
                show={(b) => `${b} bar${b > 1 ? "s" : ""}`}
                disabled={loopLocked}
                hint={loopLocked ? "Clear the loop to change its length" : "Press Loop it to close sooner"}
                onChange={(maxBars) => set({ maxBars })}
              />
              <Choice
                legend="Metronome"
                options={["record", "always", "off"] as const}
                value={value.click}
                show={(c) => ({ record: "When recording", always: "Always", off: "Off" })[c]}
                onChange={(click) => set({ click })}
              />
              <Slider label="Loop volume" value={value.loopVolume} min={0} max={1} step={0.01} show={pct} onChange={(loopVolume) => set({ loopVolume })} />
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

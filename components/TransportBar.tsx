"use client";

import { Download, Play, Repeat, Square, Trash2, Undo2 } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import clsx from "clsx";
import type { Phase } from "@/lib/audio/looper";

export const BPMS = [90, 110, 128] as const;

const round =
  "grid shrink-0 place-items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone disabled:cursor-not-allowed";
// Always readable: bone on graphite. Disabled dims the ring, never the whole control into the background.
const small = clsx(round, "size-11 border-ash/70 bg-panel text-bone enabled:hover:border-bone enabled:hover:bg-graphite disabled:border-line disabled:text-ash");

/** A deck button with its name printed under it, like the labels on a tape machine. */
function Labelled({ label, keyHint, children }: { label: string; keyHint?: string; children: React.ReactNode }) {
  return (
    <div className="flex w-16 flex-col items-center gap-1.5">
      <div className="grid h-15 place-items-center">{children}</div>
      <span className="flex items-center gap-1 text-[11px] leading-none whitespace-nowrap text-bone/85" aria-hidden>
        {label}
        {keyHint && <kbd className="rounded border border-line px-1 py-px font-sans text-[10px] text-ash">{keyHint}</kbd>}
      </span>
    </div>
  );
}

type Props = {
  phase: Phase;
  hasLoop: boolean;
  bars: number; // loop length, or the longest take while there's no loop
  closing: boolean;
  canUndo: boolean;
  ready: boolean;
  bpm: number;
  onBpm: (bpm: number) => void;
  onRecord: () => void;
  onClose: () => void;
  onUndo: () => void;
  onPlayStop: () => void;
  onClear: () => void;
  onExport: () => void;
};

function status(phase: Phase, hasLoop: boolean, bars: number, closing: boolean) {
  if (phase === "countin") return "Count-in: one bar";
  if (closing) return "Looping from the next bar";
  if (phase === "recording") return `${hasLoop ? "Overdubbing" : "Recording"}. Press Loop it to close at the next bar`;
  if (phase === "playing") return `Playing a ${bars}-bar loop`;
  return hasLoop ? "Loop stopped" : `Press Record and play. Loop it whenever you like, up to ${bars} bars`;
}

/**
 * The 8-bar looper drawn as a tape deck. Static markup: the rAF loop (lib/stage/loop.ts) winds the reels,
 * moves the playhead, swings the VU needle, lights the [data-bar] blocks and writes the bar counter — no per-beat re-render.
 */
export default function TransportBar({ phase, hasLoop, bars, closing, canUndo, ready, bpm, onBpm, onRecord, onClose, onUndo, onPlayStop, onClear, onExport }: Props) {
  const busy = phase === "countin" || phase === "recording";
  const recording = phase === "recording";
  const tempoLocked = hasLoop || phase !== "idle";
  const nextBpm = BPMS[(BPMS.indexOf(bpm as (typeof BPMS)[number]) + 1) % BPMS.length];
  const recordName = recording ? "Loop it" : phase === "countin" ? "Count-in" : hasLoop ? "Overdub" : "Record";
  const recordLabel = recording ? "Loop it: close the take at the next bar" : hasLoop ? "Overdub a new layer" : "Record";
  const stopName = phase === "idle" ? "Play" : recording || phase === "countin" ? "Cancel" : "Stop";
  const stopLabel = phase === "idle" ? "Play loop" : recording || phase === "countin" ? "Stop and discard this take" : "Stop";
  const press = useReducedMotion() ? {} : { whileTap: { scale: 0.9 }, transition: { type: "spring" as const, stiffness: 600, damping: 22 } };

  return (
    <div role="group" aria-label="Loop recorder" data-phase={phase} className="group flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div className="flex items-start gap-1">
        <Labelled label="Clear">
          <button type="button" onClick={onClear} disabled={!hasLoop && phase === "idle"} aria-label="Clear loop" title="Clear loop" className={small}>
            <Trash2 className="size-4" strokeWidth={1.75} />
          </button>
        </Labelled>
        <Labelled label="Undo" keyHint="U">
          <button type="button" onClick={onUndo} disabled={!canUndo} aria-label="Undo last layer" aria-keyshortcuts="U" title="Undo last layer (U)" className={small}>
            <Undo2 className="size-4" strokeWidth={1.75} />
          </button>
        </Labelled>
        <Labelled label={recordName} keyHint="R">
          <motion.button
            {...press}
            type="button"
            onClick={recording ? onClose : onRecord}
            disabled={!ready || phase === "countin" || closing}
            aria-label={recordLabel}
            aria-keyshortcuts="R"
            title={`${recordLabel} (R)`}
            className={clsx(
              round,
              "relative size-15",
              recording ? "border-rec bg-rec text-ink enabled:hover:bg-[#f0563e]" : "border-rec/70 bg-panel enabled:hover:border-rec",
            )}
          >
            {recording && !closing && <span className="absolute inset-0 rounded-full border border-rec motion-safe:animate-ping" aria-hidden />}
            {recording ? (
              <Repeat className="size-5" strokeWidth={2} />
            ) : (
              <span className={clsx("size-4 rounded-full bg-rec shadow-[0_0_16px_var(--color-rec)]", busy && "motion-safe:animate-pulse", !ready && "opacity-35")} />
            )}
          </motion.button>
        </Labelled>
      </div>

      <div className="order-first flex basis-full flex-col items-center gap-3 sm:order-none sm:basis-auto">
        <div className="relative aspect-[560/190] w-[min(560px,calc(100vw-40px))] sm:w-[clamp(300px,36vw,560px)]">
          <svg viewBox="0 0 560 190" className="absolute inset-0 size-full" aria-hidden>
            <rect x=".5" y=".5" width="559" height="189" rx="94.5" fill="#161514" fillOpacity=".85" stroke="var(--color-line)" />
            {/* Recording: the shell outline goes red and breathes. */}
            <rect
              x=".5"
              y=".5"
              width="559"
              height="189"
              rx="94.5"
              fill="none"
              stroke="var(--color-rec)"
              strokeWidth="1.5"
              className="opacity-0 transition-opacity duration-300 group-data-[phase=recording]:opacity-100 motion-safe:group-data-[phase=recording]:animate-pulse"
            />
            {/* VU meter: the loop swings the needle with the output level. */}
            <path d="M255.4 124.8a30 30 0 0 1 49.2 0" fill="none" stroke="var(--color-bone)" strokeOpacity=".45" strokeWidth="1.5" />
            <path d="M304.6 124.8a30 30 0 0 1 4.7 10.6" fill="none" stroke="var(--color-rec)" strokeWidth="2" />
            <path d="M255.4 124.8L251.3 121.9 M266.1 115.4L263.8 111.0 M280.0 112.0L280.0 107.0 M293.9 115.4L296.2 111.0 M304.6 124.8L308.7 121.9" stroke="var(--color-bone)" strokeOpacity=".45" strokeLinecap="round" />
            <g data-vu transform="rotate(-55 280 142)">
              <path d="M280 142v-27" stroke="var(--color-tape)" strokeWidth="1.75" strokeLinecap="round" />
            </g>
            <circle cx="280" cy="142" r="2.5" fill="var(--color-bone)" />
            {[110, 450].map((cx, i) => (
              <g key={cx}>
                <circle cx={cx} cy="95" r="75" fill="none" stroke="var(--color-bone)" strokeOpacity=".28" />
                <circle data-pack={i ? "takeup" : "supply"} cx={cx} cy="95" r={i ? 28 : 58} fill="#d9d5cb" />
                <g data-hub>
                  <circle cx={cx} cy="95" r="21" fill="#141312" stroke="var(--color-bone)" strokeOpacity=".35" />
                  <circle cx={cx} cy="95" r="3" fill="var(--color-bone)" />
                  <path
                    d={`M${cx} 77v7M${cx + 15.6} 104l-6-3.5M${cx - 15.6} 104l6-3.5`}
                    stroke="var(--color-bone)"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </g>
              </g>
            ))}
            <path data-tape d="M144.8 141.4 L220 150 L280 156 L340 150 L433.2 117.4" fill="none" stroke="var(--color-tape)" strokeWidth="1.5" />
            {[220, 340].map((x) => (
              <circle key={x} cx={x} cy="150" r="7" fill="#161514" stroke="var(--color-bone)" strokeOpacity=".6" />
            ))}
            <rect x="272" y="150" width="16" height="12" rx="1" fill="var(--color-bone)" />
            <path d="M280 162v18" stroke="var(--color-bone)" strokeOpacity=".5" />
          </svg>
          <div className="absolute inset-x-0 top-[19%] flex flex-col items-center">
            <span data-count className="text-[22px] leading-none tracking-tight tabular-nums sm:text-[30px]">
              – / {bars}
            </span>
            <span className="mt-1.5 flex items-center gap-1.5 text-[11px] text-ash sm:text-xs">
              Bar
              <span data-beat className="size-1 rounded-full bg-bone opacity-0" />
              <button
                type="button"
                onClick={() => onBpm(nextBpm)}
                disabled={tempoLocked}
                aria-label={`Tempo ${bpm} bpm. Switch to ${nextBpm} bpm`}
                title={tempoLocked ? "Clear the loop to change tempo" : `Switch to ${nextBpm} bpm`}
                className="rounded px-1 tabular-nums underline decoration-line underline-offset-4 transition-colors focus-visible:outline-2 focus-visible:outline-bone enabled:hover:text-bone enabled:hover:decoration-ash disabled:no-underline"
              >
                {bpm} bpm
              </button>
            </span>
          </div>
        </div>

        <div className="relative w-full px-[4%]" aria-hidden>
          <div className="flex gap-1">
            {Array.from({ length: bars }, (_, i) => (
              <span
                key={i}
                data-bar={i}
                className={clsx(
                  "h-[3px] flex-1 rounded-full transition-colors duration-75",
                  hasLoop ? "bg-bone/35" : "bg-bone/15",
                  "data-[on=true]:bg-bone",
                  "group-data-[phase=recording]:data-[on=true]:bg-rec",
                  "group-data-[phase=countin]:data-[on=true]:bg-tape",
                )}
              />
            ))}
          </div>
          <div className="absolute inset-x-[4%] -top-1.5">
            <span data-playhead className="absolute h-4 w-px bg-bone opacity-0" />
          </div>
        </div>
        <p
          aria-live="polite"
          className={clsx("text-xs", phase === "recording" ? "text-rec" : phase === "countin" ? "text-tape" : "text-ash")}
        >
          {status(phase, hasLoop, bars, closing)}
        </p>
      </div>

      <div className="flex items-start gap-1">
        <Labelled label={stopName} keyHint="P">
          <motion.button
            {...press}
            type="button"
            onClick={onPlayStop}
            disabled={!ready || (phase === "idle" && !hasLoop)}
            aria-label={stopLabel}
            aria-keyshortcuts="P"
            title={`${stopLabel} (P)`}
            className={clsx(round, "size-15 border-bone bg-bone text-ink enabled:hover:bg-white disabled:border-line disabled:bg-panel disabled:text-ash")}
          >
            {phase === "idle" ? <Play className="size-5 fill-current" strokeWidth={1.5} /> : <Square className="size-4 fill-current" strokeWidth={1.5} />}
          </motion.button>
        </Labelled>
        <Labelled label="Save WAV">
          <button type="button" onClick={onExport} disabled={!hasLoop} aria-label="Save loop as WAV" title="Save loop as WAV" className={small}>
            <Download className="size-4" strokeWidth={1.75} />
          </button>
        </Labelled>
      </div>
    </div>
  );
}

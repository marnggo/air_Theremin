"use client";

import { Camera, LoaderCircle, MousePointer2, Power } from "lucide-react";
import clsx from "clsx";

export type Mode = "mouse" | "loading" | "webcam";

const ring = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bone";

/**
 * Input pill. With the mouse it leads with a labelled "Play with your hands" button, so the camera mode is hard to miss;
 * with the camera on it shows the hand count and a round button to turn the camera off.
 */
export default function CameraToggle({
  mode,
  progress,
  attention,
  onMouse,
  onWebcam,
}: {
  mode: Mode;
  progress: number;
  attention: boolean; // ping the camera button (first visit hint)
  onMouse: () => void;
  onWebcam: () => void;
}) {
  if (mode === "mouse") {
    return (
      <div className="flex items-center gap-3 rounded-full border border-line bg-panel p-1 text-[13px] whitespace-nowrap sm:p-1.5 sm:pl-4">
        <span className="hidden items-center gap-2 text-ash sm:flex">
          <MousePointer2 className="size-4" strokeWidth={1.75} aria-hidden />
          Mouse
        </span>
        <button
          type="button"
          onClick={onWebcam}
          aria-label="Play with your hands (turns on the webcam)"
          className={clsx(
            "group relative flex h-8 items-center gap-2 rounded-full bg-tape px-3.5 font-medium text-ink transition-[background-color,transform] hover:bg-[#c29d63] active:scale-95 sm:h-9",
            ring,
          )}
        >
          {attention && <span className="absolute inset-0 rounded-full ring-2 ring-tape motion-safe:animate-ping" aria-hidden />}
          <Camera className="size-4 transition-transform group-hover:-rotate-12" strokeWidth={2} aria-hidden />
          <span className="sm:hidden">Use camera</span>
          <span className="hidden sm:inline">Play with your hands</span>
        </button>
      </div>
    );
  }

  const webcam = mode === "webcam";
  return (
    <div className="flex items-center gap-2.5 rounded-full border border-line bg-panel py-1 pr-1 pl-3.5 text-[13px] whitespace-nowrap sm:py-1.5 sm:pr-1.5 sm:pl-4">
      {webcam ? (
        <>
          <span className="relative flex size-2" aria-hidden>
            <span className="absolute inset-0 rounded-full bg-rec motion-safe:animate-ping" />
            <span className="relative size-2 rounded-full bg-rec" />
          </span>
          <Camera className="size-4" strokeWidth={1.75} aria-hidden />
          <span className="font-medium">Webcam</span>
          <span data-hud="hands" className="hidden text-ash tabular-nums sm:inline">
            —
          </span>
        </>
      ) : (
        <>
          <LoaderCircle className="size-4 motion-safe:animate-spin" strokeWidth={1.75} aria-hidden />
          <span className="font-medium tabular-nums" role="status">
            {progress < 1 ? `Loading ${Math.round(progress * 100)}%` : "Warming up"}
          </span>
        </>
      )}
      <button
        type="button"
        onClick={onMouse}
        disabled={!webcam}
        aria-label="Turn camera off and use mouse or touch"
        title="Turn camera off"
        className={clsx("grid size-8 place-items-center rounded-full border border-line bg-[#242220] transition-colors enabled:hover:border-ash disabled:opacity-40 sm:size-9", ring)}
      >
        <Power className="size-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}

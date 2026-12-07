"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Power } from "lucide-react";

export default function UnlockOverlay({ show, starting, onStart }: { show: boolean; starting: boolean; onStart: () => void }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="absolute inset-0 z-20 grid place-items-center bg-ink/75 backdrop-blur-sm"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.35 } }}
        >
          <div className="flex flex-col items-center gap-6 px-6 text-center">
            <button
              type="button"
              autoFocus
              onClick={onStart}
              disabled={starting}
              aria-label="Start audio"
              className="grid size-28 place-items-center rounded-full border border-line bg-panel shadow-[0_0_60px_-12px_rgb(236_232_225/0.35)] transition-[border-color,box-shadow] hover:border-ash hover:shadow-[0_0_80px_-8px_rgb(236_232_225/0.5)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bone disabled:opacity-60"
            >
              <Power className="size-9" strokeWidth={1.5} />
            </button>
            <div>
              <p className="text-lg font-medium">{starting ? "Starting audio…" : "Start audio"}</p>
              <p className="mt-2 max-w-xs text-sm text-ash">
                Browsers need one tap before they can make sound. Then move over the stage. Click or press Space for drums.
              </p>
            </div>
          </div>
          <footer className="absolute inset-x-0 bottom-5 flex flex-wrap items-center justify-center gap-x-5 px-5 text-[13px] text-ash sm:bottom-8">
            <p>
              Designed and built by <span className="font-medium text-bone">Marn</span>
            </p>
            <nav aria-label="Marn's links" className="flex gap-4">
              {[
                ["Website", "https://marn.works/"],
                ["GitHub", "https://github.com/marnggo"],
              ].map(([label, href]) => (
                <a
                  key={href}
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-sm py-1 text-bone underline decoration-tape underline-offset-4 transition-colors hover:text-tape focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bone"
                >
                  {label}
                </a>
              ))}
            </nav>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

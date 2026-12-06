"use client";

import { Lock } from "lucide-react";

const ROWS = [
  ["Hands tracked", "hands"],
  ["Tracking time", "ms"],
  ["Camera", "fps"],
  ["Audio", "audio"],
] as const;

/** Static markup; the rAF loop writes the values straight into the [data-hud] spans. */
export default function Hud({ backend }: { backend: string }) {
  return (
    <div aria-label="Telemetry" className="w-52 text-[13px]">
      <dl className="flex flex-col gap-2.5">
        {ROWS.map(([label, key]) => (
          <div key={key} className="flex justify-between gap-4">
            <dt className="text-ash">{label}</dt>
            <dd className="tabular-nums">
              <span data-hud={key}>—</span>
              {key === "fps" && backend && <span className="text-ash">, {backend}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <Privacy className="mt-4" />
    </div>
  );
}

export function Privacy({ className }: { className?: string }) {
  return (
    <p className={`flex items-center gap-1.5 text-xs text-ash ${className ?? ""}`}>
      <Lock className="size-3 shrink-0" strokeWidth={1.75} aria-hidden />
      Video never leaves this device
    </p>
  );
}

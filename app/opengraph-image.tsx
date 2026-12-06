import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { buildLanes } from "@/lib/music/scales";

export const alt = "Air Theremin: a dark field of dotted note lanes, each in its own colour, with G3 lit up in orange";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const font = (pkg: string, file: string) => readFile(join(process.cwd(), "node_modules/@fontsource", pkg, "files", file));
const [doto, sans, sansMedium] = await Promise.all([
  font("doto", "doto-latin-700-normal.woff"),
  font("funnel-sans", "funnel-sans-latin-400-normal.woff"),
  font("funnel-sans", "funnel-sans-latin-500-normal.woff"),
]);

// The same field the app draws (lib/stage/render.ts), frozen on one note.
const lanes = buildLanes("C Minor Pentatonic");
const ACTIVE = lanes.findIndex((l) => l.name === "G3");
const TOP = 48;
const BOTTOM = 582;
const laneY = (i: number) => BOTTOM - ((i + 0.5) * (BOTTOM - TOP)) / lanes.length;
const ORB = { x: 790, y: laneY(ACTIVE) };
const hue = lanes[ACTIVE].hue;

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#08090b", fontFamily: "Funnel Sans", color: "#f5f6f8" }}>
        <svg width="1200" height="630" viewBox="0 0 1200 630" style={{ position: "absolute", inset: 0 }}>
          <defs>
            <radialGradient id="slate">
              <stop offset="0" stopColor="#2b3038" stopOpacity="0.9" />
              <stop offset="1" stopColor="#2b3038" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="glow">
              <stop offset="0" stopColor={`hsl(${hue}, 90%, 55%)`} stopOpacity="0.32" />
              <stop offset="1" stopColor={`hsl(${hue}, 90%, 55%)`} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="smear">
              <stop offset="0" stopColor={`hsl(${hue}, 95%, 58%)`} stopOpacity="0.9" />
              <stop offset="1" stopColor={`hsl(${hue}, 95%, 58%)`} stopOpacity="0" />
            </radialGradient>
            <radialGradient id="orb">
              <stop offset="0.45" stopColor="#ffffff" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="820" cy="300" r="520" fill="url(#slate)" />
          <circle cx={ORB.x} cy={ORB.y} r="300" fill="url(#glow)" />
          <line x1={ORB.x} y1={TOP} x2={ORB.x} y2={BOTTOM} stroke="#ffffff" strokeOpacity="0.16" />
          <line x1="0" y1={ORB.y} x2="1200" y2={ORB.y} stroke="#ffffff" strokeOpacity="0.16" />
          {lanes.map((l, i) => (
            <line
              key={l.midi}
              x1="48"
              y1={laneY(i)}
              x2="1104"
              y2={laneY(i)}
              stroke={`hsl(${l.hue}, ${i === ACTIVE ? "90%, 78%" : "80%, 72%"})`}
              strokeOpacity={i === ACTIVE ? 1 : 0.55}
              strokeWidth={i === ACTIVE ? 4 : 3}
              strokeLinecap="round"
              strokeDasharray="0 9"
            />
          ))}
          <circle cx={ORB.x - 34} cy={ORB.y + 18} r="70" fill="url(#smear)" />
          <circle cx={ORB.x} cy={ORB.y} r="40" fill="url(#orb)" />
        </svg>

        {lanes.map((l, i) => (
          <div
            key={l.midi}
            style={{
              position: "absolute",
              right: 40,
              top: laneY(i) - 11,
              fontSize: 17,
              fontWeight: 500,
              color: i === ACTIVE ? `hsl(${hue}, 90%, 80%)` : "#8e97a3",
            }}
          >
            {l.name}
          </div>
        ))}

        <div style={{ position: "absolute", left: 64, top: 56, display: "flex", flexDirection: "column" }}>
          <div style={{ fontFamily: "Doto", fontSize: 230, lineHeight: 0.85, color: `hsl(${hue}, 90%, 80%)` }}>{lanes[ACTIVE].name}</div>
          <div style={{ marginTop: 18, fontSize: 24, color: "#c9ced6" }}>{`${lanes[ACTIVE].freq.toFixed(1)} Hz`}</div>
        </div>

        <div style={{ position: "absolute", left: 64, bottom: 56, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width="38" height="38" viewBox="0 0 16 16">
              <rect width="7" height="7" fill="#f5f6f8" />
              <rect x="9" y="9" width="7" height="7" fill="#f5f6f8" />
              <rect x="9" width="3" height="3" fill="#f5f6f8" />
            </svg>
            <div style={{ fontSize: 58, fontWeight: 500, letterSpacing: -1 }}>Air Theremin</div>
          </div>
          <div style={{ marginTop: 10, fontSize: 28, color: "#c9ced6" }}>Play music with your hands in the air.</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Doto", data: doto, weight: 700, style: "normal" },
        { name: "Funnel Sans", data: sans, weight: 400, style: "normal" },
        { name: "Funnel Sans", data: sansMedium, weight: 500, style: "normal" },
      ],
    },
  );
}

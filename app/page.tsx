"use client";

import dynamic from "next/dynamic";

// Tone.js and (later) MediaPipe need window/AudioContext, so the instrument never prerenders.
const Instrument = dynamic(() => import("@/components/Instrument"), { ssr: false });

export default function Page() {
  return <Instrument />;
}

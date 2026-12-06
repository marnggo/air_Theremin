export type Hit = "kick" | "hat";

/** The one seam between input modes and the instrument. Mutated in place every frame — never React state. */
export type InstrumentInput = {
  pitchY: number | null; // 0 = top .. 1 = bottom of stage; null = no pitch hand → release
  vibrato: number; // 0..1
  expr: number; // 0..1 → filter cutoff + gain
  hits: Hit[]; // edge-triggered; the loop drains it
};

export const createInput = (): InstrumentInput => ({ pitchY: null, vibrato: 0, expr: 0.6, hits: [] });

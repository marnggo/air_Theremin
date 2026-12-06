export const SCALES = {
  "C Minor Pentatonic": { root: 0, steps: [0, 3, 5, 7, 10] },
  "D Dorian": { root: 2, steps: [0, 2, 3, 5, 7, 9, 10] },
  "F Lydian": { root: 5, steps: [0, 2, 4, 6, 7, 9, 11] },
  "A Natural Minor": { root: 9, steps: [0, 2, 3, 5, 7, 8, 10] },
  Chromatic: { root: 0, steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
} as const;

export type ScaleName = keyof typeof SCALES;
export const SCALE_NAMES = Object.keys(SCALES) as ScaleName[];

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

export type Lane = { midi: number; freq: number; name: string; hue: number };

export const midiToFreq = (m: number) => 440 * 2 ** ((m - 69) / 12);
export const noteName = (m: number) => NAMES[m % 12] + (Math.floor(m / 12) - 1);
// Circle of fifths: harmonically close notes get close hues.
export const noteHue = (m: number) => (((m % 12) * 7) % 12) * 30;

/** Two octaves from the root in octave 3 (shifted by `octave`), plus the top root. Low → high. */
export function buildLanes(scale: ScaleName, octave = 0): Lane[] {
  const { root, steps } = SCALES[scale];
  const base = 12 * (4 + octave) + root;
  const midis = [0, 12].flatMap((o) => steps.map((s) => base + o + s)).concat(base + 24);
  return midis.map((midi) => ({ midi, freq: midiToFreq(midi), name: noteName(midi), hue: noteHue(midi) }));
}

const HYSTERESIS = 0.25; // in lane widths

/** pitchY: 0 = top of stage (highest lane), 1 = bottom. Returns lane index. */
export function quantize(pitchY: number, laneCount: number, current: number | null): number {
  const pos = Math.min(Math.max(1 - pitchY, 0), 1) * laneCount;
  if (current !== null && current < laneCount && pos >= current - HYSTERESIS && pos < current + 1 + HYSTERESIS) return current;
  return Math.min(laneCount - 1, Math.floor(pos));
}

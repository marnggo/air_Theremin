// Pure loop-buffer helpers — no Tone import, so they run under node:test.

export type Stereo = [Float32Array, Float32Array];

/** Sums `take` into `loop`, with take frame 0 landing on loop frame `at`, wrapping around the loop end. */
export function overdub(loop: Stereo, take: Stereo, at: number) {
  const n = loop[0].length;
  const start = ((Math.round(at) % n) + n) % n;
  for (let c = 0; c < 2; c++) {
    const dst = loop[c];
    const src = take[c];
    for (let i = 0; i < src.length; i++) dst[(start + i) % n] += src[i];
  }
}

/** 16-bit PCM stereo WAV. Peak-normalizes only if the summed layers clip. */
export function encodeWav([l, r]: Stereo, sampleRate: number): ArrayBuffer {
  let peak = 0;
  for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  const gain = peak > 1 ? 0.98 / peak : 1;

  const frames = l.length;
  const buf = new ArrayBuffer(44 + frames * 4);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + frames * 4, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 2, true); // channels
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true); // byte rate
  v.setUint16(32, 4, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  str(36, "data");
  v.setUint32(40, frames * 4, true);
  for (let i = 0, o = 44; i < frames; i++, o += 4) {
    v.setInt16(o, Math.max(-1, Math.min(1, l[i] * gain)) * 0x7fff, true);
    v.setInt16(o + 2, Math.max(-1, Math.min(1, r[i] * gain)) * 0x7fff, true);
  }
  return buf;
}

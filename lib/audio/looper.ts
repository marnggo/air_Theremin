import * as Tone from "tone";
import type { AudioEngine } from "./engine";
import { encodeWav, overdub, type Stereo } from "./wav";

export const LOOP_BARS = 8; // default longest take; the first take can be closed early at any bar
export const MAX_BAR_CHOICES = [1, 2, 4, 8, 16] as const;
export type Click = "record" | "always" | "off";
export const BEATS_PER_BAR = 4;

export type Phase = "idle" | "countin" | "recording" | "playing";

/**
 * 8-bar overdub looper on the Tone transport.
 * Loop frame 0 = transport bar 0, so loop position at any moment = transport seconds mod loop length.
 * Takes can start on any bar; overdub() wraps them into place.
 */
export class Looper {
  phase: Phase = "idle";
  loop: Stereo | null = null;
  onChange: () => void = () => {};
  /** Longest first take, in bars. */
  maxBars: number = LOOP_BARS;
  /** Bars in the current loop (set by the first take). */
  loopBars: number | null = null;
  /** The take will close at the next bar line. */
  closing = false;
  clickMode: Click = "record";
  private undoStack: Stereo[] = [];
  private take: { startAt: number } | null = null;

  private node: AudioWorkletNode | null = null;
  private player: Tone.Player | null = null;
  private click: Tone.Synth | null = null;
  private metronome = false;
  private takeId = 0;

  async init(engine: AudioEngine) {
    const g = engine.g;
    if (this.node || !g) return;
    const ctx = Tone.getContext();
    await ctx.addAudioWorkletModule(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/worklets/capture.js`);
    this.node = ctx.createAudioWorkletNode("capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 2,
      channelCountMode: "explicit",
    });
    g.live.connect(this.node);
    this.node.connect(ctx.rawContext.destination); // silent output: keeps every browser pulling the node

    this.player = new Tone.Player({ loop: true }).connect(g.out); // joins after `live`: never re-captured
    this.click = new Tone.Synth({
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.03, sustain: 0, release: 0.01 },
      volume: -14,
    }).toDestination(); // straight out: never recorded

    const tr = Tone.getTransport();
    tr.scheduleRepeat((time) => {
      if (!(this.clickMode === "always" ? tr.state === "started" : this.clickMode === "record" && this.metronome)) return;
      const beat = Math.round(tr.getTicksAtTime(time) / tr.PPQ) % BEATS_PER_BAR;
      this.click!.triggerAttackRelease(beat === 0 ? "C6" : "G5", 0.03, time, beat === 0 ? 1 : 0.5);
    }, "4n", 0);
  }

  get ready() {
    return this.node !== null;
  }

  private get barSec() {
    return (60 / Tone.getTransport().bpm.value) * BEATS_PER_BAR;
  }

  /** Bars the deck shows: the loop's length, or the longest take while there's no loop yet. */
  get bars() {
    return this.loopBars ?? this.maxBars;
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  private frames(bars: number) {
    return Math.round(bars * this.barSec * Tone.getContext().sampleRate);
  }

  private set(phase: Phase) {
    this.phase = phase;
    this.metronome = phase === "countin" || phase === "recording";
    if (phase !== "recording") this.closing = false;
    this.onChange();
  }

  /** Where the transport is, for the progress blocks + beat pulse. Null when stopped. */
  position(): { bar: number; beat: number; phase: number } | null {
    const tr = Tone.getTransport();
    if (tr.state !== "started") return null;
    const beats = Math.max(tr.getTicksAtTime(Tone.immediate()), 0) / tr.PPQ;
    return {
      bar: Math.floor(beats / BEATS_PER_BAR) % this.bars,
      beat: Math.floor(beats) % BEATS_PER_BAR,
      phase: beats % 1, // 0..1 through the current beat
    };
  }

  /** Arm: 1-bar count-in from a stop, or the next bar while a loop plays. Captures one loop's worth (or maxBars) unless closed early. */
  async record() {
    if (!this.node || this.phase === "countin" || this.phase === "recording") return;
    const tr = Tone.getTransport();
    const ctx = Tone.getContext();
    const sr = ctx.sampleRate;

    let startAt: number;
    if (tr.state !== "started") {
      const t0 = Tone.now();
      tr.start(t0, 0);
      startAt = t0 + this.barSec; // bar 0 is the count-in
    } else {
      startAt = tr.nextSubdivision("1m");
    }
    const startBar = Math.round(tr.getTicksAtTime(startAt) / (tr.PPQ * BEATS_PER_BAR));
    const length = this.frames(this.bars);
    this.take = { startAt };
    const id = ++this.takeId;

    this.set("countin");
    Tone.getDraw().schedule(() => this.takeId === id && this.set("recording"), startAt);

    const take = await new Promise<Stereo | null>((resolve) => {
      this.node!.port.onmessage = ({ data }) => resolve([data.l, data.r]);
      this.node!.port.postMessage({ type: "capture", start: Math.round(startAt * sr), length });
      this.cancelTake = () => resolve(null);
    });
    this.take = null;
    if (!take || this.takeId !== id) return;

    // The player heard everything outputLatency late and played along to that, so slide the take earlier.
    const raw = ctx.rawContext as AudioContext;
    const latency = Math.round(((raw.outputLatency || 0) + (raw.baseLatency || 0)) * sr);
    if (!this.loop) {
      // First take sets the loop length: however many bars were played before it was closed.
      const bars = Math.max(1, Math.round(take[0].length / this.frames(1)));
      this.loopBars = bars;
      this.loop = [new Float32Array(this.frames(bars)), new Float32Array(this.frames(bars))];
    } else {
      this.undoStack.push([this.loop[0].slice(), this.loop[1].slice()]);
      if (this.undoStack.length > 4) this.undoStack.shift(); // shortcut: 4 undo levels (~7 MB each at 8 bars), raise if people ask
    }
    const bars = this.loopBars!;
    overdub(this.loop, take, (startBar % bars) * (this.loop[0].length / bars) - latency);
    this.refreshPlayer();
    this.set("playing");
  }

  private cancelTake: () => void = () => {};

  /** End the take at the next bar line and loop what was played. Works at any bar, not only after the full length. */
  close() {
    if (this.phase !== "recording" || !this.take || !this.node || this.closing) return;
    const tr = Tone.getTransport();
    const { startAt } = this.take;
    let endAt = tr.nextSubdivision("1m");
    if (endAt - startAt < this.barSec * 0.5) endAt = startAt + this.barSec; // at least one bar
    const bars = Math.max(1, Math.round((endAt - startAt) / this.barSec));
    this.closing = true;
    this.node.port.postMessage({ type: "finish", length: this.frames(bars) });
    this.onChange();
  }

  /** Remove the last overdub layer. */
  undo() {
    const prev = this.undoStack.pop();
    if (!prev || !this.loop) return;
    this.loop = prev;
    if (this.phase !== "idle") this.refreshPlayer();
    this.onChange();
  }

  setLoopVolume(db: number) {
    if (this.player) this.player.volume.value = db;
  }

  /** Swap the buffer in and (re)start it right now at the transport's loop position — no gap, no wait for bar 1. */
  private refreshPlayer() {
    const ctx = Tone.getContext();
    const tr = Tone.getTransport();
    if (!this.loop || !this.player) return;
    const ab = ctx.createBuffer(2, this.loop[0].length, ctx.sampleRate);
    ab.copyToChannel(this.loop[0] as Float32Array<ArrayBuffer>, 0);
    ab.copyToChannel(this.loop[1] as Float32Array<ArrayBuffer>, 1);
    this.player.buffer = new Tone.ToneAudioBuffer(ab);
    const t = Tone.now();
    const loopSec = ab.duration;
    this.player.start(t, tr.getSecondsAtTime(t) % loopSec);
  }

  play() {
    if (!this.loop || !this.player || this.phase !== "idle") return;
    const t = Tone.now();
    Tone.getTransport().start(t, 0);
    this.player.start(t, 0);
    this.set("playing");
  }

  stop() {
    this.takeId++;
    this.node?.port.postMessage({ type: "cancel" });
    this.cancelTake();
    this.player?.stop();
    Tone.getTransport().stop();
    this.set("idle");
  }

  clear() {
    this.stop();
    this.loop = null;
    this.loopBars = null;
    this.undoStack = [];
    this.onChange();
  }

  exportWav(bpm: number) {
    if (!this.loop) return;
    const blob = new Blob([encodeWav(this.loop, Tone.getContext().sampleRate)], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `air-theremin-${bpm}bpm.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

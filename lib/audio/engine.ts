import * as Tone from "tone";
import type { Hit, InstrumentInput } from "@/lib/input";
import { quantize, type Lane } from "@/lib/music/scales";

const RELEASE_GRACE_MS = 150; // absorbs tracking dropouts so a flicker doesn't retrigger the note
const HIT_COOLDOWN_S = 0.08;
const RAMP_S = 0.05;

/** Voice presets: what the pitch hand plays. */
export const INSTRUMENTS = {
  "Tape lead": { oscillator: { type: "fatsawtooth", count: 3, spread: 18 }, envelope: { attack: 0.05, decay: 0.1, sustain: 0.9, release: 0.4 } },
  Theremin: { oscillator: { type: "sine" }, envelope: { attack: 0.12, decay: 0.1, sustain: 1, release: 0.8 } },
  Chiptune: { oscillator: { type: "square" }, envelope: { attack: 0.005, decay: 0.05, sustain: 0.8, release: 0.1 } },
  "Glass bell": { oscillator: { type: "fmsine", harmonicity: 3.01, modulationIndex: 4 }, envelope: { attack: 0.005, decay: 0.8, sustain: 0.3, release: 1.2 } },
  Organ: { oscillator: { type: "fattriangle", count: 2, spread: 8 }, envelope: { attack: 0.02, decay: 0.1, sustain: 1, release: 0.2 } },
  "Wobble pad": { oscillator: { type: "pwm", modulationFrequency: 0.6 }, envelope: { attack: 0.4, decay: 0.3, sustain: 0.8, release: 1.5 } },
} as const;
export type InstrumentName = keyof typeof INSTRUMENTS;
export const INSTRUMENT_NAMES = Object.keys(INSTRUMENTS) as InstrumentName[];

/** Everything the settings panel can change. Levels are 0..1 unless noted. */
export type Sound = {
  instrument: InstrumentName;
  volume: number;
  glide: number; // seconds
  reverb: number;
  echo: number;
  echoRepeats: number;
  vibratoSpeed: number; // Hz
  vibratoDepth: number; // cents at full roll
  drums: number;
};

export const DEFAULT_SOUND: Sound = {
  instrument: "Tape lead",
  volume: 0.75,
  glide: 0.04,
  reverb: 0.3,
  echo: 0.2,
  echoRepeats: 0.3,
  vibratoSpeed: 5.5,
  vibratoDepth: 35,
  drums: 0.75,
};

const db = (level: number) => (level <= 0 ? -Infinity : 20 * Math.log10(level)); // 0..1 fader → dB

export type Graph = {
  voice: Tone.Synth;
  vib: Tone.LFO;
  filter: Tone.Filter;
  exprGain: Tone.Gain;
  delay: Tone.FeedbackDelay;
  reverb: Tone.Reverb;
  live: Tone.Gain; // everything the player makes; the looper captures here
  out: Tone.Limiter; // master; loop playback joins here so it isn't re-captured
  kick: Tone.MembraneSynth;
  hat: Tone.NoiseSynth;
};

// Live input is scheduled at Tone.immediate(), not Tone.now(): now() adds the 100 ms transport
// lookAhead, which an instrument can't afford. The transport/looper keep the lookAhead.
export class AudioEngine {
  g: Graph | null = null;
  private lanes: Lane[] = [];
  private sounding = false;
  private lastPresent = 0;
  private lastExpr = -1;
  private lastVib = -1;
  private lastHit: Record<Hit, number> = { kick: 0, hat: 0 };
  private meter: Tone.Meter | null = null;
  /** Current lane index (read by the renderer for the glow). */
  lane: number | null = null;

  get ready() {
    return this.g !== null;
  }

  /** Master output level, 0..1 (live playing and loop playback): drives the deck's VU needle. */
  get level(): number {
    const v = this.meter?.getValue();
    return typeof v === "number" ? v : 0;
  }

  get bpm(): number {
    return Tone.getTransport().bpm.value;
  }

  get state(): string {
    return this.g ? Tone.getContext().state : "locked";
  }

  /** Must be called inside a user gesture. */
  async start() {
    if (this.g) return;
    await Tone.start();
    Tone.getTransport().bpm.value = 110;

    const limiter = new Tone.Limiter(-1).toDestination();
    this.meter = new Tone.Meter({ normalRange: true, smoothing: 0.8 });
    limiter.connect(this.meter);
    const live = new Tone.Gain(1).connect(limiter); // stage 04 capture taps here
    const reverb = new Tone.Reverb({ decay: 4, wet: 0.3 }).connect(live);
    const delay = new Tone.FeedbackDelay({ delayTime: "8n", feedback: 0.3, wet: 0.2 }).connect(reverb);
    const exprGain = new Tone.Gain(0).connect(delay);
    const filter = new Tone.Filter({ type: "lowpass", frequency: 1200, Q: 4, rolloff: -24 }).connect(exprGain);
    const voice = new Tone.Synth({
      oscillator: { type: "fatsawtooth", count: 3, spread: 18 },
      portamento: 0.04,
      envelope: { attack: 0.05, decay: 0.1, sustain: 0.9, release: 0.4 },
      volume: -10,
    }).connect(filter);
    const vib = new Tone.LFO({ frequency: 5.5, min: -35, max: 35, amplitude: 0 }).connect(voice.detune).start();

    const kick = new Tone.MembraneSynth({ volume: -4 }).connect(live);
    const hatHp = new Tone.Filter(7000, "highpass").connect(live);
    const hat = new Tone.NoiseSynth({ envelope: { attack: 0.001, decay: 0.05, sustain: 0 }, volume: -8 }).connect(hatHp);

    await reverb.ready;
    this.g = { voice, vib, filter, exprGain, delay, reverb, live, out: limiter, kick, hat };
    this.setSound(this.sound);
  }

  sound: Sound = DEFAULT_SOUND;

  setSound(s: Sound) {
    const prev = this.sound;
    this.sound = s;
    const g = this.g;
    if (!g) return;
    const t = Tone.immediate();
    if (s.instrument !== prev.instrument || g.voice.oscillator.type !== INSTRUMENTS[s.instrument].oscillator.type) g.voice.set(INSTRUMENTS[s.instrument] as Partial<Tone.SynthOptions>);
    g.voice.volume.rampTo(db(s.volume) - 7.5, RAMP_S, t); // 0.75 ≈ the old fixed -10 dB
    g.voice.portamento = s.glide;
    g.reverb.wet.rampTo(s.reverb, RAMP_S, t);
    g.delay.wet.rampTo(s.echo, RAMP_S, t);
    g.delay.feedback.rampTo(s.echoRepeats, RAMP_S, t);
    g.vib.frequency.rampTo(s.vibratoSpeed, RAMP_S, t);
    g.vib.min = -s.vibratoDepth;
    g.vib.max = s.vibratoDepth;
    g.kick.volume.rampTo(db(s.drums) - 1.5, RAMP_S, t);
    g.hat.volume.rampTo(db(s.drums) - 5.5, RAMP_S, t);
  }

  setLanes(lanes: Lane[]) {
    this.lanes = lanes;
    if (this.lane !== null) this.lane = Math.min(this.lane, lanes.length - 1);
    if (this.g && this.sounding && this.lane !== null) this.g.voice.setNote(lanes[this.lane].freq, Tone.immediate());
  }

  setBpm(bpm: number) {
    Tone.getTransport().bpm.value = bpm;
    this.g?.delay.delayTime.rampTo(Tone.Time("8n").toSeconds(), 0.1, Tone.immediate()); // "8n" was resolved at the old tempo
  }

  /** Called once per animation frame. */
  update(input: InstrumentInput, nowMs: number) {
    const g = this.g;
    if (!g || !this.lanes.length) return;
    const t = Tone.immediate();

    if (input.pitchY !== null) {
      this.lastPresent = nowMs;
      const lane = quantize(input.pitchY, this.lanes.length, this.lane);
      const freq = this.lanes[lane].freq;
      if (!this.sounding) {
        g.voice.triggerAttack(freq, t);
        this.sounding = true;
      } else if (lane !== this.lane) {
        g.voice.setNote(freq, t); // glides via portamento, no retrigger
      }
      this.lane = lane;
    } else if (this.sounding && nowMs - this.lastPresent > RELEASE_GRACE_MS) {
      g.voice.triggerRelease(t);
      this.sounding = false;
      this.lane = null;
    }

    if (Math.abs(input.expr - this.lastExpr) > 0.005) {
      this.lastExpr = input.expr;
      g.filter.frequency.rampTo(200 * 40 ** input.expr, RAMP_S, t); // 200 Hz → 8 kHz, exponential
      g.exprGain.gain.rampTo(0.15 + 0.75 * input.expr ** 1.5, RAMP_S, t);
    }
    if (Math.abs(input.vibrato - this.lastVib) > 0.01) {
      this.lastVib = input.vibrato;
      g.vib.amplitude.rampTo(input.vibrato, 0.1, t);
    }
  }

  hit(kind: Hit) {
    const g = this.g;
    if (!g) return;
    const t = Tone.immediate();
    if (t - this.lastHit[kind] < HIT_COOLDOWN_S) return;
    this.lastHit[kind] = t;
    if (kind === "kick") g.kick.triggerAttackRelease("C1", "8n", t);
    else g.hat.triggerAttackRelease("32n", t);
  }
}

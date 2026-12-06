// Sample-accurate capture: copies exactly `length` frames starting at context frame `start`,
// then posts them back. Runs on the audio thread, so loop length never depends on main-thread timing.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.job = null;
    this.port.onmessage = ({ data }) => {
      if (data.type === "capture") {
        this.job = { start: data.start, length: data.length, l: new Float32Array(data.length), r: new Float32Array(data.length) };
      } else if (data.type === "finish" && this.job) {
        this.job.length = Math.min(this.job.length, data.length); // close the take early (at a bar line)
      } else if (data.type === "cancel") {
        this.job = null;
      }
    };
  }

  process(inputs) {
    const job = this.job;
    if (!job) return true;
    const input = inputs[0];
    const n = input[0] ? input[0].length : 128;
    const block = currentFrame; // global in AudioWorkletGlobalScope: frame index of this block's first sample
    const end = job.start + job.length;
    const from = Math.max(job.start, block);
    const to = Math.min(end, block + n);
    if (from < to && input[0]) {
      const l = input[0];
      const r = input[1] || input[0];
      for (let f = from; f < to; f++) {
        job.l[f - job.start] = l[f - block];
        job.r[f - job.start] = r[f - block];
      }
    }
    if (block + n >= end) {
      const l = job.l.length === job.length ? job.l : job.l.slice(0, job.length);
      const r = job.r.length === job.length ? job.r : job.r.slice(0, job.length);
      this.port.postMessage({ l, r }, [l.buffer, r.buffer]);
      this.job = null;
    }
    return true; // stay alive for the next take
  }
}

registerProcessor("capture", Capture);

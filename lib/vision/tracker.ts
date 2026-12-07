import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";

// Both self-hosted (see scripts/copy-mediapipe.mjs): no third-party request ever leaves the page.
const WASM_PATH = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/mediapipe/wasm`;
const MODEL_URL = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/models/hand_landmarker.task`;

/** Streams the model so the UI can show byte progress. */
async function fetchModel(onProgress: (p: number) => void): Promise<Uint8Array> {
  const res = await fetch(MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`model download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (const reader = res.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export class HandTracker {
  private lm: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private lastTs = 0;
  /** "GPU" | "CPU" once loaded, for the HUD. */
  delegate = "";

  /** Ask for the camera first: a denial should fail fast, before an 8 MB download. */
  async startCamera(video: HTMLVideoElement) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      // 60 fps where the camera offers it: shorter exposure, so fast hands blur less and stay tracked.
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 }, facingMode: "user" },
      audio: false,
    });
    video.srcObject = this.stream;
    await video.play();
  }

  stopCamera(video: HTMLVideoElement | null) {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (video) video.srcObject = null;
  }

  async load(onProgress: (p: number) => void) {
    if (this.lm) return;
    const [fileset, model] = await Promise.all([FilesetResolver.forVisionTasks(WASM_PATH), fetchModel(onProgress)]);
    for (const delegate of ["GPU", "CPU"] as const) {
      try {
        this.lm = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetBuffer: model, delegate },
          runningMode: "VIDEO",
          numHands: 2,
          // Slightly below the 0.5 defaults: a blurred, fast-moving hand is kept or re-found instead of dropped.
          minHandDetectionConfidence: 0.4,
          minHandPresenceConfidence: 0.4,
          minTrackingConfidence: 0.4,
        });
        this.delegate = delegate;
        // First inference compiles GPU shaders (~3.5 s measured). Pay it here, behind the loading state,
        // not on the first live frame where it would freeze the page and the audio scheduler.
        const blank = document.createElement("canvas");
        blank.width = blank.height = 64;
        blank.getContext("2d")!.fillRect(0, 0, 64, 64);
        this.detect(blank, performance.now());
        return;
      } catch (e) {
        if (delegate === "CPU") throw e;
      }
    }
  }

  /** Synchronous. MediaPipe rejects non-increasing timestamps, so clamp (the warm-up may be "ahead" of a rAF time). */
  detect(frame: HTMLVideoElement | HTMLCanvasElement, nowMs: number): HandLandmarkerResult | null {
    if (!this.lm) return null;
    this.lastTs = Math.max(nowMs, this.lastTs + 1);
    return this.lm.detectForVideo(frame, this.lastTs);
  }
}

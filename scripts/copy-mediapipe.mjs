// postinstall: self-host the MediaPipe WASM runtime so the page makes zero third-party requests.
// Only the non-module build is copied; FilesetResolver.forVisionTasks(path) loads exactly these two files.
import { copyFileSync, mkdirSync } from "node:fs";

const src = "node_modules/@mediapipe/tasks-vision/wasm";
const dest = "public/mediapipe/wasm";
mkdirSync(dest, { recursive: true });
for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) copyFileSync(`${src}/${f}`, `${dest}/${f}`);
console.log(`copied MediaPipe wasm → ${dest}`);

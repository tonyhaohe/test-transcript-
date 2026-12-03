/*
  Speech worker: runs the two open models off the main thread, so the page
  never freezes while someone is talking.
  - Moonshine (Useful Sensors, MIT licence) turns each spoken chunk into text.
  - WavLM speaker verification (Microsoft) turns each chunk into a "voice
    fingerprint" (a list of 512 numbers). Chunks from the same person give
    similar fingerprints; transcribe.js groups them into Speaker 1, 2, ...
  Both run in the browser through Transformers.js. The models download once
  from Hugging Face and are then kept in the browser's cache.
*/
import {
  pipeline, AutoProcessor, AutoModelForXVector, env
} from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";

env.allowLocalModels = false;
env.useBrowserCache = true;

let asr = null, voiceProcessor = null, voiceModel = null, device = "wasm";

// Progress per file, so the page can show one overall percentage.
const files = {};
function progress(p) {
  if (!p || !p.file) return;
  if (p.status === "progress" && p.total) files[p.file] = { loaded: p.loaded, total: p.total };
  else if (p.status === "done" && files[p.file]) files[p.file].loaded = files[p.file].total;
  let loaded = 0, total = 0;
  for (const k in files) { loaded += files[k].loaded; total += files[k].total; }
  if (total) self.postMessage({ type: "progress", pct: Math.round(loaded / total * 100), mb: Math.round(total / 1e6) });
}

async function hasWebGPU() {
  try { return !!(self.navigator.gpu && await self.navigator.gpu.requestAdapter()); } catch (e) { return false; }
}

async function load(cfg) {
  const opts = { progress_callback: progress };
  if (await hasWebGPU()) {
    try {
      // The settings the Moonshine browser demo uses on WebGPU.
      asr = await pipeline("automatic-speech-recognition", cfg.asrModel, {
        ...opts, device: "webgpu", dtype: { encoder_model: "fp32", decoder_model_merged: "q4" }
      });
      device = "webgpu";
    } catch (e) { asr = null; }
  }
  if (!asr) {
    asr = await pipeline("automatic-speech-recognition", cfg.asrModel, { ...opts, device: "wasm", dtype: "q8" });
    device = "wasm";
  }
  voiceProcessor = await AutoProcessor.from_pretrained(cfg.voiceModel, opts);
  // On the graphics card the voice model takes ~0.05 s a chunk; on the
  // processor it took over 1 s, which made the transcript fall behind.
  if (device === "webgpu") {
    try { voiceModel = await AutoModelForXVector.from_pretrained(cfg.voiceModel, { ...opts, device: "webgpu", dtype: "fp32" }); } catch (e) { voiceModel = null; }
  }
  if (!voiceModel) voiceModel = await AutoModelForXVector.from_pretrained(cfg.voiceModel, { ...opts, device: "wasm", dtype: "q8" });
}

async function fingerprint(audio) {
  const inputs = await voiceProcessor(audio);
  const { embeddings } = await voiceModel(inputs);
  return Float32Array.from(embeddings.data);
}

// One job at a time, in order, so lines come back in the order they were said.
let queue = Promise.resolve();
self.onmessage = (ev) => {
  const m = ev.data;
  if (m.type === "load") {
    load(m.cfg).then(
      () => self.postMessage({ type: "ready", device }),
      (e) => self.postMessage({ type: "error", message: String(e && e.message || e) })
    );
    return;
  }
  if (m.type === "segment") {
    queue = queue.then(async () => {
      try {
        // About 6 words a second (as the Moonshine paper suggests), but never
        // so few that a short "Yes, I'll do it" gets cut off.
        const out = await asr(m.audio, { max_new_tokens: Math.max(10, Math.ceil(m.audio.length / 16000 * 6) + 2) });
        const text = (out && out.text ? out.text : "").trim();
        // Under about a second, a fingerprint is too unreliable to use.
        const emb = text && m.audio.length >= 16000 ? await fingerprint(m.audio) : null;
        self.postMessage({ type: "result", id: m.id, text, emb }, emb ? [emb.buffer] : []);
      } catch (e) {
        self.postMessage({ type: "result", id: m.id, text: "", emb: null, error: String(e && e.message || e) });
      }
    });
  }
};

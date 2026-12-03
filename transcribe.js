/*
  Live transcription with voice matching, all in the browser.

  1. The laptop microphone is read at 16 kHz.
  2. A simple speech detector cuts the sound into chunks at pauses
     (one chunk is roughly one person's turn).
  3. Each chunk goes to transcribe-worker.js, which returns its text and a
     "voice fingerprint".
  4. Fingerprints that are close enough are grouped as the same speaker:
     Speaker 1, Speaker 2, ... When recording stops, every chunk is grouped
     again using the whole meeting, which is more accurate than live.
  5. People then say who each speaker is (the "Who is who?" screen in app.js).

  Limits worth knowing: two people talking over each other, or one person
  answering another without a pause, end up in one chunk with one speaker.
  The Who is who? screen lets you fix single lines.

  app.js uses only window.Transcriber.
*/
(function () {
  "use strict";

  var RATE = 16000;
  var FRAME = 320;             // 20 ms
  var START_FRAMES = 3;        // 60 ms of speech starts a chunk
  var END_FRAMES = 35;         // 700 ms of quiet ends it
  var PREROLL = 15;            // keep 300 ms before speech starts
  var MAX_FRAMES = 1000;       // cut at 20 s, the models work best on short chunks
  var MIN_SAMPLES = RATE * 0.6;

  /* ---------------- grouping voices (pure functions, no audio) ---------------- */
  function unit(v) {
    var s = 0, i, out = new Float32Array(v.length);
    for (i = 0; i < v.length; i++) s += v[i] * v[i];
    s = Math.sqrt(s) || 1;
    for (i = 0; i < v.length; i++) out[i] = v[i] / s;
    return out;
  }
  function cos(a, b) {
    var d = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return d / (Math.sqrt(na * nb) || 1);
  }
  function add(sum, v) { for (var i = 0; i < v.length; i++) sum[i] += v[i]; }

  // Live: put each new fingerprint with the closest speaker so far, or start a new one.
  function OnlineGroups(threshold) { this.t = threshold; this.groups = []; }
  OnlineGroups.prototype.assign = function (emb) {
    var u = unit(emb), best = -1, bi = -1;
    for (var i = 0; i < this.groups.length; i++) {
      var c = cos(u, this.groups[i]);
      if (c > best) { best = c; bi = i; }
    }
    if (bi >= 0 && best >= this.t) { add(this.groups[bi], u); return bi; }
    this.groups.push(Float32Array.from(u));
    return this.groups.length - 1;
  };

  // After the meeting: group all fingerprints again, merging the two closest
  // groups until no two are similar enough. Returns a group number per item
  // (items without a fingerprint take their neighbour's), numbered in order
  // of first appearance.
  function regroup(items, threshold) {
    var clusters = [];
    items.forEach(function (it, idx) {
      if (it.emb) clusters.push({ sum: Float32Array.from(unit(it.emb)), members: [idx] });
    });
    for (;;) {
      var best = -1, bi = -1, bj = -1;
      for (var i = 0; i < clusters.length; i++)
        for (var j = i + 1; j < clusters.length; j++) {
          var c = cos(clusters[i].sum, clusters[j].sum);
          if (c > best) { best = c; bi = i; bj = j; }
        }
      if (bi < 0 || best < threshold) break;
      add(clusters[bi].sum, clusters[bj].sum);
      clusters[bi].members = clusters[bi].members.concat(clusters[bj].members);
      clusters.splice(bj, 1);
    }
    var raw = new Array(items.length);
    clusters.forEach(function (cl, k) { cl.members.forEach(function (idx) { raw[idx] = k; }); });
    // Fill gaps from the previous line, or the next one at the start.
    var last = null, i2;
    for (i2 = 0; i2 < raw.length; i2++) { if (raw[i2] == null) raw[i2] = last; else last = raw[i2]; }
    var next = null;
    for (i2 = raw.length - 1; i2 >= 0; i2--) { if (raw[i2] == null) raw[i2] = next; else next = raw[i2]; }
    // Renumber by first appearance.
    var order = {}, n = 0;
    return raw.map(function (k) {
      if (k == null) k = -1;
      if (!(k in order)) order[k] = n++;
      return order[k];
    });
  }

  /* ---------------- engine ---------------- */
  var cfg = {};
  var worker = null, ready = false, readyWaiters = [];
  var ctx = null, stream = null, node = null, source = null;
  var cb = {};
  var running = false, startedAt = 0, level = 0;
  var clips = {}, pending = 0, nextId = 1, items = [], online = null, drainWaiters = [];

  // Speech detector state.
  var frameBuf = new Float32Array(FRAME), frameFill = 0;
  var ring = [], inSpeech = false, speechRun = 0, silenceRun = 0, seg = [], segStart = 0, noise = 0.003, framesSeen = 0;
  // Resampler state, for microphones that will not run at 16 kHz.
  var ratio = 1, rsPos = 0, rsLast = 0;

  function workerReady() {
    return new Promise(function (resolve, reject) {
      if (ready) return resolve();
      readyWaiters.push({ resolve: resolve, reject: reject });
      if (worker) return;
      worker = new Worker("transcribe-worker.js", { type: "module" });
      worker.onmessage = onWorker;
      worker.onerror = function (e) { fail(new Error("The speech models could not start" + (e && e.message ? ": " + e.message : "."))); };
      worker.postMessage({ type: "load", cfg: cfg });
    });
  }
  function fail(err) {
    var w = readyWaiters; readyWaiters = [];
    if (worker) { worker.terminate(); worker = null; }
    ready = false;
    w.forEach(function (x) { x.reject(err); });
  }
  function onWorker(ev) {
    var m = ev.data;
    if (m.type === "progress") { if (cb.onProgress) cb.onProgress(m.pct, m.mb); return; }
    if (m.type === "ready") {
      ready = true;
      var w = readyWaiters; readyWaiters = [];
      w.forEach(function (x) { x.resolve(m.device); });
      return;
    }
    if (m.type === "error") { fail(new Error("Could not download the speech models. Check the internet connection and try again. (" + m.message + ")")); return; }
    if (m.type === "result") {
      pending--;
      var it = null;
      for (var i = 0; i < items.length; i++) if (items[i].id === m.id) it = items[i];
      if (it && m.text) {
        it.text = m.text;
        it.emb = m.emb || null;
        var prev = items.filter(function (x) { return x.text && x.spk != null && x.id < it.id; }).pop();
        it.spk = it.emb ? online.assign(it.emb) : (prev ? prev.spk : 0);
        if (cb.onLine) cb.onLine({ id: it.id, start: it.start, time: clock(it.start), text: it.text, spk: it.spk });
      } else if (it) {
        delete clips[it.id];
        items.splice(items.indexOf(it), 1);
      }
      if (cb.onBusy) cb.onBusy(pending);
      if (pending <= 0) { var d = drainWaiters; drainWaiters = []; d.forEach(function (f) { f(); }); }
    }
  }

  function clock(sec) {
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  var WORKLET = "class Tap extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(1600);this.n=0}" +
    "process(i){var c=i[0]&&i[0][0];if(c){for(var k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===this.b.length){this.port.postMessage(this.b);this.b=new Float32Array(1600);this.n=0}}}return true}}" +
    "registerProcessor('tap',Tap);";

  function onChunk(chunk) {
    if (!running) return;
    var data = chunk;
    if (ratio !== 1) {
      // Linear resampling to 16 kHz.
      var out = [];
      while (rsPos < chunk.length) {
        var i = Math.floor(rsPos), f = rsPos - i;
        var a = i === 0 ? rsLast : chunk[i - 1], b = chunk[i];
        out.push(a + (b - a) * f);
        rsPos += ratio;
      }
      rsPos -= chunk.length;
      rsLast = chunk[chunk.length - 1];
      data = Float32Array.from(out);
    }
    for (var k = 0; k < data.length; k++) {
      frameBuf[frameFill++] = data[k];
      if (frameFill === FRAME) { onFrame(frameBuf); frameBuf = new Float32Array(FRAME); frameFill = 0; }
    }
  }

  function onFrame(fr) {
    framesSeen++;
    var s = 0;
    for (var i = 0; i < fr.length; i++) s += fr[i] * fr[i];
    var rms = Math.sqrt(s / fr.length);
    level = Math.min(1, rms * 12);
    var speech = rms > Math.max(noise * 3, 0.006);
    if (!inSpeech) {
      ring.push(fr); if (ring.length > PREROLL) ring.shift();
      if (speech) {
        if (++speechRun >= START_FRAMES) {
          inSpeech = true; silenceRun = 0;
          seg = ring.slice(); ring = [];
          segStart = (framesSeen - seg.length) * FRAME / RATE;
        }
      } else {
        speechRun = 0;
        noise = Math.max(0.001, noise * 0.98 + rms * 0.02);
      }
      return;
    }
    seg.push(fr);
    silenceRun = speech ? 0 : silenceRun + 1;
    if (silenceRun >= END_FRAMES) {
      seg.splice(seg.length - (END_FRAMES - 10)); // keep 200 ms of the pause
      emit();
      inSpeech = false; speechRun = 0;
    } else if (seg.length >= MAX_FRAMES) {
      emit();
      seg = []; segStart = framesSeen * FRAME / RATE;
    }
  }

  function emit() {
    var n = seg.reduce(function (t, f) { return t + f.length; }, 0);
    if (n < MIN_SAMPLES) { seg = []; return; }
    var audio = new Float32Array(n), o = 0;
    seg.forEach(function (f) { audio.set(f, o); o += f.length; });
    seg = [];
    var id = nextId++;
    clips[id] = audio;
    items.push({ id: id, start: segStart, text: "", emb: null, spk: null });
    pending++;
    if (cb.onBusy) cb.onBusy(pending);
    worker.postMessage({ type: "segment", id: id, audio: audio.slice() });
  }

  function resetDetector() {
    frameBuf = new Float32Array(FRAME); frameFill = 0;
    ring = []; inSpeech = false; speechRun = 0; silenceRun = 0; seg = []; noise = 0.003; framesSeen = 0;
    rsPos = 0; rsLast = 0;
  }

  window.Transcriber = {
    // Live recording needs the page served over http (server.py), a microphone and module workers.
    supported: function () {
      return /^https?:$/.test(location.protocol) && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
        typeof Worker !== "undefined" && typeof AudioWorkletNode !== "undefined";
    },
    configure: function (c) { cfg = c; },
    // Downloads the models if needed, then opens the microphone.
    start: function (callbacks) {
      cb = callbacks || {};
      clips = {}; pending = 0; nextId = 1; items = []; online = new OnlineGroups(cfg.voiceThreshold);
      resetDetector();
      // Make the audio context now, while the click still counts: Chrome
      // keeps audio paused if it is first started later (after the download).
      try { ctx = new AudioContext({ sampleRate: RATE }); } catch (e) { ctx = new AudioContext(); }
      ctx.resume();
      return workerReady().then(function () {
        return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
          .catch(function () { throw new Error("The microphone is blocked. Allow it from the icon in the address bar, then try again."); });
      }).then(function (s) {
        stream = s;
        // Some browsers (Firefox) will not connect a microphone to a 16 kHz
        // context: then run at the microphone's own rate and resample here.
        try { source = ctx.createMediaStreamSource(stream); } catch (e) {
          ctx.close(); ctx = new AudioContext(); source = ctx.createMediaStreamSource(stream);
        }
        ratio = ctx.sampleRate / RATE;
        var url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
        var resumed = Promise.race([ctx.resume(), new Promise(function (r) { setTimeout(r, 1500); })]);
        return resumed.then(function () { return ctx.audioWorklet.addModule(url); }).then(function () {
          if (ctx.state !== "running") throw new Error("The browser kept the sound paused. Click Record transcript again.");
          node = new AudioWorkletNode(ctx, "tap");
          node.port.onmessage = function (e) { onChunk(e.data); };
          source.connect(node);
          running = true; startedAt = Date.now();
        });
      }).catch(function (e) {
        // Leave nothing open if starting failed.
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        if (ctx) ctx.close();
        stream = null; ctx = null; source = null; node = null;
        throw e;
      });
    },
    // Stops the microphone, waits for the last chunks, then groups all voices again.
    stop: function () {
      if (running && inSpeech) emit();
      running = false;
      try { if (source) source.disconnect(); if (node) node.disconnect(); } catch (e) { /* ignore */ }
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (ctx) ctx.close();
      stream = null; ctx = null; node = null; source = null; level = 0;
      return new Promise(function (resolve) {
        if (pending <= 0) return resolve();
        drainWaiters.push(resolve);
        // Never wait forever: if the models stopped answering, keep what was written.
        setTimeout(resolve, 120000);
      }).then(function () {
        var kept = items.filter(function (it) { return it.text; });
        var groups = regroup(kept, cfg.voiceThreshold);
        return kept.map(function (it, i) { return { id: it.id, start: it.start, time: clock(it.start), text: it.text, spk: groups[i] }; });
      });
    },
    cancel: function () {
      running = false;
      try { if (source) source.disconnect(); } catch (e) { /* ignore */ }
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      if (ctx) ctx.close();
      stream = null; ctx = null; level = 0; items = []; clips = {}; drainWaiters = [];
    },
    elapsed: function () { return running ? (Date.now() - startedAt) / 1000 : 0; },
    clock: clock,
    level: function () { return level; },
    busy: function () { return pending; },
    // Play a line back, so people can tell who a speaker is. Kept in memory only.
    canPlay: function (id) { return !!clips[id]; },
    play: function (id) {
      var a = clips[id];
      if (!a) return;
      var pc = new AudioContext({ sampleRate: RATE });
      var buf = pc.createBuffer(1, a.length, RATE);
      buf.copyToChannel(a, 0);
      var src = pc.createBufferSource();
      src.buffer = buf; src.connect(pc.destination);
      src.onended = function () { pc.close(); };
      src.start();
    },
    forget: function () { clips = {}; items = []; },
    // For tests.
    _regroup: regroup,
    _OnlineGroups: OnlineGroups
  };
})();

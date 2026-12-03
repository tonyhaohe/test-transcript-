/*
  Live transcription with AssemblyAI.

  While recording:
    The laptop microphone is streamed to AssemblyAI's real-time model, which
    sends back each turn's words with a speaker label (A, B, C ...). These
    show live on the Record screen.
  When recording stops:
    The whole recording goes to AssemblyAI's pre-recorded model through
    server.py. It hears the whole meeting at once, so its words and speaker
    labels are better than the live ones; they replace them. If that step
    fails, the live lines are kept.
  Then people say who is who (the "Who is who?" screen in app.js).

  The API key stays in server.py: the browser only gets a short-lived token
  for the live stream. The recording is also kept in this page's memory, so
  a line can be played back on Who is who? (never saved to disk).

  app.js uses only window.Transcriber.
*/
(function () {
  "use strict";

  var RATE = 16000;
  var CHUNK = 800; // 50 ms, as AssemblyAI's examples send
  var cfg = {};
  var cb = {};
  var ctx = null, stream = null, node = null, source = null, ws = null;
  var running = false, startedAt = 0, level = 0;
  var pcm = [], pcmLen = 0, sendBuf = new Int16Array(CHUNK), sendFill = 0;
  var labels = {}, turns = {}, ranges = {}, audio = null, liveError = "";

  function clock(sec) {
    var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  // Speaker letters become numbers in order of appearance: A -> 0, B -> 1 ...
  function spkIndex(label, map) {
    if (!label || label === "PENDING" || label === "UNKNOWN") return -1;
    if (!(label in map)) map[label] = Object.keys(map).length;
    return map[label];
  }

  var WORKLET = "class Tap extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(800);this.n=0}" +
    "process(i){var c=i[0]&&i[0][0];if(c){for(var k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===this.b.length){this.port.postMessage(this.b);this.b=new Float32Array(800);this.n=0}}}return true}}" +
    "registerProcessor('tap',Tap);";

  // Resampler state, for browsers that run the microphone at 44.1 or 48 kHz.
  var ratio = 1, rsPos = 0, rsLast = 0;
  function onChunk(chunk) {
    if (!running) return;
    var data = chunk;
    if (ratio !== 1) {
      var out = [];
      while (rsPos < chunk.length) {
        var i = Math.floor(rsPos), f = rsPos - i;
        var a = i === 0 ? rsLast : chunk[i - 1], b = chunk[i];
        out.push(a + (b - a) * f);
        rsPos += ratio;
      }
      rsPos -= chunk.length; rsLast = chunk[chunk.length - 1];
      data = out;
    }
    var sum = 0;
    for (var k = 0; k < data.length; k++) {
      var v = Math.max(-1, Math.min(1, data[k]));
      sum += v * v;
      sendBuf[sendFill++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (sendFill === CHUNK) {
        pcm.push(sendBuf); pcmLen += CHUNK;
        if (ws && ws.readyState === 1) ws.send(sendBuf.buffer);
        sendBuf = new Int16Array(CHUNK); sendFill = 0;
      }
    }
    level = Math.min(1, Math.sqrt(sum / Math.max(1, data.length)) * 12);
  }

  function onMessage(ev) {
    var m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.type === "Turn") {
      var text = (m.transcript || "").trim();
      if (!text) return;
      var id = (m.turn_order || 0) + 1;
      var w = m.words && m.words[0];
      var start = w && typeof w.start === "number" ? w.start / 1000 : (Date.now() - startedAt) / 1000;
      turns[id] = { id: id, start: start, time: clock(start), text: text, spk: spkIndex(m.speaker_label, labels), done: !!m.end_of_turn };
      if (cb.onLine) cb.onLine(turns[id]);
    } else if (m.type === "error" || m.error) {
      liveError = String(m.error || m.message || "The live transcript stopped.");
      if (cb.onWarn) cb.onWarn(liveError);
    }
  }

  function openStream(token) {
    var q = new URLSearchParams({
      sample_rate: String(RATE),
      speech_model: cfg.streamModel || "assemblyai-stt-3-7-realtime",
      speaker_labels: "true",
      token: token
    });
    if (cfg.maxSpeakers) q.set("max_speakers", String(Math.min(10, cfg.maxSpeakers)));
    return new Promise(function (resolve, reject) {
      var s = new WebSocket("wss://streaming.assemblyai.com/v3/ws?" + q.toString());
      s.binaryType = "arraybuffer";
      var opened = false;
      s.onopen = function () { opened = true; resolve(s); };
      s.onmessage = onMessage;
      s.onerror = function () { if (!opened) reject(new Error("Could not connect to AssemblyAI for the live transcript.")); };
      s.onclose = function (e) {
        if (!opened) return reject(new Error("AssemblyAI closed the live connection" + (e.reason ? ": " + e.reason : ".")));
        if (running) {
          // Keep recording: the full recording is still transcribed when you stop.
          liveError = "The live transcript stopped" + (e.reason ? " (" + e.reason + ")" : "") + ". Recording carries on; the full transcript is made when you stop.";
          if (cb.onWarn) cb.onWarn(liveError);
        }
      };
    });
  }

  function wav(samples) {
    var buf = new ArrayBuffer(44 + samples.length * 2), v = new DataView(buf);
    function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
    str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, "data"); v.setUint32(40, samples.length * 2, true);
    new Int16Array(buf, 44).set(samples);
    return new Blob([buf], { type: "audio/wav" });
  }

  function closeAudio() {
    running = false;
    try { if (source) source.disconnect(); if (node) node.disconnect(); } catch (e) { /* ignore */ }
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    if (ctx) ctx.close();
    stream = null; ctx = null; node = null; source = null; level = 0;
  }
  function closeStream() {
    if (!ws) return;
    try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "Terminate" })); } catch (e) { /* ignore */ }
    var s = ws; ws = null;
    setTimeout(function () { try { s.close(); } catch (e) { /* ignore */ } }, 1500);
  }

  window.Transcriber = {
    // Live recording needs the page served by server.py, a microphone and audio worklets.
    supported: function () {
      return /^https?:$/.test(location.protocol) && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
        typeof AudioWorkletNode !== "undefined" && typeof WebSocket !== "undefined";
    },
    configure: function (c) { cfg = c || {}; },
    start: function (callbacks) {
      cb = callbacks || {};
      pcm = []; pcmLen = 0; sendBuf = new Int16Array(CHUNK); sendFill = 0;
      labels = {}; turns = {}; ranges = {}; audio = null; liveError = ""; rsPos = 0; rsLast = 0;
      // Make the audio context now, while the click still counts: Chrome can
      // keep audio paused if it is first started later.
      try { ctx = new AudioContext({ sampleRate: RATE }); } catch (e) { ctx = new AudioContext(); }
      ctx.resume();
      return fetch("api/stream-token", { cache: "no-store" })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.token) throw new Error(j.error || "server.py could not start the live transcript."); return j.token; }); },
              function () { throw new Error("Could not reach server.py. Check it is still running in its window."); })
        .then(openStream)
        .then(function (s) {
          ws = s;
          return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
            .catch(function () { throw new Error("The microphone is blocked. Allow it from the icon in the address bar, then try again."); });
        })
        .then(function (s) {
          stream = s;
          // Firefox will not connect a microphone to a 16 kHz context: then
          // run at the microphone's own rate and resample here.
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
        })
        .catch(function (e) { closeAudio(); closeStream(); throw e; });
    },
    // Stops recording, then sends the whole recording for the final transcript.
    // Resolves with { lines, warning }.
    stop: function () {
      if (sendFill) { pcm.push(sendBuf.slice(0, sendFill)); pcmLen += sendFill; sendFill = 0; }
      closeAudio();
      closeStream();
      audio = new Int16Array(pcmLen);
      var o = 0; pcm.forEach(function (c) { audio.set(c, o); o += c.length; });
      pcm = [];
      var live = Object.keys(turns).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return turns[k]; });
      // Fill speakers AssemblyAI had not decided on yet from the line before.
      var last = 0;
      live.forEach(function (l) { if (l.spk < 0) l.spk = last; else last = l.spk; });
      live.forEach(function (l, i) { var next = live[i + 1]; ranges[l.id] = [l.start, next ? next.start : audio.length / RATE]; });
      if (audio.length < RATE) return Promise.resolve({ lines: live, warning: "" });
      var q = new URLSearchParams({ max_speakers: String(cfg.maxSpeakers || 7) });
      return fetch("api/transcribe?" + q.toString(), { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav(audio) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.utterances) throw new Error(j.error || "The final transcript failed."); return j.utterances; }); })
        .then(function (utts) {
          var map = {}; ranges = {};
          var lines = utts.filter(function (u) { return (u.text || "").trim(); }).map(function (u, i) {
            var id = i + 1, start = (u.start || 0) / 1000;
            ranges[id] = [start, (u.end || u.start || 0) / 1000];
            return { id: id, start: start, time: clock(start), text: u.text.trim(), spk: Math.max(0, spkIndex(u.speaker, map)) };
          });
          return { lines: lines.length ? lines : live, warning: lines.length ? "" : "The final transcript was empty, so the live one is shown." };
        }, function (e) {
          return { lines: live, warning: "Showing the live transcript: " + (e && e.message ? e.message : "the final pass failed") };
        });
    },
    cancel: function () { closeAudio(); closeStream(); pcm = []; audio = null; },
    elapsed: function () { return running ? (Date.now() - startedAt) / 1000 : 0; },
    clock: clock,
    level: function () { return level; },
    busy: function () { return 0; },
    liveError: function () { return liveError; },
    // Play a line back from the recording kept in memory.
    canPlay: function (id) { return !!(audio && ranges[id]); },
    play: function (id) {
      var r = ranges[id];
      if (!audio || !r) return;
      var from = Math.floor(r[0] * RATE), to = Math.min(audio.length, Math.max(from + RATE, Math.floor(r[1] * RATE)), from + RATE * 20);
      var pc = new AudioContext();
      var src = pc.createBufferSource();
      var buf = pc.createBuffer(1, to - from, RATE), ch = buf.getChannelData(0);
      for (var i = from; i < to; i++) ch[i - from] = audio[i] / 0x8000;
      src.buffer = buf; src.connect(pc.destination);
      src.onended = function () { pc.close(); };
      src.start();
    },
    forget: function () { audio = null; ranges = {}; }
  };
})();

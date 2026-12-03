/*
  Hi-fi prototype app. Plain JavaScript, no build step, no network.
  Screens: Board, Record transcript (with Upload a transcript), Your cards,
  Card (with Edit, past versions and Restore, and Mark done), Change history.
  All meeting, drafting and check output comes from data.js (decision Q4).
  The product name and the undecided switches live in data.js too.
*/
(function () {
  "use strict";

  var D = window.DEMO;
  var SW = D.SWITCHES || {};
  var APP = D.APP_NAME;
  var STORE_KEY = "hifi-demo-state-v2";
  var STAGES = { todo: "To do", doing: "In progress", done: "Done" };
  var PRIORITIES = ["High", "Medium", "Low"];
  var PRANK = { High: 0, Medium: 1, Low: 2 };
  var FIELDS = ["title", "desc", "due", "priority", "stage", "checkWhenDone"];
  var DAY = 24 * 60;
  var FLAG_RULE = SW.checkRule === "flag";

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function member(id) { for (var i = 0; i < D.members.length; i++) if (D.members[i].id === id) return D.members[i]; return null; }
  function mname(id) { var m = member(id); return m ? m.name : "Unknown"; }
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function parseDate(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmtDate(iso) {
    if (!iso) return "No due date";
    var d = parseDate(iso.slice(0, 10));
    return DAYS[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()];
  }
  function dueText(iso) { return iso ? "due " + fmtDate(iso) : "no due date"; }
  function fmtStamp(iso) { return fmtDate(iso.slice(0, 10)) + ", " + iso.slice(11, 16); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pick(card) { var o = {}; FIELDS.forEach(function (f) { o[f] = card[f]; }); o.override = !!card.override; return o; }
  function onOff(b) { return b ? "on" : "off"; }

  /* Which cards get the evidence check when marked done (switch checkRule). */
  function needsCheck(c) { return FLAG_RULE ? !!c.checkWhenDone : c.priority === "High"; }

  /* ---------------- state ---------------- */
  var state, ui = { busy: {}, menu: false, editing: null, dialog: null, lastHeard: 0, lastDrafts: 0, flash: null, uploadText: null, uploadErr: "", evidenceErr: "", checking: null };
  var recTimer = null;

  // A history entry: what changed, who did it (member id or null), and where it came from.
  function hist(at, what, who, source) { return { at: at, what: what, who: who || null, source: source }; }

  function freshState() {
    var cards = D.board.map(function (b) {
      var c = clone(b);
      c.status = "confirmed";
      c.suggested = null;
      c.checkWhenDone = !!b.producesWork;
      c.evidence = [];
      var label = D.meetings[b.meeting].label;
      var drafted = D.meetings[b.meeting].date + "T" + b.quote[0].time;
      c.versions = [{ n: 1, at: b.confirmedAt, by: b.owner, fields: pick(c), note: "Confirmed by " + mname(b.owner) }];
      c.history = [
        hist(drafted, "Drafted from " + label, null, label),
        hist(b.confirmedAt, "Confirmed", b.owner, "By hand")
      ];
      if (b.stage === "done") c.history.push(hist(b.due + "T17:00", "Marked done", b.owner, "By hand"));
      else if (b.stage === "doing") c.history.push(hist(b.confirmedAt.slice(0, 10) + "T18:30", "Moved to In progress", b.owner, "By hand"));
      return c;
    });
    return { v: 2, viewer: D.startViewer, clock: 0, rec: { status: "idle", source: null, heard: 0 }, cards: cards };
  }
  function load() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.v === 2) {
          // A reload during playback cannot resume the scripted audio: start that meeting again.
          if (s.rec.status === "recording" || s.rec.status === "making") s.rec = { status: "idle", source: null, heard: 0 };
          return s;
        }
      }
    } catch (e) { /* storage blocked: run from memory */ }
    return freshState();
  }
  function save() { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }

  function stampAt(clock) {
    var base = new Date(D.clockStart + ":00");
    base.setMinutes(base.getMinutes() + clock);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return base.getFullYear() + "-" + p(base.getMonth() + 1) + "-" + p(base.getDate()) + "T" + p(base.getHours()) + ":" + p(base.getMinutes());
  }
  function now() { return stampAt(state.clock); }
  function tick() { state.clock += 1; return now(); }

  function cardById(id) { for (var i = 0; i < state.cards.length; i++) if (state.cards[i].id === id) return state.cards[i]; return null; }
  function myDrafts() { return state.cards.filter(function (c) { return c.status === "draft" && c.owner === state.viewer; }); }
  function lineById(id) { for (var i = 0; i < D.transcript.length; i++) if (D.transcript[i].id === id) return D.transcript[i]; return null; }
  function draftReady(d, heard) { return Math.max.apply(null, d.lines) <= heard; }
  function onBoard(c) { return c.status === "confirmed" || c.status === "needs-owner" || (c.status === "draft" && c.waiting); }

  /* ---------------- icons (decorative) ---------------- */
  var I = {
    mark: '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="1" y="2" width="4.5" height="14" rx="1.3" fill="#fff"/><rect x="6.75" y="2" width="4.5" height="9.5" rx="1.3" fill="#fff"/><rect x="12.5" y="2" width="4.5" height="6" rx="1.3" fill="#fff"/></svg>',
    mic: function (s) { s = s || 18; return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8"/></svg>'; },
    upload: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
    check: function (s) { s = s || 22; return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'; },
    edit: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>',
    stop: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg>',
    inbox: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6l2-8z"/></svg>',
    chev: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
    warn: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 7v6M12 17h.01"/></svg>',
    link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/></svg>'
  };

  function avatar(id, size) {
    var m = member(id);
    if (!m) return "";
    return '<span class="avatar ' + (size || "") + '" style="background:' + m.colour + '" aria-hidden="true">' + esc(m.id) + "</span>";
  }
  function owner(id, size) {
    return '<span class="owner ' + (size || "") + '">' + avatar(id, size) + '<span class="owner-name">' + esc(mname(id)) + "</span></span>";
  }
  function pchip(p) { return '<span class="chip ' + esc(p) + '">' + esc(p) + "</span>"; }
  function doneChip(c) {
    return c.override
      ? '<span class="chip overridden">' + I.check(13) + "Done (check overridden)</span>"
      : '<span class="chip done">' + I.check(13) + "Done</span>";
  }

  /* ---------------- routing ---------------- */
  function route() {
    var h = (location.hash || "#/board").replace(/^#\/?/, "");
    var parts = h.split("/");
    return { name: parts[0] || "board", id: parts[1] || null, sub: parts[2] || null };
  }
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }

  /* ---------------- top bar ---------------- */
  function topbar(r) {
    var n = myDrafts().length;
    var recording = state.rec.status === "recording";
    var recBtn = recording
      ? '<a class="btn btn-rec" href="#/record"><span class="rec-dot"></span>Recording <span data-rec-clock>' + esc(meetingClock()) + "</span></a>"
      : '<a class="btn btn-primary" href="#/record">' + I.mic(18) + "Record transcript</a>";
    var me = state.viewer;
    var menu = "";
    if (ui.menu) {
      menu = '<div class="menu" role="menu"><div class="menu-label">Viewing as</div>' +
        D.members.map(function (m) {
          var on = m.id === me;
          return '<button role="menuitemradio" aria-checked="' + on + '" data-act="viewer" data-id="' + m.id + '">' + avatar(m.id, "sm") + esc(m.name) + (on ? '<span class="tick">' + I.check(16) + "</span>" : "") + "</button>";
        }).join("") +
        '<hr><div class="menu-label">Demo time: ' + esc(fmtStamp(now())) + "</div>" +
        (state.rec.status === "done" ? '<button class="menu-reset" role="menuitem" data-act="next-day">Next day (skip 24 hours)</button>' : '<div class="menu-note">Next day appears once Meeting 3 is in.</div>') +
        '<button class="menu-reset" role="menuitem" data-act="ask-reset">Reset demo</button></div>';
    }
    return '<header class="topbar">' +
      '<a class="brand" href="#/board"><span class="brand-mark">' + I.mark + '</span><span><div class="brand-name">' + esc(APP) + '</div><div class="brand-team">' + esc(D.team) + "</div></span></a>" +
      '<nav class="nav" aria-label="Main">' +
      '<a href="#/board"' + (r.name === "board" || r.name === "card" ? ' aria-current="page"' : "") + ">Board</a>" +
      '<a href="#/cards"' + (r.name === "cards" ? ' aria-current="page"' : "") + ">Your cards" + (n ? ' <span class="badge" aria-label="' + n + ' waiting">' + n + "</span>" : "") + "</a>" +
      '<a href="#/history"' + (r.name === "history" ? ' aria-current="page"' : "") + ">Change history</a>" +
      "</nav>" +
      '<div class="spacer"></div>' + recBtn +
      '<div class="viewer"><button class="viewer-btn" aria-haspopup="menu" aria-expanded="' + ui.menu + '" data-act="menu">' + avatar(me) +
      '<span class="viewer-text"><small>Viewing as</small><b>' + esc(mname(me)) + "</b></span>" + I.chev + "</button>" + menu + "</div>" +
      "</header>";
  }

  /* ---------------- private reminder (decision Q12) ---------------- */
  // Only the owner sees it: it is built from the viewer's own drafts.
  function reminder(where) {
    var list = myDrafts();
    if (!list.length) return "";
    var waiting = list.filter(function (c) { return c.waiting; }).length;
    var deadline = fmtStamp(stampAt(Math.min.apply(null, list.map(function (c) { return c.draftedClock; })) + DAY));
    var n = list.length, cards = n === 1 ? "1 card" : n + " cards";
    var msg = waiting
      ? (waiting === n ? (n === 1 ? "This card has" : "These cards have") : waiting + " of these cards have") + " waited more than 24 hours, so the board now shows " + (waiting === 1 ? "it" : "them") + " as Waiting for " + esc(mname(state.viewer)) + "."
      : cards + " from " + esc(D.meetings[3].label) + " " + (n === 1 ? "waits" : "wait") + " for you. Not confirmed by " + esc(deadline) + ", " + (n === 1 ? "it shows" : "they show") + " on the board as Waiting for " + esc(mname(state.viewer)) + ".";
    return '<div class="notice' + (waiting ? " late" : "") + '" role="status"><span class="ic">' + I.bell + '</span><div><b>Only you see this.</b> ' + msg + "</div>" +
      (where === "board" ? '<a class="btn btn-sm" href="#/cards">Confirm your cards</a>' : "") + "</div>";
  }

  /* ---------------- screen 1: board ---------------- */
  function sortCards(list) {
    return list.slice().sort(function (a, b) {
      var ad = a.due || "9999", bd = b.due || "9999";
      return (PRANK[a.priority] - PRANK[b.priority]) || (ad < bd ? -1 : ad > bd ? 1 : 0);
    });
  }
  function boardScreen() {
    var shown = state.cards.filter(onBoard);
    var cols = ["todo", "doing", "done"].map(function (st) {
      var list = sortCards(shown.filter(function (c) { return c.stage === st; }));
      var tiles = list.map(tile).join("") || '<div class="column-empty">No cards</div>';
      return '<section class="column" data-stage="' + st + '" aria-label="' + STAGES[st] + '"><div class="column-head"><h2>' + STAGES[st] + '</h2><span class="count">' + list.length + "</span></div>" + tiles + "</section>";
    }).join("");
    return '<div class="page-head"><div><h1>Board</h1></div></div>' + reminder("board") + '<div class="board">' + cols + "</div>";
  }
  function tile(c) {
    var needs = c.status === "needs-owner";
    var waiting = c.status === "draft" && c.waiting;
    var who = needs ? '<span class="chip needs">Needs an owner</span>'
      : waiting ? '<span class="chip waiting">Waiting for ' + esc(mname(c.owner)) + "</span>"
      : owner(c.owner);
    var right = c.stage === "done" ? doneChip(c) : '<span class="tile-meta">' + esc(D.meetings[c.meeting].label) + "</span>";
    // Only the owner can drag their own card (Q13: only the owner edits).
    var drag = canDrag(c) ? ' draggable="true" data-drag="' + esc(c.id) + '" title="Drag to another column to move it"' : ' draggable="false"';
    return '<a class="tile' + (canDrag(c) ? " can-drag" : "") + (c.stage === "done" ? " is-done" : "") + (needs ? " is-needs" : "") + (waiting ? " is-waiting" : "") + (ui.flash === c.id ? " flash" : "") + '" href="#/card/' + esc(c.id) + '"' + drag + ">" +
      '<div class="tile-top">' + pchip(c.priority) + '<span class="tile-due">' + (c.due ? "Due " + esc(fmtDate(c.due)) : "No due date") + "</span></div>" +
      '<div class="tile-title">' + esc(c.title) + "</div>" +
      '<div class="tile-foot">' + who + right + "</div></a>";
  }

  /* ---------------- screen 2: record transcript ---------------- */
  function meetingClock() {
    // The scripted meeting (14:20 to about 14:38) plays back in about 38 seconds.
    // The clock is interpolated between the transcript's own time stamps, so it never runs ahead of them.
    var e = state.rec.status === "recording" ? (Date.now() - state.rec.startedAt) / 1000 : (state.rec.heard ? D.meetingEndAt : 0);
    var start = toMin(D.meetingStart);
    var pts = [[0, 0]].concat(D.transcript.map(function (l) { return [l.at, (toMin(l.time) - start) * 60 + 30]; }));
    pts.push([D.meetingEndAt, pts[pts.length - 1][1] + 20]);
    var sec = pts[pts.length - 1][1];
    for (var k = 1; k < pts.length; k++) {
      if (e <= pts[k][0]) { var a = pts[k - 1], b = pts[k]; sec = a[1] + (b[1] - a[1]) * (e - a[0]) / (b[0] - a[0]); break; }
    }
    var m = Math.floor(sec / 60), s2 = Math.floor(sec % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s2 < 10 ? "0" : "") + s2;
  }
  function toMin(hhmm) { var p = hhmm.split(":"); return +p[0] * 60 + +p[1]; }
  function heardLines() { return D.transcript.filter(function (l) { return l.id <= state.rec.heard; }); }
  function readyDrafts() { var h = state.rec.heard; return D.drafts.filter(function (d) { return draftReady(d, h); }); }

  function recordScreen() {
    var r = state.rec;
    var head = '<div class="page-head"><div><h1>Record transcript</h1><p class="sub">' + esc(D.meetings[3].label) + " · " + esc(fmtDate(D.meetings[3].date)) + "</p></div></div>";
    if (r.status === "idle") {
      return head + '<div class="panel rec-start">' +
        '<div class="mic-ring"><span>' + I.mic(34) + "</span></div>" +
        "<h2>Record this meeting</h2>" +
        "<p>Uses this laptop's microphone, for a meeting in the room. While you talk, cards are drafted for whoever said they would do something. Each owner then confirms their own cards.</p>" +
        '<button class="btn btn-primary btn-lg" data-act="rec-start">' + I.mic(20) + "Record transcript</button>" +
        '<div class="alt">Already have a transcript from another tool? <a href="#/upload">Upload a transcript</a></div>' +
        "</div>";
    }
    if (r.status === "making") {
      return head + '<div class="panel making"><div class="spinner" aria-hidden="true"></div><h2>Making cards</h2><p>Sending each owner only their own cards to confirm.</p></div>';
    }
    var lines = heardLines();
    var drafts = r.status === "done" ? state.cards.filter(function (c) { return c.meeting === 3 && c.fromMeeting; }) : readyDrafts();
    var bar;
    if (r.status === "recording") {
      bar = '<div class="panel rec-bar"><span class="rec-live"><span class="rec-dot"></span>Recording</span><span class="rec-time" data-rec-clock>' + esc(meetingClock()) + "</span>" +
        '<span class="meta">This laptop\'s microphone</span><span class="spacer"></span>' +
        '<button class="btn btn-rec" data-act="rec-stop">' + I.stop + "Stop and make cards</button></div>";
    } else {
      var owners = {}; state.cards.forEach(function (c) { if (c.meeting === 3 && c.fromMeeting) owners[c.draftOwner] = 1; });
      var mine = myDrafts().length;
      bar = '<div class="panel summary"><span class="ic">' + I.check(24) + "</span><div><h2>" + esc(D.meetings[3].label) + " is in</h2><p>" +
        (r.source === "upload" ? "From an uploaded transcript. " : "Recorded on this laptop. ") +
        drafts.length + " cards drafted for " + Object.keys(owners).length + " people. Each owner confirms their own.</p></div><span class=\"spacer\"></span>" +
        (mine ? '<a class="btn btn-primary" href="#/cards">Confirm your cards (' + mine + ")</a>" : '<a class="btn" href="#/board">Go to the board</a>') + "</div>" +
        '<p class="demo-note">This demo has one scripted meeting. To record it again, choose Reset demo in the Viewing as menu.</p>';
    }
    var newFrom = ui.lastHeard;
    var lineHtml = lines.map(function (l) {
      return '<li class="line' + (l.id > newFrom ? " new" : "") + '"><time>' + esc(l.time) + '</time><span class="who">' + avatar(l.who, "sm") + esc(mname(l.who)) + "</span><span>" + esc(l.text) + "</span></li>";
    }).join("");
    var listening = r.status === "recording" ? '<div class="listening"><span class="dots"><span></span><span></span><span></span></span>Listening</div>' : "";
    var dNew = ui.lastDrafts;
    var draftHtml = drafts.map(function (d, i) {
      var who = d.draftOwner || d.owner;
      return '<div class="draft-row' + (r.status === "recording" && i >= dNew ? " new" : "") + '">' + avatar(who) +
        '<div class="body"><div class="t">' + esc(d.title) + '</div><div class="m">' + statusChip(d) + esc(mname(who)) + " · " + esc(dueText(d.due)) + "</div></div></div>";
    }).join("") || '<div class="empty-pane">' + (r.status === "recording" ? "Cards appear here when someone says they will do something." : "No cards were drafted.") + "</div>";
    ui.lastHeard = state.rec.heard; ui.lastDrafts = drafts.length;
    var draftTitle = r.status === "recording" ? "Cards being drafted from this meeting" : "Cards drafted from this meeting";
    return head + bar + '<div class="rec-layout">' +
      '<section class="panel pane" aria-label="Transcript"><div class="pane-head"><h2>Transcript</h2><span>' + lines.length + " lines</span></div><ol class=\"lines\" aria-live=\"polite\">" + lineHtml + "</ol>" + listening + "</section>" +
      '<section class="panel pane" aria-label="' + draftTitle + '"><div class="pane-head"><h2>' + draftTitle + "</h2><span>" + drafts.length + "</span></div>" + draftHtml + "</section>" +
      "</div>";
  }

  function statusChip(d) {
    if (!d.status || d.status === "draft") return d.waiting ? '<span class="chip waiting">Waiting</span>' : '<span class="chip draft">Draft</span>';
    if (d.status === "confirmed") return '<span class="chip done">Confirmed</span>';
    if (d.status === "needs-owner") return '<span class="chip needs">Needs an owner</span>';
    return '<span class="chip Low">Deleted</span>';
  }
  function sampleTranscript() {
    return D.transcript.map(function (l) { return "[" + l.time + "] " + mname(l.who) + ": " + l.text; }).join("\n");
  }
  function uploadScreen() {
    if (state.rec.status !== "idle") return recordScreen();
    if (ui.uploadText === null) ui.uploadText = sampleTranscript();
    return '<div class="page-head"><div><div class="crumbs"><a href="#/record">Record transcript</a><span>›</span><span>Upload</span></div><h1>Upload a transcript</h1><p class="sub">' + esc(D.meetings[3].label) + " · " + esc(fmtDate(D.meetings[3].date)) + "</p></div></div>" +
      '<div class="panel upload"><p class="hint">Paste a transcript from another tool, or choose a text file. Each line needs the speaker\'s name, so cards go to the right person.</p>' +
      '<label class="sr-only" for="up-text">Transcript</label><textarea id="up-text" spellcheck="false">' + esc(ui.uploadText) + "</textarea>" +
      '<div class="row"><button type="button" class="btn" data-act="pick-file">' + I.upload + 'Choose a file</button><input id="up-file" class="sr-only" tabindex="-1" aria-hidden="true" type="file" accept=".txt,.vtt,.srt,text/plain" data-act="up-file">' +
      '<span class="spacer" style="flex:1"></span>' + (ui.uploadErr ? '<span class="err" role="alert">' + esc(ui.uploadErr) + "</span>" : "") +
      '<a class="btn" href="#/record">Cancel</a><button class="btn btn-primary" data-act="up-go">Make cards</button></div></div>';
  }

  function startRecording() {
    state.rec = { status: "recording", source: "record", heard: 0, startedAt: Date.now() };
    ui.lastHeard = 0; ui.lastDrafts = 0;
    save();
    runTimer();
    render();
  }
  function runTimer() {
    clearInterval(recTimer);
    recTimer = setInterval(function () {
      if (state.rec.status !== "recording") { clearInterval(recTimer); return; }
      var e = (Date.now() - state.rec.startedAt) / 1000;
      var heard = 0;
      D.transcript.forEach(function (l) { if (l.at <= e) heard = l.id; });
      var nodes = document.querySelectorAll("[data-rec-clock]");
      for (var i = 0; i < nodes.length; i++) nodes[i].textContent = meetingClock();
      if (heard !== state.rec.heard) {
        state.rec.heard = heard;
        // Only the record screen changes; elsewhere just the clock text updates, so typing is never lost.
        if (route().name === "record") renderKeepScroll();
      }
      if (e >= D.meetingEndAt + 1.5 && route().name === "record") {
        // Meeting over: nudge towards Stop without stopping by itself.
        var stop = document.querySelector('[data-act="rec-stop"]');
        if (stop && !stop.classList.contains("ready")) { stop.classList.add("ready"); }
      }
    }, 150);
  }
  function stopRecording(source) {
    clearInterval(recTimer);
    if (source === "upload") state.rec = { status: "making", source: "upload", heard: D.transcript.length };
    else { state.rec.status = "making"; }
    render();
    setTimeout(function () {
      var at = tick();
      var label = D.meetings[3].label;
      readyDrafts().forEach(function (d) {
        var c = {
          id: d.id, title: d.title, desc: d.desc, due: d.due, priority: d.priority, stage: "todo",
          owner: d.owner, draftOwner: d.owner, meeting: 3, fromMeeting: true, status: "draft",
          producesWork: !!d.producesWork, checkWhenDone: !!d.producesWork, evidence: [],
          draftedClock: state.clock,
          suggested: { priority: d.priority, reason: d.reason, check: !!d.producesWork },
          quote: d.lines.map(function (id) { var l = lineById(id); return { who: l.who, time: l.time, text: l.text }; })
        };
        c.versions = [{ n: 1, at: at, by: null, fields: pick(c), note: "Drafted from " + label }];
        c.history = [hist(at, "Drafted from " + label, null, label)];
        state.cards.push(c);
      });
      state.rec.status = "done";
      save();
      render();
    }, 1600);
  }

  /* ---------------- time passing (demo control) ---------------- */
  function nextDay() {
    state.clock += DAY;
    var late = 0;
    state.cards.forEach(function (c) {
      if (c.status === "draft" && !c.waiting && state.clock - c.draftedClock >= DAY) {
        c.waiting = true; late++;
        c.history.push(hist(stampAt(c.draftedClock + DAY), "Not confirmed after 24 hours: shown on the board as Waiting for " + mname(c.owner), null, "24 hours passed"));
      }
    });
    save();
    return late;
  }

  /* ---------------- screen 3: your cards ---------------- */
  function quoteBlock(c) {
    return '<div class="quote-label">Where it came from: ' + esc(D.meetings[c.meeting].label) + "</div>" +
      '<div class="quote">' + c.quote.map(function (q) {
        return '<div class="q"><time>' + esc(q.time) + "</time><b>" + esc(mname(q.who)) + ":</b><span>“" + esc(q.text) + "”</span></div>";
      }).join("") + "</div>";
  }
  function cardsScreen() {
    var list = myDrafts();
    var head = '<div class="page-head"><div><h1>Cards from today\'s meeting</h1><p class="sub">' +
      (list.length ? esc(D.meetings[3].label) + " · " + esc(fmtDate(D.meetings[3].date)) + " · " + list.length + " assigned to you, " + esc(mname(state.viewer)) : "Assigned to you, " + esc(mname(state.viewer))) +
      "</p></div></div>";
    if (!list.length) {
      var anyMeeting = state.rec.status === "done";
      return head + '<div class="panel empty"><div class="ic">' + (anyMeeting ? I.check(28) : I.inbox) + "</div>" +
        (anyMeeting
          ? "<h2>You're all caught up</h2><p>Nothing from the last meeting is waiting for you. Your confirmed cards are on the board.</p><a class=\"btn btn-primary\" href=\"#/board\">Go to the board</a>"
          : "<h2>No cards waiting for you</h2><p>When a meeting is recorded, the cards assigned to you show up here for you to confirm.</p><a class=\"btn btn-primary\" href=\"#/record\">" + I.mic(18) + "Record transcript</a>") +
        "</div>";
    }
    var editIdx = -1;
    list.forEach(function (c, i) { if (ui.editing === c.id) editIdx = i; });
    return head + reminder("cards") + '<div class="confirm-grid">' + list.map(function (c, i) {
      // Cards in a row share a height so the buttons line up, unless the row holds an open editor.
      var partnerEditing = editIdx >= 0 && editIdx !== i && Math.floor(editIdx / 2) === Math.floor(i / 2);
      return ui.editing === c.id ? draftEditor(c) : confirmCard(c, partnerEditing);
    }).join("") + "</div>";
  }
  // The per-card "Check when done" setting, only under checkRule "flag".
  function checkToggle(c, inForm) {
    if (!FLAG_RULE) return "";
    var sug = c.suggested && c.suggested.check !== undefined ? c.suggested.check : !!c.producesWork;
    var help = "Suggested " + onOff(sug) + (sug ? ": this card produces a piece of work" : ": an action, not a piece of work");
    var input = '<input type="checkbox" name="checkWhenDone"' + (c.checkWhenDone ? " checked" : "") + (inForm ? "" : ' aria-label="Check when done" data-act="toggle-check" data-id="' + esc(c.id) + '"') + ">";
    return inForm
      ? '<div class="field"><label class="switch">' + input + "<span>Check when done</span></label><div class=\"help\">" + esc(help) + "</div></div>"
      : "<dt>Check when done</dt><dd><label class=\"switch\">" + input + "<span>" + (c.checkWhenDone ? "On" : "Off") + '</span></label><span class="reason">' + esc(help) + "</span></dd>";
  }
  function confirmCard(c, alone) {
    return '<article class="panel confirm' + (alone ? " alone" : "") + '" data-card="' + esc(c.id) + '">' +
      '<div class="confirm-top">' + (c.waiting ? '<span class="chip waiting">Waiting</span>' : '<span class="chip draft">Draft</span>') + "<span>" + esc(D.meetings[c.meeting].label) + " · " + esc(fmtDate(D.meetings[c.meeting].date)) + "</span></div>" +
      "<h2>" + esc(c.title) + "</h2>" +
      owner(c.owner, "lg") +
      '<dl class="facts"><dt>Priority</dt><dd>' + pchip(c.priority) + (c.suggested ? '<span class="reason">Suggested: ' + esc(c.suggested.reason) + "</span>" : "") + "</dd>" +
      "<dt>Due</dt><dd><b>" + esc(fmtDate(c.due)) + "</b></dd>" + checkToggle(c, false) + "</dl>" +
      quoteBlock(c) +
      '<div class="ask"><p>Assigned to you from this meeting. Will you do it?</p><div class="btns">' +
      '<button class="btn btn-primary" data-act="yes" data-id="' + esc(c.id) + '">' + I.check(18) + "Yes</button>" +
      '<button class="btn" data-act="edit-draft" data-id="' + esc(c.id) + '">' + I.edit + "Edit</button>" +
      '<button class="btn" data-act="follow" data-id="' + esc(c.id) + '">Follow up</button>' +
      "</div></div></article>";
  }
  function fieldsForm(c, opts) {
    var stageOpts = ["todo", "doing"].concat(c.stage === "done" ? ["done"] : []);
    return '<div class="form">' +
      '<div class="field"><label for="f-title">Title</label><input id="f-title" name="title" value="' + esc(c.title) + '"></div>' +
      '<div class="two"><div class="field"><label for="f-due">Due</label><input id="f-due" name="due" type="date" value="' + esc(c.due || "") + '"></div>' +
      '<div class="field"><label for="f-pri">Priority</label><select id="f-pri" name="priority">' + PRIORITIES.map(function (p) {
        return "<option" + (p === c.priority ? " selected" : "") + ">" + p + "</option>";
      }).join("") + "</select>" + (c.suggested ? '<div class="help">Suggested ' + esc(c.suggested.priority) + ": " + esc(c.suggested.reason) + "</div>" : "") + "</div></div>" +
      (opts && opts.stage ? '<div class="field"><label for="f-stage">Stage</label><select id="f-stage" name="stage">' + stageOpts.map(function (s) {
        return '<option value="' + s + '"' + (s === c.stage ? " selected" : "") + ">" + STAGES[s] + "</option>";
      }).join("") + "</select>" + (c.stage !== "done" ? '<div class="help">To finish a card, use Mark done on the card.</div>' : "") + "</div>" : "") +
      checkToggle(c, true) +
      '<div class="field"><label for="f-desc">Description</label><textarea id="f-desc" name="desc" rows="3">' + esc(c.desc) + "</textarea></div>" +
      "</div>";
  }
  function deleteZone(c) {
    return '<div class="danger-zone"><p>Drafted by mistake, such as a joke turned into a task?</p><button class="btn btn-danger" data-act="ask-delete" data-id="' + esc(c.id) + '">Delete card</button></div>';
  }
  function draftEditor(c) {
    return '<article class="panel confirm" data-card="' + esc(c.id) + '">' +
      '<div class="confirm-top"><span class="chip draft">Draft</span><span>Editing · ' + esc(D.meetings[c.meeting].label) + "</span></div>" +
      "<h2>Edit card</h2>" +
      '<form data-form="draft" data-id="' + esc(c.id) + '">' + fieldsForm(c) +
      quoteBlock(c) +
      '<div class="ask"><div class="form-actions"><button type="submit" class="btn btn-primary">' + I.check(18) + 'Save and confirm</button><button type="button" class="btn" data-act="cancel-edit">Cancel</button></div></div></form>' +
      deleteZone(c) + "</article>";
  }

  /* ---------------- screen 4: card ---------------- */
  function notOnBoard() {
    return '<div class="page-head"><div><div class="crumbs"><a href="#/board">Board</a></div><h1>Card</h1></div></div><div class="panel empty"><div class="ic">' + I.inbox + "</div><h2>This card is not on the board</h2><p>It may have been deleted, or it is still waiting for its owner to confirm it.</p><a class=\"btn btn-primary\" href=\"#/board\">Go to the board</a></div>";
  }
  function timeline(c) {
    return c.history.slice().reverse().map(function (h) {
      return "<li><time>" + esc(fmtStamp(h.at)) + " · " + esc(h.who ? mname(h.who) : h.source) + "</time>" + esc(h.what) + "</li>";
    }).join("");
  }
  function evidenceBlock(c) {
    if (!c.evidence || !c.evidence.length) return "";
    var items = c.evidence.map(function (e) {
      return '<li><span class="ev-ic">' + (e.kind === "file" ? I.file : I.link) + "</span>" + esc(e.value) + "</li>";
    }).join("");
    var res = c.check ? (c.check.result === "looks"
      ? '<p class="verdict-line ok">' + I.check(16) + " Looks done: " + esc(c.check.text) + "</p>"
      : '<p class="verdict-line miss">This part seems missing: ' + esc(c.check.text) + (c.override ? " Marked done anyway." : "") + "</p>") : "";
    return '<section><div class="section-label">Evidence</div><ul class="ev-list">' + items + "</ul>" + res + "</section>";
  }
  function cardScreen(id, sub) {
    var c = cardById(id);
    if (!c || !onBoard(c)) return notOnBoard();
    var isOwner = c.status === "confirmed" && c.owner === state.viewer;
    if (sub === "edit" && isOwner) return cardEditor(c);
    if (sub === "done" && isOwner && c.stage !== "done" && needsCheck(c)) { ui.screen = "Mark done"; return doneScreen(c); }
    var waiting = c.status === "draft";
    var crumbs = '<div class="crumbs"><a href="#/board">Board</a><span>›</span><span>' + esc(STAGES[c.stage]) + "</span></div>";
    var actions = "";
    if (isOwner) {
      if (c.stage !== "done") actions += needsCheck(c)
        ? '<a class="btn btn-ok" href="#/card/' + esc(c.id) + '/done">' + I.check(18) + "Mark done</a>"
        : '<button class="btn btn-ok" data-act="quick-done" data-id="' + esc(c.id) + '">' + I.check(18) + "Mark done</button>";
      actions += '<a class="btn btn-primary" href="#/card/' + esc(c.id) + '/edit">' + I.edit + "Edit</a>";
    }
    if (waiting && c.owner === state.viewer) actions += '<a class="btn btn-primary" href="#/cards">Confirm in Your cards</a>';
    if (c.status === "needs-owner" && SW.takeNeedsOwner) actions += '<button class="btn btn-primary" data-act="take" data-id="' + esc(c.id) + '">I\'ll take it</button>';
    var head = '<div class="page-head"><div>' + crumbs + "<h1>Card</h1></div>" + (actions ? '<div class="head-actions">' + actions + "</div>" : "") + "</div>";
    var ownerRow = c.status === "needs-owner"
      ? '<div class="v"><span class="chip needs">Needs an owner</span></div><div class="reason" style="margin-top:6px">Followed up by ' + esc(mname(c.followedBy)) + "</div>"
      : waiting ? '<div class="v">' + owner(c.owner, "lg") + '</div><div class="v" style="margin-top:8px"><span class="chip waiting">Waiting for ' + esc(mname(c.owner)) + "</span></div>"
      : '<div class="v">' + owner(c.owner, "lg") + "</div>";
    var sugg = c.suggested && c.suggested.priority !== c.priority ? '<span class="reason">Suggested ' + esc(c.suggested.priority) + "</span>" : "";
    var stage = c.stage === "done" ? doneChip(c) : esc(STAGES[c.stage]);
    var checkRow = FLAG_RULE ? '<div class="side-row"><div class="k">Check when done</div><div class="v">' + (c.checkWhenDone ? "On" : "Off") + "</div></div>" : "";
    return head + '<div class="card-layout">' +
      '<div class="panel card-main">' +
      '<section><h2 style="font:600 24px/1.3 var(--head);margin:0 0 10px">' + esc(c.title) + "</h2><p>" + esc(c.desc) + "</p></section>" +
      "<section>" + quoteBlock(c).replace('class="quote-label"', 'class="section-label"') + "</section>" +
      evidenceBlock(c) +
      '<section><div class="section-label">This card\'s history</div><ol class="timeline">' + timeline(c) + "</ol></section>" +
      "</div>" +
      '<aside class="panel card-side">' +
      '<div class="side-row"><div class="k">Owner</div>' + ownerRow + "</div>" +
      '<div class="side-row"><div class="k">Priority</div><div class="v">' + pchip(c.priority) + sugg + "</div></div>" +
      '<div class="side-row"><div class="k">Due</div><div class="v"><b>' + esc(fmtDate(c.due)) + "</b></div></div>" +
      '<div class="side-row"><div class="k">Stage</div><div class="v">' + stage + "</div></div>" +
      checkRow +
      '<div class="side-row"><div class="k">From</div><div class="v">' + esc(D.meetings[c.meeting].label) + " · " + esc(fmtDate(D.meetings[c.meeting].date)) + "</div></div>" +
      "</aside></div>";
  }
  function diffText(prev, next) {
    var out = [];
    if (prev.title !== next.title) out.push("title changed");
    if (prev.due !== next.due) out.push("due " + fmtDate(prev.due) + " → " + fmtDate(next.due));
    if (prev.priority !== next.priority) out.push("priority " + prev.priority + " → " + next.priority);
    if (prev.stage !== next.stage) out.push(STAGES[prev.stage] + " → " + STAGES[next.stage]);
    if (FLAG_RULE && !!prev.checkWhenDone !== !!next.checkWhenDone) out.push("check when done " + onOff(prev.checkWhenDone) + " → " + onOff(next.checkWhenDone));
    if (prev.desc !== next.desc) out.push("description changed");
    return out.join(", ");
  }
  function cardEditor(c) {
    var vs = c.versions.slice().reverse().map(function (v, i) {
      var prev = c.versions[v.n - 2];
      var what = prev ? (v.note || diffText(prev.fields, v.fields)) : v.note;
      var current = i === 0;
      return '<li class="version"><div class="vt"><span class="vn">v' + v.n + '</span><span class="w">' + esc(fmtStamp(v.at)) + (v.by ? " · " + esc(mname(v.by)) : "") + "</span>" +
        (current ? '<span class="now">Current</span>' : '<button class="btn" data-act="restore" data-id="' + esc(c.id) + '" data-n="' + v.n + '">Restore</button>') +
        '</div><div class="vb"><div class="d">' + esc(what) + '</div><div class="w">' + esc(v.fields.priority) + " · " + esc(dueText(v.fields.due)) + " · " + esc(STAGES[v.fields.stage]) + "</div></div></li>";
    }).join("");
    return '<div class="page-head"><div><div class="crumbs"><a href="#/board">Board</a><span>›</span><a href="#/card/' + esc(c.id) + '">' + esc(c.title) + "</a><span>›</span><span>Edit</span></div><h1>Edit card</h1></div></div>" +
      '<div class="card-layout">' +
      '<div class="panel card-main"><form data-form="card" data-id="' + esc(c.id) + '">' + fieldsForm(c, { stage: true }) +
      '<div class="form-actions" style="margin-top:18px"><button type="submit" class="btn btn-primary">Save changes</button><a class="btn" href="#/card/' + esc(c.id) + '">Cancel</a></div></form>' +
      deleteZone(c) + "</div>" +
      '<aside class="panel card-side"><div class="section-label">Past versions</div><ol class="versions">' + vs + "</ol></aside>" +
      "</div>";
  }

  /* ---------------- screen 5: mark done with the evidence check (decision Q9) ---------------- */
  function scriptedCheck(c) {
    var s = D.checks[c.id] || D.checks["default"];
    var attempt = c.checkAttempts || 0;
    return (attempt > 0 && s.after) ? s.after : s.first;
  }
  function doneScreen(c) {
    var crumbs = '<div class="crumbs"><a href="#/board">Board</a><span>›</span><a href="#/card/' + esc(c.id) + '">' + esc(c.title) + "</a><span>›</span><span>Mark done</span></div>";
    var head = '<div class="page-head"><div>' + crumbs + "<h1>Mark done</h1><p class=\"sub\">" + esc(c.title) + " · " + esc(mname(c.owner)) + "</p></div></div>";
    var ev = (c.evidence || []).map(function (e) {
      return '<li><span class="ev-ic">' + (e.kind === "file" ? I.file : I.link) + "</span>" + esc(e.value) + "</li>";
    }).join("");
    var pending = c.pendingCheck; // result shown but not yet acted on
    var adding = (!pending || ui.addMore === c.id) && ui.checking !== c.id;
    var form = adding
      ? '<form data-form="evidence" data-id="' + esc(c.id) + '" class="ev-form">' +
        '<div class="field"><label for="ev-link">' + (ev ? "Add more evidence" : "Add evidence") + '</label><input id="ev-link" name="link" placeholder="Paste a link to the work, such as a shared document"></div>' +
        '<div class="ev-row"><span class="or">or</span><button type="button" class="btn" data-act="pick-ev-file">' + I.upload + 'Choose a file</button><input id="ev-file" class="sr-only" tabindex="-1" aria-hidden="true" type="file" data-act="ev-file">' +
        (ui.evFile ? '<span class="ev-chosen">' + I.file + esc(ui.evFile) + "</span>" : "") + "</div>" +
        (ui.evidenceErr ? '<p class="err" role="alert">' + esc(ui.evidenceErr) + "</p>" : "") +
        '<div class="form-actions"><button type="submit" class="btn btn-primary">Check it</button><a class="btn" href="#/card/' + esc(c.id) + '">Cancel</a></div></form>'
      : "";
    var verdict = "";
    if (ui.checking === c.id) {
      verdict = '<div role="status" class="panel verdict"><div class="spinner sm" aria-hidden="true"></div><div><h2>Checking</h2><p>Comparing the evidence with the card\'s description.</p></div></div>';
    } else if (pending && pending.result === "looks") {
      verdict = '<div role="status" class="panel verdict ok"><span class="ic">' + I.check(24) + '</span><div><h2>Looks done</h2><p>' + esc(cap(pending.text)) + '</p><div class="form-actions"><button class="btn btn-ok" data-act="finish-done" data-id="' + esc(c.id) + '">' + I.check(18) + 'Mark done</button><a class="btn" href="#/card/' + esc(c.id) + '">Cancel</a></div></div></div>';
    } else if (pending && pending.result === "missing" && ui.addMore === c.id) {
      verdict = '<div role="status" class="panel verdict miss"><span class="ic">' + I.warn + '</span><div><h2>This part seems missing</h2><p>' + esc(cap(pending.text)) + '</p><p class="fine">Add the missing part, then check again.</p></div></div>';
    } else if (pending && pending.result === "missing" && ui.addMore !== c.id) {
      verdict = '<div role="status" class="panel verdict miss"><span class="ic">' + I.warn + '</span><div><h2>This part seems missing</h2><p>' + esc(cap(pending.text)) + '</p><div class="form-actions"><button class="btn btn-primary" data-act="add-more" data-id="' + esc(c.id) + '">Add more evidence</button><button class="btn" data-act="override" data-id="' + esc(c.id) + '">Mark done anyway</button><a class="btn btn-ghost" href="#/card/' + esc(c.id) + '">Cancel</a></div><p class="fine">Marking done anyway is kept on the card and in Change history.</p></div></div>';
    }
    return head + '<div class="done-layout">' +
      '<div class="panel done-main"><div class="section-label">What the card asks for</div><p class="desc">' + esc(c.desc) + "</p>" +
      (ev ? '<div class="section-label" style="margin-top:18px">Evidence added</div><ul class="ev-list">' + ev + "</ul>" : "") +
      form + "</div>" + verdict + "</div>";
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ---------------- screen 6: change history (read-only, decision Q8) ---------------- */
  function historyScreen() {
    var rows = [];
    state.cards.forEach(function (c) {
      // Someone else's draft is private until it shows on the board as Waiting (Q12).
      if (c.status === "draft" && !c.waiting && c.owner !== state.viewer) return;
      c.history.forEach(function (h, i) { rows.push({ c: c, h: h, i: i }); });
    });
    rows.sort(function (a, b) { return a.h.at < b.h.at ? 1 : a.h.at > b.h.at ? -1 : (b.i - a.i); });
    var body = rows.map(function (r) {
      var c = r.c, h = r.h;
      var title = onBoard(c) ? '<a href="#/card/' + esc(c.id) + '">' + esc(c.title) + "</a>" : esc(c.title) + (c.status === "deleted" ? ' <span class="muted">(deleted)</span>' : ' <span class="muted">(draft)</span>');
      return "<tr><td class=\"nowrap\">" + esc(fmtStamp(h.at)) + "</td><td>" + title + "</td><td>" + esc(h.what) + '</td><td class="nowrap">' + esc(h.source) + '</td><td class="nowrap">' +
        (h.who ? '<span class="who-cell">' + avatar(h.who, "sm") + esc(mname(h.who)) + "</span>" : '<span class="who-cell muted">' + (h.source === "24 hours passed" ? "Automatic" : "From the meeting") + "</span>") + "</td></tr>";
    }).join("");
    return '<div class="page-head"><div><h1>Change history</h1><p class="sub">Every change to every card, newest first. ' + rows.length + " changes.</p></div></div>" +
      '<div class="panel table-wrap"><table class="history"><thead><tr><th>When</th><th>Card</th><th>What changed</th><th>Source</th><th>Who</th></tr></thead><tbody>' + body + "</tbody></table></div>";
  }

  /* ---------------- actions ---------------- */
  function readForm(form) {
    var o = {};
    ["title", "due", "priority", "stage", "desc"].forEach(function (k) {
      var el = form.elements[k];
      if (el) o[k] = k === "title" || k === "desc" ? el.value.trim() : el.value;
    });
    if (form.elements.checkWhenDone) o.checkWhenDone = form.elements.checkWhenDone.checked;
    return o;
  }
  function applyEdit(c, vals, by) {
    var before = pick(c);
    FIELDS.forEach(function (f) {
      if (vals[f] === undefined) return;
      if (f === "due") c.due = vals.due || null; // an empty date means no due date
      else if (f === "checkWhenDone") c.checkWhenDone = !!vals.checkWhenDone;
      else if (f === "desc" || vals[f] !== "") c[f] = vals[f];
    });
    var after = pick(c);
    var d = diffText(before, after);
    if (!d) return false;
    var at = tick();
    c.versions.push({ n: c.versions.length + 1, at: at, by: by, fields: after, note: "" });
    c.history.push(hist(at, "Edited: " + d, by, "By hand"));
    return true;
  }
  function confirmDraft(c) {
    var at = tick();
    c.status = "confirmed";
    c.waiting = false;
    c.history.push(hist(at, "Confirmed", c.owner, "By hand"));
    c.versions[c.versions.length - 1].fields = pick(c);
  }
  function markDone(c, how) {
    var at = tick();
    var before = pick(c);
    c.stage = "done";
    c.override = how === "override";
    c.pendingCheck = null;
    c.versions.push({ n: c.versions.length + 1, at: at, by: c.owner, fields: pick(c), note: diffText(before, pick(c)) });
    var what = how === "override" ? "Marked done, check overridden. Seemed missing: " + c.check.text.split(".")[0]
      : how === "checked" ? "Marked done, check: looks done" : "Marked done";
    c.history.push(hist(at, what, c.owner, "By hand"));
  }

  /* ---------------- drag and drop on the board ---------------- */
  // The same rule as Edit: only the owner of a confirmed card can move it.
  function canDrag(c) { return c.status === "confirmed" && c.owner === state.viewer; }
  function moveCard(c, to) {
    var at = tick();
    c.stage = to;
    c.override = false; // leaving Done clears "check overridden", as Edit does
    c.versions.push({ n: c.versions.length + 1, at: at, by: c.owner, fields: pick(c), note: "" });
    c.history.push(hist(at, "Moved to " + STAGES[to] + " (dragged on the board)", c.owner, "By hand"));
  }
  function dropOn(id, to) {
    var c = cardById(id);
    if (!c || !canDrag(c) || c.stage === to || !STAGES[to]) return;
    if (to === "done") {
      // Done goes through Mark done, so a checked card still asks for evidence (Q9).
      if (needsCheck(c)) { go("#/card/" + c.id + "/done"); toast("Add evidence to finish: " + esc(c.title)); return; }
      markDone(c, "quick"); save(); setFlash(c.id); render();
      toast("Marked done: " + esc(c.title));
      return;
    }
    moveCard(c, to); save(); setFlash(c.id); render();
    toast("Moved to " + esc(STAGES[to]) + ": " + esc(c.title));
  }
  function elOf(ev) { var n = ev.target; return n && n.nodeType === 1 ? n : n && n.parentElement; }
  function dragColumn(ev) { var el = elOf(ev); return el ? el.closest(".column[data-stage]") : null; }
  function clearDrag() {
    ui.dragId = null;
    var nodes = document.querySelectorAll(".dragging, .drop-ok, .drag-active, [data-hint]");
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].classList.remove("dragging", "drop-ok", "drag-active");
      nodes[i].removeAttribute("data-hint");
    }
  }
  document.addEventListener("dragstart", function (ev) {
    var el = elOf(ev), t = el && el.closest("[data-drag]");
    if (!t) return;
    var c = cardById(t.getAttribute("data-drag"));
    if (!c || !canDrag(c)) { ev.preventDefault(); return; }
    ui.dragId = c.id;
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", c.id);
    t.classList.add("dragging");
    var board = document.querySelector(".board");
    if (board) board.classList.add("drag-active");
    var done = document.querySelector('.column[data-stage="done"] .column-head');
    if (done && c.stage !== "done") done.setAttribute("data-hint", needsCheck(c) ? "Drop here, then add evidence" : "Drop to mark done");
  });
  document.addEventListener("dragover", function (ev) {
    if (!ui.dragId) return;
    var col = dragColumn(ev), c = cardById(ui.dragId);
    var cols = document.querySelectorAll(".column.drop-ok");
    for (var i = 0; i < cols.length; i++) if (cols[i] !== col) cols[i].classList.remove("drop-ok");
    if (!col || !c || col.getAttribute("data-stage") === c.stage) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "move";
    col.classList.add("drop-ok");
  });
  document.addEventListener("dragleave", function (ev) {
    var col = dragColumn(ev);
    if (col && !(ev.relatedTarget && col.contains(ev.relatedTarget))) col.classList.remove("drop-ok");
  });
  document.addEventListener("drop", function (ev) {
    if (!ui.dragId) return;
    var col = dragColumn(ev), id = ui.dragId;
    ev.preventDefault();
    clearDrag();
    if (col) dropOn(id, col.getAttribute("data-stage"));
  });
  document.addEventListener("dragend", clearDrag);

  // Highlight a card on the board only if the board is opened soon after the action.
  function setFlash(id) { ui.flash = id; ui.flashAt = Date.now(); }
  var toastTimer = null;
  function toast(html) {
    var t = document.getElementById("toast");
    t.innerHTML = html;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 4200);
  }

  function leaveThen(id, fn) {
    var el = document.querySelector('[data-card="' + id + '"]');
    if (el && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.classList.add("leaving");
      setTimeout(fn, 330);
    } else fn();
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-act]");
    if (!t) {
      if (ui.menu && !ev.target.closest(".viewer")) { ui.menu = false; render(); }
      if (ui.dialog && ev.target.classList.contains("scrim")) { ui.dialog = null; render(); }
      return;
    }
    var act = t.getAttribute("data-act"), id = t.getAttribute("data-id");
    var c = id ? cardById(id) : null;
    switch (act) {
      case "menu": ui.menu = !ui.menu; render(); if (ui.menu) restoreFocus('.menu button[aria-checked="true"]'); break;
      case "viewer":
        state.viewer = id; ui.menu = false; ui.editing = null; save();
        // Someone else's edit or mark-done page is not theirs to see (Q13).
        var r = route();
        if (r.name === "card" && r.sub) go("#/card/" + r.id); else render();
        toast("Now viewing as " + esc(mname(id)));
        break;
      case "next-day":
        ui.menu = false;
        var late = nextDay();
        render(); restoreFocus('[data-act="menu"]');
        toast("Moved on 24 hours, to " + esc(fmtStamp(now())) + "." + (late ? " " + late + (late === 1 ? " card" : " cards") + " not confirmed now " + (late === 1 ? "shows" : "show") + " as Waiting on the board." : ""));
        break;
      case "ask-reset":
        ui.menu = false; ui.dialogReturn = '[data-act="menu"]';
        ui.dialog = { kind: "reset" };
        render();
        break;
      case "do-reset":
        clearInterval(recTimer);
        try { window.localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
        state = freshState(); ui.dialog = null; ui.editing = null; ui.uploadText = null; ui.uploadErr = ""; ui.evFile = null; ui.addMore = null;
        save(); go("#/board"); toast("Demo reset. Meeting 3 has not been recorded yet.");
        break;
      case "close-dialog": ui.dialog = null; render(); restoreFocus(ui.dialogReturn); break;
      case "rec-start": startRecording(); break;
      case "rec-stop": stopRecording("record"); break;
      case "pick-file": var fi = document.getElementById("up-file"); if (fi) fi.click(); break;
      case "pick-ev-file": var ef = document.getElementById("ev-file"); if (ef) ef.click(); break;
      case "up-go":
        var ta = document.getElementById("up-text");
        ui.uploadText = ta ? ta.value : "";
        if (!ui.uploadText.trim()) { ui.uploadErr = "Paste a transcript or choose a file first."; render(); break; }
        ui.uploadErr = "";
        location.replace("#/record");
        stopRecording("upload");
        break;
      case "toggle-check":
        if (!c) break;
        c.checkWhenDone = t.checked;
        c.versions[c.versions.length - 1].fields = pick(c);
        save(); render(); restoreFocus('[data-act="toggle-check"][data-id="' + id + '"]');
        break;
      case "yes":
        if (!c || c.status !== "draft" || ui.busy[id]) break;
        ui.busy[id] = 1;
        leaveThen(id, function () {
          delete ui.busy[id];
          confirmDraft(c); save(); setFlash(c.id); render();
          toast("On the board: " + esc(c.title) + ' <a href="#/card/' + esc(c.id) + '">View card</a>');
        });
        break;
      case "edit-draft": ui.editing = id; render(); var f = document.getElementById("f-title"); if (f) f.focus(); break;
      case "cancel-edit": ui.editing = null; render(); break;
      case "follow":
        if (!c || c.status !== "draft" || ui.busy[id]) break;
        ui.busy[id] = 1;
        leaveThen(id, function () {
          delete ui.busy[id];
          var at = tick();
          c.status = "needs-owner"; c.followedBy = state.viewer; c.owner = null; c.waiting = false;
          c.history.push(hist(at, "Followed up: on the board as Needs an owner", state.viewer, "By hand"));
          save(); setFlash(c.id); render();
          toast("On the board as Needs an owner: " + esc(c.title));
        });
        break;
      case "take":
        if (!c || c.status !== "needs-owner") break;
        var att = tick();
        c.status = "confirmed"; c.owner = state.viewer;
        c.history.push(hist(att, "Taken: now owned by " + mname(state.viewer), state.viewer, "By hand"));
        save(); render();
        toast("You own this card now: " + esc(c.title));
        break;
      case "quick-done":
        if (!c || c.stage === "done" || c.owner !== state.viewer) break;
        markDone(c, "quick"); save(); setFlash(c.id); render();
        toast("Marked done: " + esc(c.title));
        break;
      case "add-more": ui.addMore = id; ui.evidenceErr = ""; render(); var el = document.getElementById("ev-link"); if (el) el.focus(); break;
      case "finish-done":
        if (!c || c.stage === "done") break;
        markDone(c, "checked"); save(); setFlash(c.id); go("#/board");
        toast("Marked done: " + esc(c.title));
        break;
      case "override":
        if (!c || c.stage === "done") break;
        markDone(c, "override"); save(); setFlash(c.id); go("#/board");
        toast("Marked done, check overridden: " + esc(c.title));
        break;
      case "ask-delete": ui.dialog = { kind: "delete", id: id }; ui.dialogReturn = '[data-act="ask-delete"][data-id="' + id + '"]'; render(); break;
      case "do-delete":
        var dc = cardById(ui.dialog.id);
        var at = tick();
        dc.status = "deleted";
        dc.history.push(hist(at, "Deleted", state.viewer, "By hand"));
        ui.dialog = null; ui.editing = null; save();
        toast("Deleted: " + esc(dc.title));
        if (route().name === "card") go("#/board"); else render();
        break;
      case "restore":
        var n = +t.getAttribute("data-n");
        var v = c.versions[n - 1];
        var before = pick(c);
        FIELDS.forEach(function (fk) { if (v.fields[fk] !== undefined) c[fk] = v.fields[fk]; });
        var d = diffText(before, pick(c));
        if (!d) { toast("Version " + n + " is the same as the current card."); break; }
        c.override = c.stage === "done" && !!v.fields.override;
        var at2 = tick();
        c.versions.push({ n: c.versions.length + 1, at: at2, by: state.viewer, fields: pick(c), note: "Restored version " + n });
        c.history.push(hist(at2, "Version " + n + " restored: " + d, state.viewer, "By hand"));
        save(); render();
        toast("Restored version " + n);
        break;
    }
  });

  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    var kind = form.getAttribute("data-form");
    if (!kind) return;
    ev.preventDefault();
    var c = cardById(form.getAttribute("data-id"));
    if (kind === "evidence") {
      var link = form.elements.link.value.trim();
      if (!link && !ui.evFile) { ui.evidenceErr = "Add a link or choose a file first."; render(); return; }
      ui.evidenceErr = "";
      var at = tick();
      if (link) c.evidence.push({ kind: "link", value: link, at: at });
      if (ui.evFile) c.evidence.push({ kind: "file", value: ui.evFile, at: at });
      ui.evFile = null; ui.addMore = null;
      var res = scriptedCheck(c);
      c.checkAttempts = (c.checkAttempts || 0) + 1;
      c.check = { result: res.result, text: res.text };
      c.pendingCheck = c.check;
      c.history.push(hist(tick(), "Evidence added, check: " + (res.result === "looks" ? "looks done" : "a part seems missing"), c.owner, "By hand"));
      save(); // saved now, so a reload during "Checking" keeps the evidence and the result
      ui.checking = c.id; render(); focusTitle();
      setTimeout(function () {
        if (ui.checking !== c.id) return;
        ui.checking = null; render();
        var b = document.querySelector(".verdict .btn"); if (b) b.focus();
      }, 1200);
      return;
    }
    var vals = readForm(form);
    if (!vals.title) { toast("A card needs a title."); return; }
    if (kind === "draft") {
      applyEdit(c, vals, state.viewer);
      ui.editing = null;
      confirmDraft(c);
      save(); setFlash(c.id); render();
      toast("Saved and on the board: " + esc(c.title) + ' <a href="#/card/' + esc(c.id) + '">View card</a>');
    } else {
      var changed = applyEdit(c, vals, state.viewer);
      if (c.stage !== "done") c.override = false;
      save();
      go("#/card/" + c.id);
      toast(changed ? "Saved. The old version is kept under Edit." : "No changes to save.");
    }
  });

  document.addEventListener("change", function (ev) {
    var act = ev.target.getAttribute("data-act");
    if (act === "ev-file") {
      var ef = ev.target.files && ev.target.files[0];
      if (ef) { var typed = document.getElementById("ev-link"); var keepLink = typed ? typed.value : ""; ui.evFile = ef.name; ui.evidenceErr = ""; render(); var tl = document.getElementById("ev-link"); if (tl) tl.value = keepLink; }
      return;
    }
    if (act !== "up-file") return;
    var file = ev.target.files && ev.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { ui.uploadText = String(reader.result || ""); ui.uploadErr = ""; render(); };
    reader.readAsText(file);
  });

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      if (ui.dialog) { ui.dialog = null; render(); restoreFocus(ui.dialogReturn); }
      else if (ui.menu) { ui.menu = false; render(); restoreFocus('[data-act="menu"]'); }
      else if (ui.editing) { var eid = ui.editing; ui.editing = null; render(); restoreFocus('[data-act="edit-draft"][data-id="' + eid + '"]'); }
    }
    if (ev.key === "Tab" && ui.dialog) {
      // Keep Tab inside the open dialog.
      var f = document.querySelectorAll(".dialog button");
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
      else if (!ev.target.closest(".dialog")) { ev.preventDefault(); first.focus(); }
    }
  });
  function restoreFocus(sel) { if (!sel) return; var el = document.querySelector(sel); if (el) el.focus(); }
  // Describe the focused element so it can be focused again after a redraw.
  function focusKey() {
    var a = document.activeElement;
    if (!a || a === document.body) return null;
    if (a.id) return "#" + a.id;
    var act = a.getAttribute("data-act"), id = a.getAttribute("data-id");
    if (act) return '[data-act="' + act + '"]' + (id ? '[data-id="' + id + '"]' : "");
    var href = a.getAttribute("href");
    if (href) return 'a[href="' + href + '"]';
    return null;
  }

  /* ---------------- dialog ---------------- */
  function dialog() {
    if (!ui.dialog) return "";
    if (ui.dialog.kind === "reset") {
      return '<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">Reset the demo?</h2><p>The board goes back to how it was before Meeting 3, and the demo time goes back to Tue 1 Dec, so the next tester starts from the same place.</p><div class="row"><button class="btn" data-act="close-dialog">Cancel</button><button class="btn btn-primary" data-act="do-reset">Reset demo</button></div></div></div>';
    }
    var c = cardById(ui.dialog.id);
    return '<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">Delete this card?</h2><p>“' + esc(c.title) + '” will be removed. Use this for cards that should never have been made. If it is a real task that is not yours, use Follow up instead.</p><div class="row"><button class="btn" data-act="close-dialog">Cancel</button><button class="btn btn-danger" data-act="do-delete">Delete card</button></div></div></div>';
  }

  /* ---------------- render ---------------- */
  function render() {
    var keep = focusKey();
    var r = route();
    var body;
    ui.screen = null;
    switch (r.name) {
      case "record": body = recordScreen(); break;
      case "upload": body = uploadScreen(); break;
      case "cards": body = cardsScreen(); break;
      case "card": body = cardScreen(r.id, r.sub); break;
      case "history": body = historyScreen(); break;
      default: body = boardScreen();
    }
    document.getElementById("app").innerHTML = topbar(r) + "<main>" + body + "</main>" + dialog();
    var titles = { record: "Record transcript", upload: "Upload a transcript", cards: "Your cards", card: ui.screen || "Card", board: "Board", history: "Change history" };
    document.title = (titles[r.name] || "Board") + " · " + APP;
    // Highlight a just-confirmed card once the board shows it, then let it go.
    if (ui.flash && Date.now() - ui.flashAt > 15000) ui.flash = null;
    if (ui.flash && r.name === "board") { var fl = ui.flash; setTimeout(function () { if (ui.flash === fl) ui.flash = null; }, 1900); }
    var dlg = document.querySelector(".dialog .btn-primary, .dialog .btn-danger");
    if (dlg) dlg.focus();
    else if (keep) { restoreFocus(keep); if (document.activeElement === document.body) focusTitle(); }
  }
  function focusTitle() { var h = document.querySelector("main h1"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); } }
  function renderKeepScroll() {
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  window.addEventListener("hashchange", function () {
    ui.menu = false; ui.editing = null; ui.uploadErr = ""; ui.evidenceErr = ""; ui.evFile = null; ui.addMore = null;
    if (route().name !== "upload") ui.uploadText = null;
    var hadFocus = document.activeElement && document.activeElement !== document.body;
    render(); window.scrollTo(0, 0);
    if (hadFocus && !document.querySelector(".dialog")) focusTitle();
  });

  document.title = APP;
  state = load();
  save();
  render();
})();

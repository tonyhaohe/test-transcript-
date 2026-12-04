/*
  Hi-fi prototype app. Plain JavaScript, no build step, no network.
  Screens: Board, Record transcript (with Upload a transcript), Your cards,
  Card (with Edit, past versions and Restore, and Mark done), Change history.
  Two boards that never mix: the real board records live (transcribe.js
  streams the microphone to AssemblyAI; people say who is who; Claude drafts
  the cards; server.py keeps the API keys), and the demo (demo.js, which can
  be deleted) plays the original scripted meeting (decision Q4).
  Evidence check results stay scripted. The product name and the undecided
  switches live in data.js.
*/
(function () {
  "use strict";

  var D = window.APP_DATA;
  /* The team layer (team.js) for the real board: accounts, a shared board,
     busyness and phone notifications. Not used in the demo. */
  var TEAM = null;
  var SW = D.SWITCHES || {};
  var APP = D.APP_NAME;
  /* Two boards that never mix: the real one, and the scripted demo (demo.js,
     which can be deleted). Each has its own saved copy. Switching reloads. */
  var X = window.DEMO_SCRIPT || null;
  var SPACE_KEY = "consilium-space";
  var SPACE = "real";
  try { if (X && window.localStorage.getItem(SPACE_KEY) === "demo") SPACE = "demo"; } catch (e) { /* storage blocked */ }
  var IN_DEMO = SPACE === "demo";
  var STORE_KEY = IN_DEMO ? "consilium-demo-v1" : "consilium-board-v1";
  var OLD_KEY = "hifi-demo-state-v2"; // before 3 Dec the two were saved together
  var STAGES = { todo: "To do", doing: "In progress", done: "Done" };
  var PRIORITIES = ["High", "Medium", "Low"];
  var PRANK = { High: 0, Medium: 1, Low: 2 };
  var FIELDS = ["title", "desc", "due", "priority", "stage", "checkWhenDone", "hours"];
  var DAY = 24 * 60;
  var FLAG_RULE = SW.checkRule === "flag";
  var LIVE = !IN_DEMO; // the real board records live; the demo plays its script
  var SPEAKER_COLOURS = ["#475467", "#0E7490", "#9333EA", "#B45309", "#15803D", "#BE185D", "#1D4ED8", "#4D7C0F"];
  if (window.Transcriber) window.Transcriber.configure(D.LIVE || {});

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
  // Ids that never clash when several people add cards at once.
  function uniq() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function hoursText(h) { var n = +h || 1; return (n === 1 ? "1 hour" : n + " hours") + (h ? "" : " (default)"); }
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
    if (!IN_DEMO) return { v: 2, viewer: D.startViewer, skip: 0, meetings: {}, rec: idleRec(1), cards: [] };
    var cards = X.board.map(function (b) {
      var c = clone(b);
      c.status = "confirmed";
      c.suggested = null;
      c.checkWhenDone = !!b.producesWork;
      c.evidence = [];
      var label = X.meetings[b.meeting].label;
      var drafted = X.meetings[b.meeting].date + "T" + b.quote[0].time;
      c.versions = [{ n: 1, at: b.confirmedAt, by: b.owner, fields: pick(c), note: "Confirmed by " + mname(b.owner) }];
      c.history = [
        hist(drafted, "Drafted from " + label, null, label),
        hist(b.confirmedAt, "Confirmed", b.owner, "By hand")
      ];
      if (b.stage === "done") c.history.push(hist(b.due + "T17:00", "Marked done", b.owner, "By hand"));
      else if (b.stage === "doing") c.history.push(hist(b.confirmedAt.slice(0, 10) + "T18:30", "Moved to In progress", b.owner, "By hand"));
      return c;
    });
    return { v: 2, viewer: D.startViewer, skip: 0, meetings: {}, rec: idleRec(3), cards: cards };
  }
  // A meeting not yet recorded. Live meetings keep their lines and speakers here.
  function idleRec(n) { return { status: "idle", source: null, heard: 0, meeting: n, mode: LIVE ? "live" : "demo", lines: [], speakers: [] }; }
  // Before 3 Dec the real and demo boards were saved together. The real board
  // takes over the cards made from real meetings or added by hand, and the
  // meetings they came from; the scripted cards stay behind (the demo starts fresh).
  function fromOldSave(s) {
    var own = s.cards.filter(function (c) { return /^[LH]/.test(c.id); });
    var max = 0;
    own.forEach(function (c) { if (c.meeting) max = Math.max(max, c.meeting); });
    Object.keys(s.meetings || {}).forEach(function (k) { if (s.meetings[k] && s.meetings[k].date) max = Math.max(max, +k); });
    return { v: 2, viewer: s.viewer || D.startViewer, clock: s.clock, skip: s.skip || 0, meetings: s.meetings || {}, rec: idleRec(max + 1), cards: own, nextHand: s.nextHand };
  }
  function load() {
    try {
      var raw = TEAM ? JSON.stringify(teamState()) : window.localStorage.getItem(STORE_KEY);
      if (!raw && !IN_DEMO && !TEAM) {
        var old = window.localStorage.getItem(OLD_KEY);
        if (old) { var o = JSON.parse(old); if (o && o.v === 2) raw = JSON.stringify(fromOldSave(o)); }
      }
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.v === 2) {
          // A reload during playback cannot resume the scripted audio: start that meeting again.
          // A live recording cannot resume after a reload either; a meeting being
          // drafted goes back to Who is who, with its transcript kept.
          var n = s.rec.meeting || (IN_DEMO ? 3 : 1);
          if (s.rec.mode === "live") {
            if (s.rec.status === "making") s.rec.status = "naming";
            else if (s.rec.status === "loading" || s.rec.status === "recording" || s.rec.status === "stopping") s.rec = idleRec(n);
          } else if (s.rec.status === "recording" || s.rec.status === "making") s.rec = idleRec(n);
          if (!s.rec.meeting) s.rec.meeting = n;
          if (!s.rec.mode) s.rec.mode = "demo";
          if (!s.meetings) s.meetings = {};
          if (s.clock !== undefined) {
            // Saved before real time: draft times were minutes on the old demo
            // clock, which started at Tue 1 Dec 2026, 14:40.
            s.cards.forEach(function (c) {
              if (c.draftedClock !== undefined && !c.draftedAt) c.draftedAt = addMinutes("2026-12-01T14:40", c.draftedClock);
              delete c.draftedClock;
            });
            delete s.clock;
          }
          if (s.skip === undefined) s.skip = 0;
          return s;
        }
      }
    } catch (e) { /* storage blocked: run from memory */ }
    return freshState();
  }
  function save() {
    if (TEAM) { TEAM.save(state); return; }
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }
  // The shared board from team.js, with this device's own recording state.
  function teamState() {
    var s = TEAM.rawState();
    if (!s.rec) {
      var max = 0;
      Object.keys(s.meetings || {}).forEach(function (k) { max = Math.max(max, +k); });
      s.cards.forEach(function (c) { max = Math.max(max, c.meeting || 0); });
      s.rec = idleRec(max + 1);
    }
    return s;
  }

  /* Time: the real date and time on this laptop. "Next day" in the Viewing as
     menu adds 24 hours on top (state.skip, in minutes), to try the reminder
     without waiting a day; Reset clears it. Stamps are local time,
     "YYYY-MM-DDTHH:MM:SS". */
  function stamp(d) {
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
  }
  function toDate(iso) { return new Date(iso.length === 16 ? iso + ":00" : iso); }
  function addMinutes(iso, m) { var d = toDate(iso); d.setMinutes(d.getMinutes() + m); return stamp(d); }
  function minutesBetween(a, b) { return (toDate(b) - toDate(a)) / 60000; }
  function now() { return stamp(new Date(Date.now() + (state.skip || 0) * 60000)); }
  function tick() { return now(); }

  function cardById(id) { for (var i = 0; i < state.cards.length; i++) if (state.cards[i].id === id) return state.cards[i]; return null; }
  function myDrafts() { return state.cards.filter(function (c) { return c.status === "draft" && c.owner === state.viewer; }); }
  function lineById(id) { for (var i = 0; i < X.transcript.length; i++) if (X.transcript[i].id === id) return X.transcript[i]; return null; }
  function draftReady(d, heard) { return Math.max.apply(null, d.lines) <= heard; }
  // Meetings: the scripted ones in data.js, plus any recorded live.
  function mtg(n) { return (state.meetings && state.meetings[n]) || (IN_DEMO && X.meetings[n]) || { label: "Meeting " + n, date: now().slice(0, 10) }; }
  function curNo() { return state.rec.meeting || (IN_DEMO ? 3 : 1); }
  function cur() { return mtg(curNo()); }
  function isLive() { return state.rec.mode === "live"; }
  // Where a card came from: a meeting, or added by hand on the board.
  function fromShort(c) { return c.meeting ? mtg(c.meeting).label : "Added by hand"; }
  function fromLong(c) {
    return c.meeting ? mtg(c.meeting).label + " · " + fmtDate(mtg(c.meeting).date) : "Added by " + mname(c.addedBy) + " · " + fmtDate(c.addedAt.slice(0, 10));
  }
  function onBoard(c) { return c.status === "confirmed" || c.status === "needs-owner" || (c.status === "draft" && c.waiting); }

  /* ---------------- icons (decorative) ---------------- */
  var I = {
    plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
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
    return '<span class="avatar ' + (size || "") + '" style="background:' + m.colour + '" aria-hidden="true">' + esc(m.initials || m.id) + "</span>";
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
    if (TEAM) return teamTopbar(r, n, recBtn);
    if (ui.menu) {
      menu = '<div class="menu" role="menu"><div class="menu-label">Viewing as</div>' +
        D.members.map(function (m) {
          var on = m.id === me;
          return '<button role="menuitemradio" aria-checked="' + on + '" data-act="viewer" data-id="' + m.id + '">' + avatar(m.id, "sm") + esc(m.name) + (on ? '<span class="tick">' + I.check(16) + "</span>" : "") + "</button>";
        }).join("") +
        '<hr><div class="menu-label">Now: ' + esc(fmtStamp(now())) + (state.skip ? " (" + state.skip / DAY + (state.skip === DAY ? " day" : " days") + " skipped)" : "") + "</div>" +
        (state.rec.status === "done" || state.cards.some(function (c) { return c.fromMeeting || c.status === "draft"; }) ? '<button class="menu-reset" role="menuitem" data-act="next-day">Next day (skip 24 hours)</button>' : '<div class="menu-note">Next day appears once a meeting is in.</div>') +
        (state.skip && !IN_DEMO ? '<button class="menu-reset" role="menuitem" data-act="clear-skip">Back to today</button>' : "") +
        (IN_DEMO ? '<button class="menu-reset" role="menuitem" data-act="ask-reset">Reset demo</button>' : "") + "</div>";
    }
    // The way between the real board and the demo, which is kept apart.
    var spaceBtn = !X ? "" : IN_DEMO
      ? '<button class="btn btn-sm space-btn" data-act="space-real">Leave demo</button>'
      : '<button class="btn btn-sm btn-ghost space-btn" data-act="space-demo" title="The scripted example, kept apart from this board">View demo</button>';
    return '<header class="topbar">' +
      '<a class="brand" href="#/board"><span class="brand-mark">' + I.mark + '</span><span><div class="brand-name">' + esc(APP) + (IN_DEMO ? ' <span class="demo-tag">Demo</span>' : "") + '</div><div class="brand-team">' + esc(D.team) + "</div></span></a>" +
      '<nav class="nav" aria-label="Main">' +
      '<a href="#/board"' + (r.name === "board" || r.name === "card" || r.name === "new" ? ' aria-current="page"' : "") + ">Board</a>" +
      '<a href="#/cards"' + (r.name === "cards" ? ' aria-current="page"' : "") + ">Your cards" + (n ? ' <span class="badge" aria-label="' + n + ' waiting">' + n + "</span>" : "") + "</a>" +
      '<a href="#/history"' + (r.name === "history" ? ' aria-current="page"' : "") + ">Change history</a>" +
      "</nav>" +
      '<div class="spacer"></div>' + spaceBtn + recBtn +
      '<div class="viewer"><button class="viewer-btn" aria-haspopup="menu" aria-expanded="' + ui.menu + '" data-act="menu">' + avatar(me) +
      '<span class="viewer-text"><small>Viewing as</small><b>' + esc(mname(me)) + "</b></span>" + I.chev + "</button>" + menu + "</div>" +
      "</header>" +
      (IN_DEMO ? '<div class="demo-bar" role="note"><b>You are in the demo.</b> A scripted example, the same for every tester. Nothing here touches your real board. <button class="linkish" data-act="space-real">Back to the real board</button></div>' : "");
  }

  // The real board's top bar: your account instead of "Viewing as".
  function teamTopbar(r, n, recBtn) {
    var me = state.viewer, b = TEAM.board;
    var menu = !ui.menu ? "" : '<div class="menu" role="menu"><div class="menu-label">Signed in as ' + esc(TEAM.me.email) + "</div>" +
      '<button role="menuitem" data-act="go" data-id="#/settings">Calendar and notifications</button>' +
      '<button role="menuitem" data-act="copy-code">Board code: <b class="code">' + esc(b.code) + "</b> (copy)</button>" +
      '<button role="menuitem" data-act="switch-board">Switch board</button>' +
      '<hr><div class="menu-label">Now: ' + esc(fmtStamp(now())) + (state.skip ? " (" + state.skip / DAY + (state.skip === DAY ? " day" : " days") + " skipped)" : "") + "</div>" +
      (state.cards.some(function (c) { return c.status === "draft"; }) ? '<button class="menu-reset" role="menuitem" data-act="next-day">Next day (skip 24 hours)</button>' : "") +
      (state.skip ? '<button class="menu-reset" role="menuitem" data-act="clear-skip">Back to today</button>' : "") +
      '<hr><button role="menuitem" data-act="sign-out">Sign out</button></div>';
    var spaceBtn = X ? '<button class="btn btn-sm btn-ghost space-btn" data-act="space-demo" title="The scripted example, kept apart from this board">View demo</button>' : "";
    var cur = function (names) { return names.indexOf(r.name) >= 0 ? ' aria-current="page"' : ""; };
    return '<header class="topbar">' +
      '<a class="brand" href="#/board"><span class="brand-mark">' + I.mark + '</span><span><div class="brand-name">' + esc(APP) + '</div><div class="brand-team">' + esc(b.name) + "</div></span></a>" +
      '<nav class="nav" aria-label="Main">' +
      '<a href="#/board"' + cur(["board", "card", "new"]) + ">Board</a>" +
      '<a href="#/cards"' + cur(["cards"]) + ">Your cards" + (n ? ' <span class="badge" aria-label="' + n + ' waiting">' + n + "</span>" : "") +
      (TEAM.load && TEAM.load.me && TEAM.load.me.busy ? ' <span class="dot-busy" title="Busier than usual this week"></span>' : "") + "</a>" +
      (TEAM.isLeader ? '<a href="#/team"' + cur(["team"]) + ">Team workload</a>" : "") +
      '<a href="#/history"' + cur(["history"]) + ">Change history</a>" +
      '<a href="#/settings"' + cur(["settings"]) + ">Settings</a>" +
      "</nav>" +
      '<div class="spacer"></div>' + spaceBtn + recBtn +
      '<div class="viewer"><button class="viewer-btn" aria-haspopup="menu" aria-expanded="' + ui.menu + '" data-act="menu">' + avatar(me) +
      '<span class="viewer-text"><small>Signed in</small><b>' + esc(mname(me)) + "</b></span>" + I.chev + "</button>" + menu + "</div>" +
      "</header>";
  }

  /* ---------------- workload (team.js and server.py) ---------------- */
  function myOpenCards() {
    return state.cards.filter(function (c) { return c.owner === state.viewer && (c.status === "confirmed" || c.status === "draft") && c.stage !== "done"; });
  }
  // A white panel at the top of Your cards. It stays while the week is busy.
  function workloadPanel() {
    if (!TEAM) return "";
    var L = TEAM.load;
    if (!L || !L.me) {
      return '<section class="panel workload"><p class="muted">' + (TEAM.loadErr ? esc(TEAM.loadErr) : "Working out how full this week is…") + "</p></section>";
    }
    var m = L.me;
    var parts = (m.calendar ? m.calHours + "h from your calendar, " : "") + m.taskHours + "h from " + (m.cards === 1 ? "1 open card" : m.cards + " open cards");
    var calNote = m.calendar === null ? '<p class="fine">Your calendar is not linked, so only your cards are counted. <a href="#/settings">Link your calendar</a></p>'
      : m.calendar === false ? '<p class="fine">Your calendar could not be read just now, so only your cards are counted. <a href="#/settings">Check the link</a></p>' : "";
    if (!m.busy) {
      var light = L.members > 1 && m.ratio <= 0.7;
      var needs = state.cards.filter(function (c) { return c.status === "needs-owner"; }).length;
      return '<section class="panel workload calm" aria-label="Your week"><div class="wl-head"><span class="ic">' + I.check(20) + "</span><div>" +
        "<h2>" + (light ? "Your week looks lighter than most" : "Your week looks manageable") + "</h2>" +
        "<p>About " + m.hours + " hours this week (" + parts + ")" + (L.members > 1 ? ", against a team average of " + L.avg + "." : ".") + "</p>" +
        (light && needs ? '<p>If you have room, <a href="#/board">' + (needs === 1 ? "a card needs" : needs + " cards need") + " an owner</a>.</p>" : "") +
        calNote + "</div></div></section>";
    }
    var pct = Math.round((m.ratio - 1) * 100);
    var sugg = L.suggest || [];
    if (!ui.handTo || !sugg.some(function (s) { return s.id === ui.handTo; })) ui.handTo = sugg.length ? sugg[0].id : null;
    var people = sugg.map(function (s, i) {
      var on = s.id === ui.handTo;
      return '<li><button class="wl-person' + (on ? " on" : "") + '" data-act="hand-to" data-id="' + esc(s.id) + '" aria-pressed="' + on + '">' +
        '<span class="wl-rank">' + (i + 1) + "</span>" + avatar(s.id, "sm") + '<span class="wl-who"><b>' + esc(s.name) + "</b><span>" + esc(s.reason) + "</span></span>" +
        (on ? '<span class="wl-chosen">' + I.check(16) + "</span>" : "") + "</button></li>";
    }).join("");
    var mine = myOpenCards();
    var cards = !ui.handTo ? "" : mine.length ? mine.map(function (c) {
      return '<li class="wl-card"><div><b>' + esc(c.title) + '</b><span class="muted">' + esc(hoursText(c.hours)) + " · " + esc(dueText(c.due)) + "</span></div>" +
        '<button class="btn btn-sm" data-act="handoff" data-id="' + esc(c.id) + '" data-to="' + esc(ui.handTo) + '">Hand to ' + esc(mname(ui.handTo).split(" ")[0]) + "</button></li>";
    }).join("") : '<li class="muted">You have no open cards to hand off. It is your calendar that is full this week, so it may be worth asking whether a meeting can move.</li>';
    return '<section class="panel workload busy" role="status" aria-label="Your week"><div class="wl-head"><span class="ic">' + I.bell + "</span><div>" +
      "<h2>You're busier than usual this week — consider handing off a task.</h2>" +
      "<p>About " + m.hours + " hours (" + parts + "), around " + pct + "% more than the team average of " + L.avg + ". This stays here until your week evens out.</p>" + calNote + "</div></div>" +
      (sugg.length ? '<div class="wl-cols"><div><div class="section-label">Who could take something</div><ol class="wl-people">' + people + "</ol></div>" +
        '<div><div class="section-label">Your open cards</div><ul class="wl-cards">' + cards + "</ul>" +
        '<p class="fine">They are asked to confirm it first, as with any card given to someone.</p></div></div>' : "") + "</section>";
  }
  function handOff(c, to) {
    if (!c || !member(to) || c.owner !== state.viewer || to === state.viewer) return;
    var at = tick(), me = state.viewer;
    c.owner = to; c.draftOwner = to; c.status = "draft"; c.waiting = false; c.draftedAt = at; c.assignedBy = me;
    c.history.push(hist(at, "Handed off to " + mname(to) + " by " + mname(me) + " (busy week), to confirm", me, "Workload suggestion"));
    save(); render();
    toast("Handed to " + esc(mname(to)) + ": " + esc(c.title) + ". They are asked to confirm it.");
  }
  // Only the board's leader sees the ranking (server.py sends it only to them).
  function teamScreen() {
    var L = TEAM && TEAM.load;
    var head = '<div class="page-head"><div><h1>Team workload</h1><p class="sub">This week, busiest first. Only you see this, as the board\'s leader.</p></div></div>';
    if (!TEAM || !TEAM.isLeader) return '<div class="page-head"><div><h1>Team workload</h1></div></div><div class="panel empty"><h2>Only the board\'s leader sees this</h2></div>';
    if (!L || !L.ranking) return head + '<div class="panel workload"><p class="muted">Working it out…</p></div>';
    var rows = L.ranking.map(function (r) {
      var state2 = r.busy ? '<span class="chip waiting">Busier than usual</span>' : r.ratio <= 0.7 && L.members > 1 ? '<span class="chip lightc">Room to spare</span>' : '<span class="chip done">About right</span>';
      return "<tr><td>" + r.rank + '</td><td><span class="who-cell">' + avatar(r.id, "sm") + esc(r.name) + "</span></td>" +
        "<td>" + (r.calendar ? r.calHours + "h" : r.calendar === false ? '<span class="muted">could not read</span>' : '<span class="muted">not linked</span>') + "</td>" +
        "<td>" + r.taskHours + "h (" + r.cards + ")</td><td><b>" + r.hours + "h</b></td><td>" + Math.round(r.ratio * 100) + "%</td><td>" + state2 + "</td></tr>";
    }).join("");
    return head + '<div class="panel table-wrap"><table class="history wl-table"><thead><tr><th>Rank</th><th>Member</th><th>Calendar</th><th>Cards</th><th>Total</th><th>Of average</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<p class="fine">Total = work-looking calendar events this week (meals, gym and all-day events left out, overlaps counted once) + estimated hours of open cards (1 hour if no estimate). Team average: ' + L.avg + "h. Busier than usual = " + Math.round((L.threshold - 1) * 100) + "% or more above average.</p>";
  }

  /* ---------------- private reminder (decision Q12) ---------------- */
  function sameMeeting(list) { return list.every(function (c) { return c.meeting && c.meeting === list[0].meeting; }); }
  // Only the owner sees it: it is built from the viewer's own drafts.
  function reminder(where) {
    var list = myDrafts();
    if (!list.length) return "";
    var waiting = list.filter(function (c) { return c.waiting; }).length;
    var first = list.map(function (c) { return c.draftedAt; }).sort()[0];
    var deadline = fmtStamp(addMinutes(first, DAY));
    var n = list.length, cards = n === 1 ? "1 card" : n + " cards";
    var msg = waiting
      ? (waiting === n ? (n === 1 ? "This card has" : "These cards have") : waiting + " of these cards have") + " waited more than 24 hours, so the board now shows " + (waiting === 1 ? "it" : "them") + " as Waiting for " + esc(mname(state.viewer)) + "."
      : cards + (sameMeeting(list) ? " from " + esc(mtg(list[0].meeting).label) : "") + " " + (n === 1 ? "waits" : "wait") + " for you. Not confirmed by " + esc(deadline) + ", " + (n === 1 ? "it shows" : "they show") + " on the board as Waiting for " + esc(mname(state.viewer)) + ".";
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
    var empty = !IN_DEMO && !state.cards.length
      ? '<div class="notice" role="status"><span class="ic">' + I.inbox.replace(/28/g, "20") + '</span><div><b>This is your team\'s board.</b> Record a meeting or add a card to start.' + (X ? ' To see how it looks in use, <button class="linkish" data-act="space-demo">view the demo</button>.' : "") + "</div></div>" : "";
    return '<div class="page-head"><div><h1>Board</h1></div><div class="head-actions"><a class="btn" href="#/new">' + I.plus + "Add card</a></div></div>" + empty + reminder("board") + '<div class="board">' + cols + "</div>";
  }
  function tile(c) {
    var needs = c.status === "needs-owner";
    var waiting = c.status === "draft" && c.waiting;
    var who = needs ? '<span class="chip needs">Needs an owner</span>'
      : waiting ? '<span class="chip waiting">Waiting for ' + esc(mname(c.owner)) + "</span>"
      : owner(c.owner);
    var right = c.stage === "done" ? doneChip(c) : '<span class="tile-meta">' + esc(fromShort(c)) + "</span>";
    // Only the owner can drag their own card (Q13: only the owner edits).
    // Someone else's card can be picked up only to be told it is theirs.
    var drag = canDrag(c) ? ' draggable="true" data-drag="' + esc(c.id) + '" title="Drag to another column to move it"'
      : othersCard(c) ? ' draggable="true" data-drag="' + esc(c.id) + '"' : ' draggable="false"';
    return '<a class="tile' + (canDrag(c) ? " can-drag" : "") + (c.stage === "done" ? " is-done" : "") + (needs ? " is-needs" : "") + (waiting ? " is-waiting" : "") + (ui.flash === c.id ? " flash" : "") + '" href="#/card/' + esc(c.id) + '"' + drag + ">" +
      '<div class="tile-top">' + pchip(c.priority) + '<span class="tile-due">' + (c.due ? "Due " + esc(fmtDate(c.due)) : "No due date") + "</span></div>" +
      '<div class="tile-title">' + esc(c.title) + "</div>" +
      '<div class="tile-foot">' + who + right + "</div></a>";
  }

  /* ---------------- screen 2: record transcript ---------------- */
  function meetingClock() {
    if (isLive()) return window.Transcriber ? Transcriber.clock(Transcriber.elapsed()) : "00:00";
    // The scripted meeting (14:20 to about 14:38) plays back in about 38 seconds.
    // The clock is interpolated between the transcript's own time stamps, so it never runs ahead of them.
    var e = state.rec.status === "recording" ? (Date.now() - state.rec.startedAt) / 1000 : (state.rec.heard ? X.meetingEndAt : 0);
    var start = toMin(X.meetingStart);
    var pts = [[0, 0]].concat(X.transcript.map(function (l) { return [l.at, (toMin(l.time) - start) * 60 + 30]; }));
    pts.push([X.meetingEndAt, pts[pts.length - 1][1] + 20]);
    var sec = pts[pts.length - 1][1];
    for (var k = 1; k < pts.length; k++) {
      if (e <= pts[k][0]) { var a = pts[k - 1], b = pts[k]; sec = a[1] + (b[1] - a[1]) * (e - a[0]) / (b[0] - a[0]); break; }
    }
    var m = Math.floor(sec / 60), s2 = Math.floor(sec % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s2 < 10 ? "0" : "") + s2;
  }
  function toMin(hhmm) { var p = hhmm.split(":"); return +p[0] * 60 + +p[1]; }
  function heardLines() { return X.transcript.filter(function (l) { return l.id <= state.rec.heard; }); }
  function readyDrafts() { var h = state.rec.heard; return X.drafts.filter(function (d) { return draftReady(d, h); }); }

  function recordScreen() {
    if (isLive()) return liveScreen();
    var r = state.rec;
    var head = '<div class="page-head"><div><h1>Record transcript</h1><p class="sub">' + esc(cur().label) + " · " + esc(fmtDate(cur().date)) + "</p></div></div>";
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
    var drafts = r.status === "done" ? state.cards.filter(function (c) { return c.meeting === curNo() && c.fromMeeting; }) : readyDrafts();
    var bar;
    if (r.status === "recording") {
      bar = '<div class="panel rec-bar"><span class="rec-live"><span class="rec-dot"></span>Recording</span><span class="rec-time" data-rec-clock>' + esc(meetingClock()) + "</span>" +
        '<span class="meta">This laptop\'s microphone</span><span class="spacer"></span>' +
        '<button class="btn btn-rec" data-act="rec-stop">' + I.stop + "Stop and make cards</button></div>";
    } else {
      var owners = {}; state.cards.forEach(function (c) { if (c.meeting === curNo() && c.fromMeeting) owners[c.draftOwner] = 1; });
      var mine = myDrafts().length;
      bar = '<div class="panel summary"><span class="ic">' + I.check(24) + "</span><div><h2>" + esc(cur().label) + " is in</h2><p>" +
        (r.source === "upload" ? "From an uploaded transcript. " : "Recorded on this laptop. ") +
        drafts.length + " cards drafted for " + Object.keys(owners).length + " people. Each owner confirms their own.</p></div><span class=\"spacer\"></span>" +
        (mine ? '<a class="btn btn-primary" href="#/cards">Confirm your cards (' + mine + ")</a>" : '<a class="btn" href="#/board">Go to the board</a>') + "</div>" +
        '<p class="demo-note">This demo has one scripted meeting. To play it again, choose Reset demo in the Viewing as menu.</p>';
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
    return X.transcript.map(function (l) { return "[" + l.time + "] " + mname(l.who) + ": " + l.text; }).join("\n");
  }
  function uploadScreen() {
    if (state.rec.status !== "idle") return recordScreen();
    if (isLive() && !liveReady()) return '<div class="page-head"><div><h1>Upload a transcript</h1></div></div><div class="panel rec-start"><h2>Start the app with server.py to upload</h2><p>Cards are drafted by Claude through server.py. In this folder run <code>python3 server.py</code>, then open <b>http://localhost:8000</b>.</p></div>';
    if (ui.uploadText === null) ui.uploadText = IN_DEMO ? sampleTranscript() : "";
    return '<div class="page-head"><div><div class="crumbs"><a href="#/record">Record transcript</a><span>›</span><span>Upload</span></div><h1>Upload a transcript</h1><p class="sub">' + esc(cur().label) + " · " + esc(fmtDate(cur().date)) + "</p></div></div>" +
      '<div class="panel upload"><p class="hint">Paste a transcript from another tool, or choose a text file. Each line needs the speaker\'s name, so cards go to the right person.</p>' +
      '<label class="sr-only" for="up-text">Transcript</label><textarea id="up-text" spellcheck="false">' + esc(ui.uploadText) + "</textarea>" +
      '<div class="row"><button type="button" class="btn" data-act="pick-file">' + I.upload + 'Choose a file</button><input id="up-file" class="sr-only" tabindex="-1" aria-hidden="true" type="file" accept=".txt,.vtt,.srt,text/plain" data-act="up-file">' +
      '<span class="spacer" style="flex:1"></span>' + (ui.uploadErr ? '<span class="err" role="alert">' + esc(ui.uploadErr) + "</span>" : "") +
      '<a class="btn" href="#/record">Cancel</a><button class="btn btn-primary" data-act="up-go">' + (isLive() ? "Continue" : "Make cards") + "</button></div>" + (isLive() ? aiNote() : "") + "</div>";
  }

  function startRecording() {
    state.rec = { status: "recording", source: "record", heard: 0, startedAt: Date.now(), meeting: 3, mode: "demo", lines: [], speakers: [] };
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
      X.transcript.forEach(function (l) { if (l.at <= e) heard = l.id; });
      var nodes = document.querySelectorAll("[data-rec-clock]");
      for (var i = 0; i < nodes.length; i++) nodes[i].textContent = meetingClock();
      if (heard !== state.rec.heard) {
        state.rec.heard = heard;
        // Only the record screen changes; elsewhere just the clock text updates, so typing is never lost.
        if (route().name === "record") renderKeepScroll();
      }
      if (e >= X.meetingEndAt + 1.5 && route().name === "record") {
        // Meeting over: nudge towards Stop without stopping by itself.
        var stop = document.querySelector('[data-act="rec-stop"]');
        if (stop && !stop.classList.contains("ready")) { stop.classList.add("ready"); }
      }
    }, 150);
  }
  function stopRecording(source) {
    clearInterval(recTimer);
    if (source === "upload") state.rec = { status: "making", source: "upload", heard: X.transcript.length, meeting: 3, mode: "demo", lines: [], speakers: [] };
    else { state.rec.status = "making"; }
    render();
    setTimeout(function () {
      var at = tick();
      var label = cur().label;
      readyDrafts().forEach(function (d) {
        var c = {
          id: d.id, title: d.title, desc: d.desc, due: d.due, priority: d.priority, stage: "todo",
          owner: d.owner, draftOwner: d.owner, meeting: 3, fromMeeting: true, status: "draft",
          producesWork: !!d.producesWork, checkWhenDone: !!d.producesWork, evidence: [],
          draftedAt: at,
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

  /* ---------------- live recording: transcribe.js and server.py ---------------- */
  var health = null; // what server.py says: { ok, ai }, or { ok: false } if it cannot be reached
  function liveReady() { return !!(window.Transcriber && Transcriber.supported()); }
  function checkHealth() {
    if (!LIVE || !liveReady()) return;
    fetch("api/health", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) { health = j; }, function () { health = { ok: false }; })
      .then(function () { var n = route().name; if ((n === "record" || n === "upload") && state.rec.status === "idle") render(); });
  }
  function spkName(i) { var s = state.rec.speakers[i]; return s && s.name ? s.name : "Speaker " + (i + 1); }
  function spkChip(i) {
    if (i < 0) return '<span class="spk"><span class="spk-dot" style="background:#98A2B3" aria-hidden="true">…</span>Not sure yet</span>';
    return '<span class="spk"><span class="spk-dot" style="background:' + SPEAKER_COLOURS[i % SPEAKER_COLOURS.length] + '" aria-hidden="true">' + (i + 1) + "</span>" + esc(spkName(i)) + "</span>";
  }
  // Who a line is from once people have said who is who.
  function lineMember(l) { var s = state.rec.speakers[l.spk]; return s && s.member && s.member !== "other" ? s.member : null; }
  function busyText() { return ui.liveWarn || "This laptop's microphone"; }
  function waitPanel(title, text) {
    return '<div class="panel making" role="status"><div class="spinner" aria-hidden="true"></div><h2>' + esc(title) + "</h2><p>" + esc(text) + "</p></div>";
  }
  function aiNote() {
    if (!health) return "";
    if (health.ok === false) return '<p class="warn-line">Could not reach server.py. Check it is still running in its window.</p>';
    var out = "";
    if (health.speech === false) out += '<p class="warn-line">Transcription is off: there is no AssemblyAI key. Add ASSEMBLYAI_API_KEY to the .env file next to server.py and restart it (see the README).</p>';
    if (!health.ai) out += '<p class="warn-line">Card drafting is off: there is no Claude API key. Add ANTHROPIC_API_KEY to the .env file next to server.py and restart it (see the README).</p>';
    return out;
  }
  // The scripted example meeting lives in the demo, apart from this board.
  function demoOffer() {
    return X ? '<div class="alt">To see the scripted example meeting, <button class="linkish" data-act="space-demo">open the demo</button>.</div>' : "";
  }

  function liveScreen() {
    var r = state.rec;
    var head = '<div class="page-head"><div><h1>' + (r.status === "naming" ? "Who is who?" : "Record transcript") + '</h1><p class="sub">' + esc(cur().label) + " · " + esc(fmtDate(cur().date)) + "</p></div></div>";
    if (r.status === "idle") return head + liveStart();
    if (r.status === "loading") {
      return head + '<div class="panel making" role="status"><div class="spinner" aria-hidden="true"></div><h2>Getting ready</h2><p>Connecting to AssemblyAI and starting the microphone.</p>' +
        '<p class="fine"></p><button class="btn" data-act="live-cancel">Cancel</button></div>';
    }
    if (r.status === "stopping") return head + waitPanel("Finishing the transcript", "AssemblyAI is going over the whole recording for the final words and speakers. A long meeting can take a minute or two.");
    if (r.status === "making") return head + waitPanel("Making cards", "Claude is reading the transcript and drafting cards for whoever said they would do something.");
    if (r.status === "naming") return head + namingScreen();
    return head + (r.status === "recording" ? liveRecording() : liveDone());
  }

  function liveStart() {
    var r = state.rec;
    var err = r.error ? '<p class="err" role="alert">' + esc(r.error) + "</p>" : "";
    var ring = '<div class="mic-ring"><span>' + I.mic(34) + "</span></div>";
    if (!liveReady()) {
      return '<div class="panel rec-start">' + ring + "<h2>Start the app with server.py to record</h2>" +
        "<p>Live recording and card drafting need the app opened through server.py. In this folder run <code>python3 server.py</code> (on Windows <code>py server.py</code>), then open <b>http://localhost:8000</b>. The README has the details.</p>" +
        demoOffer() + "</div>";
    }
    return '<div class="panel rec-start">' + ring + "<h2>Record this meeting</h2>" +
      "<p>Uses this laptop's microphone, for a meeting in the room. Voices are told apart as you talk. When you stop, you say who is who, then cards are drafted for whoever said they would do something. Each owner confirms their own cards.</p>" +
      err + aiNote() +
      '<button class="btn btn-primary btn-lg" data-act="rec-start">' + I.mic(20) + "Record transcript</button>" +
      '<p class="fine rec-fine">The recording is sent to AssemblyAI to write it out and tell voices apart, and the written transcript to Claude to draft the cards.</p>' +
      '<div class="alt">Already have a transcript from another tool? <a href="#/upload">Upload a transcript</a></div>' + demoOffer() + "</div>";
  }

  function liveRecording() {
    var r = state.rec, counts = {};
    r.lines.forEach(function (l) { counts[l.spk] = (counts[l.spk] || 0) + 1; });
    var bar = '<div class="panel rec-bar"><span class="rec-live"><span class="rec-dot"></span>Recording</span><span class="rec-time" data-rec-clock>' + esc(meetingClock()) + "</span>" +
      '<span class="meter" title="Microphone level" aria-hidden="true"><span data-level></span></span><span class="meta" data-busy>' + esc(busyText()) + '</span><span class="spacer"></span>' +
      '<button class="btn btn-rec" data-act="live-stop">' + I.stop + "Stop recording</button></div>";
    var newFrom = ui.lastHeard;
    var lineHtml = r.lines.map(function (l) {
      return '<li class="line' + (l.id > newFrom ? " new" : "") + '"><time>' + esc(l.time) + '</time><span class="who">' + spkChip(l.spk) + "</span><span>" + esc(l.text) + "</span></li>";
    }).join("");
    ui.lastHeard = r.lines.length ? r.lines[r.lines.length - 1].id : 0;
    var voices = Object.keys(counts).map(Number).sort(function (a, b) { return (a < 0) - (b < 0) || a - b; }).map(function (i) {
      return '<div class="draft-row">' + spkChip(i) + '<span class="spacer"></span><span class="muted">' + counts[i] + (counts[i] === 1 ? " line" : " lines") + "</span></div>";
    }).join("") || '<div class="empty-pane">Each new voice appears here as Speaker 1, Speaker 2 and so on.</div>';
    return bar + '<div class="rec-layout">' +
      '<section class="panel pane" aria-label="Transcript"><div class="pane-head"><h2>Transcript</h2><span>' + r.lines.length + ' lines</span></div><ol class="lines" aria-live="polite">' + lineHtml + "</ol>" +
      '<div class="listening"><span class="dots"><span></span><span></span><span></span></span>Listening</div></section>' +
      '<section class="panel pane" aria-label="Voices heard"><div class="pane-head"><h2>Voices heard</h2><span>' + Object.keys(counts).length + "</span></div>" + voices +
      '<p class="fine">AssemblyAI labels each voice as you talk. When you stop, it goes over the whole recording again, which can change some labels; then you say who each speaker is.</p></section></div>';
  }

  function namingScreen() {
    var r = state.rec, counts = {};
    r.lines.forEach(function (l) { counts[l.spk] = (counts[l.spk] || 0) + 1; });
    var spks = Object.keys(counts).map(Number).sort(function (a, b) { return a - b; });
    var memberOpts = function (sel) {
      return '<option value="">Choose…</option>' + D.members.map(function (m) {
        return '<option value="' + m.id + '"' + (sel === m.id ? " selected" : "") + ">" + esc(m.name) + "</option>";
      }).join("") + '<option value="other"' + (sel === "other" ? " selected" : "") + ">Someone else (not on the team)</option>";
    };
    var cards = spks.map(function (i) {
      var mine = r.lines.filter(function (l) { return l.spk === i; });
      // The longest line is the easiest to recognise someone by.
      var sample = mine.slice().sort(function (a, b) { return b.text.length - a.text.length; })[0];
      var play = r.source !== "upload" && window.Transcriber && Transcriber.canPlay(sample.id)
        ? '<button class="btn btn-sm" data-act="play" data-id="' + sample.id + '">Play this line</button>' : "";
      return '<div class="panel spk-card"><div class="spk-top">' + spkChip(i) + '<span class="muted">' + counts[i] + (counts[i] === 1 ? " line" : " lines") + "</span></div>" +
        '<p class="spk-sample">“' + esc(sample.text) + "”</p>" + play +
        '<div class="field"><label for="spk-' + i + '">Who is this?</label><select id="spk-' + i + '" data-act="spk-member" data-spk="' + i + '">' + memberOpts(r.speakers[i] && r.speakers[i].member) + "</select></div></div>";
    }).join("");
    var spkOpts = function (sel) {
      return spks.map(function (i) { return '<option value="' + i + '"' + (sel === i ? " selected" : "") + ">" + esc(spkName(i)) + "</option>"; }).join("");
    };
    var lines = r.lines.map(function (l) {
      return '<li class="line"><time>' + esc(l.time) + '</time><span class="who"><label class="sr-only" for="ls-' + l.id + '">Speaker of the line at ' + esc(l.time) + "</label>" +
        '<select id="ls-' + l.id + '" class="line-spk" data-act="line-spk" data-id="' + l.id + '">' + spkOpts(l.spk) + "</select></span><span>" + esc(l.text) + "</span></li>";
    }).join("");
    var intro = r.source === "upload"
      ? "Match each name in the transcript to a team member. Cards can only be given to team members."
      : "AssemblyAI told the voices apart, so check them. Say who each speaker is. If two speakers are the same person, choose the same name for both. If a line is with the wrong speaker, change it in the transcript.";
    var err = ui.namingErr || r.error;
    return '<p class="naming-intro">' + esc(intro) + "</p>" + (r.notice ? '<p class="warn-line">' + esc(r.notice) + "</p>" : "") +
      '<div class="spk-grid">' + cards + "</div>" +
      '<div class="panel naming-actions">' + (err ? '<p class="err" role="alert">' + esc(err) + "</p>" : "") + aiNote() +
      '<div class="form-actions"><button class="btn btn-primary" data-act="live-make">Make cards</button><button class="btn" data-act="ask-discard">Discard this meeting</button></div></div>' +
      '<section class="panel pane" aria-label="Transcript"><div class="pane-head"><h2>Transcript</h2><span>' + r.lines.length + ' lines</span></div><ol class="lines naming-lines">' + lines + "</ol></section>";
  }

  function liveDone() {
    var r = state.rec;
    var drafts = state.cards.filter(function (c) { return c.meeting === curNo() && c.fromMeeting; });
    var owners = {}; drafts.forEach(function (c) { if (c.draftOwner) owners[c.draftOwner] = 1; });
    var mine = myDrafts().length, people = Object.keys(owners).length;
    var bar = '<div class="panel summary"><span class="ic">' + I.check(24) + "</span><div><h2>" + esc(cur().label) + " is in</h2><p>" +
      (r.source === "upload" ? "From an uploaded transcript. " : "Recorded on this laptop. ") +
      (drafts.length ? drafts.length + (drafts.length === 1 ? " card" : " cards") + " drafted" + (people ? " for " + people + (people === 1 ? " person" : " people") : "") + ". Each owner confirms their own." : "Nobody said they would do anything, so no cards were drafted.") +
      '</p></div><span class="spacer"></span>' +
      (mine ? '<a class="btn btn-primary" href="#/cards">Confirm your cards (' + mine + ")</a>" : '<a class="btn" href="#/board">Go to the board</a>') +
      '<button class="btn" data-act="rec-new">Record another meeting</button></div>';
    var lineHtml = r.lines.map(function (l) {
      var m = lineMember(l);
      var who = m ? avatar(m, "sm") + esc(mname(m)) : '<span class="muted">' + esc(r.speakers[l.spk] && r.speakers[l.spk].name || "Someone else") + "</span>";
      return '<li class="line"><time>' + esc(l.time) + '</time><span class="who">' + who + "</span><span>" + esc(l.text) + "</span></li>";
    }).join("");
    var draftHtml = drafts.map(function (d) {
      return '<div class="draft-row">' + (d.draftOwner ? avatar(d.draftOwner) : "") + '<div class="body"><div class="t">' + esc(d.title) + '</div><div class="m">' + statusChip(d) +
        (d.draftOwner ? esc(mname(d.draftOwner)) + " · " : "") + esc(dueText(d.due)) + "</div></div></div>";
    }).join("") || '<div class="empty-pane">No cards were drafted.</div>';
    return bar + '<div class="rec-layout">' +
      '<section class="panel pane" aria-label="Transcript"><div class="pane-head"><h2>Transcript</h2><span>' + r.lines.length + ' lines</span></div><ol class="lines">' + lineHtml + "</ol></section>" +
      '<section class="panel pane" aria-label="Cards drafted from this meeting"><div class="pane-head"><h2>Cards drafted from this meeting</h2><span>' + drafts.length + "</span></div>" + draftHtml + "</section></div>";
  }

  function startLive() {
    var n = curNo();
    state.meetings[n] = state.meetings[n] || { label: "Meeting " + n, date: now().slice(0, 10) };
    state.rec = { status: "loading", source: "record", heard: 0, meeting: n, mode: "live", lines: [], speakers: [], error: "" };
    ui.lastHeard = 0; ui.liveWarn = "";
    save(); render();
    Transcriber.start({
      // AssemblyAI sends a turn several times as it firms up: update it in place.
      onLine: function (l) {
        if (state.rec.status !== "recording") return;
        var lines = state.rec.lines, found = null;
        for (var i = 0; i < lines.length; i++) if (lines[i].id === l.id) found = lines[i];
        if (found) { found.text = l.text; found.spk = l.spk; found.time = l.time; }
        else lines.push({ id: l.id, time: l.time, text: l.text, spk: l.spk });
        save();
        // Only the record screen changes, so typing elsewhere is never lost.
        if (route().name === "record") renderKeepScroll();
      },
      onWarn: function (msg) { ui.liveWarn = msg; var el = document.querySelector("[data-busy]"); if (el) el.textContent = busyText(); }
    }).then(function () {
      if (state.rec.status !== "loading") { Transcriber.cancel(); return; } // cancelled while getting ready
      state.rec.status = "recording";
      save(); runLiveTimer(); render();
    }, function (e) {
      if (state.rec.status !== "loading") return;
      state.rec = idleRec(n); state.rec.error = e && e.message ? e.message : "Recording could not start.";
      save(); render();
    });
  }
  function runLiveTimer() {
    clearInterval(recTimer);
    recTimer = setInterval(function () {
      if (state.rec.status !== "recording") { clearInterval(recTimer); return; }
      var nodes = document.querySelectorAll("[data-rec-clock]");
      for (var i = 0; i < nodes.length; i++) nodes[i].textContent = meetingClock();
      var lv = document.querySelector("[data-level]");
      if (lv) lv.style.width = Math.round(Transcriber.level() * 100) + "%";
    }, 100);
  }
  function stopLive() {
    clearInterval(recTimer);
    state.rec.status = "stopping";
    save(); render();
    Transcriber.stop().then(function (res) {
      if (state.rec.status !== "stopping") return;
      var r = state.rec, k = 0;
      r.notice = res.warning || "";
      r.lines = res.lines.map(function (l) { k = Math.max(k, l.spk + 1); return { id: l.id, time: l.time, text: l.text, spk: Math.max(0, l.spk) }; });
      r.speakers = [];
      for (var i = 0; i < k; i++) r.speakers.push({ member: "" });
      if (!r.lines.length) {
        state.rec = idleRec(r.meeting);
        state.rec.error = "Nothing was heard. Check the microphone is on and near the people talking, then try again.";
      } else r.status = "naming";
      ui.namingErr = "";
      save(); render(); focusTitle();
    });
  }
  function makeLive() {
    var r = state.rec, used = {};
    r.lines.forEach(function (l) { used[l.spk] = 1; });
    var unnamed = Object.keys(used).map(Number).filter(function (i) { return !r.speakers[i] || !r.speakers[i].member; });
    if (unnamed.length) {
      ui.namingErr = unnamed.length === 1 ? "Say who " + spkName(unnamed[0]) + " is first." : "Say who each speaker is first.";
      render(); restoreFocus("#spk-" + unnamed[0]);
      return;
    }
    ui.namingErr = ""; r.error = ""; r.status = "making";
    save(); render();
    var payload = {
      meeting: { label: cur().label, date: cur().date },
      members: D.members.map(function (m) { return { id: m.id, name: m.name }; }),
      lines: r.lines.map(function (l) {
        var m = lineMember(l);
        return { id: l.id, time: l.time, who: m, name: m ? mname(m) : (r.speakers[l.spk].name || "Someone else"), text: l.text };
      })
    };
    fetch("api/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) {
          if (!res.ok || !j.cards) throw new Error(j.error || "server.py could not make the cards.");
          return j.cards;
        });
      }, function () { throw new Error("Could not reach server.py. Check it is still running in its window."); })
      .then(function (cards) {
        if (state.rec.status !== "making") return;
        addLiveDrafts(cards, payload.lines);
        state.rec.status = "done";
        if (window.Transcriber) Transcriber.forget();
        save(); render(); focusTitle();
      }, function (e) {
        if (state.rec.status !== "making") return;
        state.rec.status = "naming"; state.rec.error = e.message;
        save(); render();
      });
  }
  // Cards from Claude become drafts, just like the scripted ones: each owner confirms their own.
  function addLiveDrafts(cards, lines) {
    var at = tick(), n = curNo(), label = cur().label, byId = {};
    lines.forEach(function (l) { byId[l.id] = l; });
    cards.forEach(function (d, k) {
      var quote = (d.lines || []).map(function (id) { return byId[id]; }).filter(Boolean)
        .map(function (l) { return { who: l.who, name: l.name, time: l.time, text: l.text }; });
      var c = {
        id: "L" + n + "-" + (k + 1) + (TEAM ? "-" + uniq() : ""), title: d.title, desc: d.desc, due: d.due, priority: d.priority, stage: "todo",
        owner: d.owner, draftOwner: d.owner, meeting: n, fromMeeting: true, status: d.owner ? "draft" : "needs-owner",
        producesWork: !!d.producesWork, checkWhenDone: !!d.producesWork, evidence: [], draftedAt: at,
        suggested: { priority: d.priority, reason: d.reason, check: !!d.producesWork }, quote: quote
      };
      if (!d.owner) c.followedBy = null;
      c.versions = [{ n: 1, at: at, by: null, fields: pick(c), note: "Drafted from " + label }];
      c.history = [hist(at, "Drafted from " + label, null, label)];
      if (!d.owner) c.history.push(hist(at, "Nobody took it on: on the board as Needs an owner", null, label));
      state.cards.push(c);
    });
  }
  function newMeeting() {
    var max = curNo();
    Object.keys(IN_DEMO ? X.meetings : {}).concat(Object.keys(state.meetings)).forEach(function (k) { max = Math.max(max, +k); });
    state.cards.forEach(function (c) { max = Math.max(max, c.meeting || 0); });
    state.rec = idleRec(max + 1);
    save(); render(); focusTitle();
  }
  // Reads a pasted or uploaded transcript: "[14:20] Name: words", "Name: words",
  // or WebVTT "<v Name>words". A line without a name continues the one before.
  function parseTranscript(text) {
    var lines = [], keys = [], speakers = [], last = null, id = 1;
    String(text || "").split(/\r?\n/).forEach(function (raw) {
      var s = raw.trim(), time = "", name = null, words = s, m;
      if (!s || /^WEBVTT/i.test(s) || /^\d+$/.test(s) || /-->/.test(s) || /^NOTE\b/.test(s)) return;
      if ((m = s.match(/^<v\s+([^>]+)>(.*)$/i))) { name = m[1]; words = m[2]; }
      else {
        if ((m = s.match(/^\[?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:[.,]\d+)?\]?\s*[-–]?\s*(.*)$/))) { time = m[1]; s = m[2]; words = s; }
        if ((m = s.match(/^([^:]{1,40}?):\s+(.+)$/)) && !/^\d+$/.test(m[1])) { name = m[1].trim(); words = m[2]; }
      }
      words = words.replace(/<[^>]+>/g, "").trim();
      if (time.split(":").length === 3) time = time.split(":").slice(0, 2).join(":");
      if (!words) return;
      if (!name) { if (last) last.text += " " + words; return; }
      var key = name.toLowerCase(), k = keys.indexOf(key);
      if (k < 0) {
        keys.push(key); k = keys.length - 1;
        var guess = D.members.filter(function (mm) { return mm.name.toLowerCase() === key || mm.id.toLowerCase() === key; })[0];
        speakers.push({ name: name, member: guess ? guess.id : "" });
      }
      last = { id: id++, time: time, text: words, spk: k };
      lines.push(last);
    });
    return { lines: lines, speakers: speakers };
  }

  /* ---------------- time passing (demo control) ---------------- */
  function nextDay() {
    state.skip = (state.skip || 0) + DAY;
    var late = 0;
    state.cards.forEach(function (c) {
      if (c.status === "draft" && !c.waiting && c.draftedAt && minutesBetween(c.draftedAt, now()) >= DAY) {
        c.waiting = true; late++;
        c.history.push(hist(addMinutes(c.draftedAt, DAY), "Not confirmed after 24 hours: shown on the board as Waiting for " + mname(c.owner), null, "24 hours passed"));
      }
    });
    save();
    return late;
  }

  /* ---------------- screen 3: your cards ---------------- */
  function quoteBlock(c) {
    if (!c.meeting) return '<div class="quote-label">Where it came from: added by ' + esc(mname(c.addedBy)) + " on the board, " + esc(fmtDate(c.addedAt.slice(0, 10))) + "</div>";
    if (!c.quote.length) return '<div class="quote-label">Where it came from: ' + esc(mtg(c.meeting).label) + "</div>";
    return '<div class="quote-label">Where it came from: ' + esc(mtg(c.meeting).label) + "</div>" +
      '<div class="quote">' + c.quote.map(function (q) {
        return '<div class="q"><time>' + esc(q.time) + "</time><b>" + esc(q.who ? mname(q.who) : (q.name || "Someone else")) + ":</b><span>“" + esc(q.text) + "”</span></div>";
      }).join("") + "</div>";
  }
  function cardsScreen() {
    var list = myDrafts();
    var one = list.length && sameMeeting(list);
    var head = '<div class="page-head"><div><h1>' + (list.length && !one ? "Cards assigned to you" : "Cards from today\'s meeting") + '</h1><p class="sub">' +
      (one ? esc(mtg(list[0].meeting).label) + " · " + esc(fmtDate(mtg(list[0].meeting).date)) + " · " + list.length + " assigned to you, " + esc(mname(state.viewer))
        : list.length ? list.length + " assigned to you, " + esc(mname(state.viewer)) : "Assigned to you, " + esc(mname(state.viewer))) +
      "</p></div></div>";
    if (!list.length) {
      var anyMeeting = state.rec.status === "done";
      return head + workloadPanel() + '<div class="panel empty"><div class="ic">' + (anyMeeting ? I.check(28) : I.inbox) + "</div>" +
        (anyMeeting
          ? "<h2>You're all caught up</h2><p>Nothing from the last meeting is waiting for you. Your confirmed cards are on the board.</p><a class=\"btn btn-primary\" href=\"#/board\">Go to the board</a>"
          : "<h2>No cards waiting for you</h2><p>When a meeting is recorded, the cards assigned to you show up here for you to confirm.</p><a class=\"btn btn-primary\" href=\"#/record\">" + I.mic(18) + "Record transcript</a>") +
        "</div>";
    }
    var editIdx = -1;
    list.forEach(function (c, i) { if (ui.editing === c.id) editIdx = i; });
    return head + workloadPanel() + reminder("cards") + '<div class="confirm-grid">' + list.map(function (c, i) {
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
      '<div class="confirm-top">' + (c.waiting ? '<span class="chip waiting">Waiting</span>' : '<span class="chip draft">Draft</span>') + "<span>" + esc(fromLong(c)) + "</span></div>" +
      "<h2>" + esc(c.title) + "</h2>" +
      owner(c.owner, "lg") +
      '<dl class="facts"><dt>Priority</dt><dd>' + pchip(c.priority) + (c.suggested ? '<span class="reason">Suggested: ' + esc(c.suggested.reason) + "</span>" : "") + "</dd>" +
      "<dt>Due</dt><dd><b>" + esc(fmtDate(c.due)) + "</b></dd>" + checkToggle(c, false) + "</dl>" +
      quoteBlock(c) +
      '<div class="ask"><p>' + (c.assignedBy ? "Assigned to you by " + esc(mname(c.assignedBy)) + "." : c.meeting ? "Assigned to you from this meeting." : "Assigned to you by " + esc(mname(c.addedBy)) + ".") + " Will you do it?</p><div class=\"btns\">" +
      '<button class="btn btn-primary" data-act="yes" data-id="' + esc(c.id) + '">' + I.check(18) + "Yes</button>" +
      '<button class="btn" data-act="edit-draft" data-id="' + esc(c.id) + '">' + I.edit + "Edit</button>" +
      '<button class="btn" data-act="follow" data-id="' + esc(c.id) + '">Follow up</button>' +
      "</div></div></article>";
  }
  function fieldsForm(c, opts) {
    var stageOpts = ["todo", "doing"].concat(c.stage === "done" ? ["done"] : []);
    return '<div class="form">' +
      '<div class="field"><label for="f-title">Title</label><input id="f-title" name="title" value="' + esc(c.title) + '"></div>' +
      (opts && opts.afterTitle ? opts.afterTitle : "") +
      '<div class="two"><div class="field"><label for="f-due">Due</label><input id="f-due" name="due" type="date" value="' + esc(c.due || "") + '"></div>' +
      '<div class="field"><label for="f-pri">Priority</label><select id="f-pri" name="priority">' + PRIORITIES.map(function (p) {
        return "<option" + (p === c.priority ? " selected" : "") + ">" + p + "</option>";
      }).join("") + "</select>" + (c.suggested ? '<div class="help">Suggested ' + esc(c.suggested.priority) + ": " + esc(c.suggested.reason) + "</div>" : "") + "</div></div>" +
      '<div class="field"><label for="f-hours">Estimated hours</label><input id="f-hours" name="hours" type="number" min="0.25" max="200" step="0.25" inputmode="decimal" placeholder="1" value="' + esc(c.hours || "") + '"><div class="help">Used for the team\'s workload. Left empty, it counts as 1 hour.</div></div>' +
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
      '<div class="confirm-top"><span class="chip draft">Draft</span><span>Editing · ' + esc(fromShort(c)) + "</span></div>" +
      "<h2>Edit card</h2>" +
      '<form data-form="draft" data-id="' + esc(c.id) + '">' + fieldsForm(c) +
      quoteBlock(c) +
      '<div class="ask"><div class="form-actions"><button type="submit" class="btn btn-primary">' + I.check(18) + 'Save and confirm</button><button type="button" class="btn" data-act="cancel-edit">Cancel</button></div></div></form>' +
      deleteZone(c) + "</article>";
  }

  /* ---------------- screen 1b: new card, added by hand ---------------- */
  function ownerHelp(id, mode) {
    if (!id) return "It goes on the board as Needs an owner, for someone to take on.";
    if (id === state.viewer) return mode === "assign" ? "It becomes yours straight away." : "It goes straight on the board as yours.";
    return mname(id) + " is asked to confirm it on Your cards first, like a card from a meeting.";
  }
  function newCardScreen() {
    var me = state.viewer;
    var blank = { title: "", desc: "", due: "", priority: "Medium", stage: "todo", checkWhenDone: false, producesWork: false, suggested: null, hours: null };
    var opts = D.members.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === me ? " selected" : "") + ">" + esc(m.name) + (m.id === me ? " (you)" : "") + "</option>";
    }).join("") + '<option value="">Nobody yet (Needs an owner)</option>';
    var ownerField = '<div class="field"><label for="f-owner">Who will do it?</label><select id="f-owner" name="owner">' + opts + "</select>" +
      '<div class="help" data-owner-help aria-live="polite">' + esc(ownerHelp(me)) + "</div></div>";
    return '<div class="page-head"><div><div class="crumbs"><a href="#/board">Board</a><span>›</span><span>New card</span></div><h1>New card</h1></div></div>' +
      '<div class="card-layout"><div class="panel card-main"><form data-form="new">' + fieldsForm(blank, { stage: true, afterTitle: ownerField }) +
      (ui.newErr ? '<p class="err" role="alert">' + esc(ui.newErr) + "</p>" : "") +
      '<div class="form-actions" style="margin-top:18px"><button type="submit" class="btn btn-primary">' + I.plus + 'Add card</button><a class="btn" href="#/board">Cancel</a></div></form></div>' +
      '<aside class="panel card-side"><div class="section-label">Who sees it</div><p class="side-note">A card for yourself goes straight on the board.</p>' +
      '<p class="side-note">A card for someone else waits on their Your cards until they say they will do it, as cards from meetings do. They get the same reminder, and after 24 hours it shows on the board as Waiting for them.</p>' +
      '<p class="side-note">With nobody chosen, it goes on the board as Needs an owner.</p></aside></div>';
  }
  function addCard(vals, ownerId) {
    var at = tick(), me = state.viewer;
    state.nextHand = (state.nextHand || 0) + 1;
    var c = {
      id: TEAM ? "H" + uniq() : "H" + state.nextHand, hours: vals.hours ? Math.max(0.25, +vals.hours) : null, title: vals.title, desc: vals.desc || "", due: vals.due || null, priority: vals.priority || "Medium",
      stage: vals.stage === "doing" ? "doing" : "todo", owner: ownerId || null, draftOwner: ownerId || null,
      meeting: null, fromMeeting: false, addedBy: me, addedAt: at,
      status: !ownerId ? "needs-owner" : ownerId === me ? "confirmed" : "draft",
      producesWork: !!vals.checkWhenDone, checkWhenDone: !!vals.checkWhenDone, evidence: [],
      draftedAt: at, suggested: null, quote: []
    };
    if (!ownerId) c.followedBy = null;
    c.versions = [{ n: 1, at: at, by: me, fields: pick(c), note: "Added by " + mname(me) }];
    c.history = [hist(at, !ownerId ? "Added by hand with no owner: on the board as Needs an owner"
      : ownerId === me ? "Added by hand" : "Added by hand for " + mname(ownerId) + " to confirm", me, "By hand")];
    state.cards.push(c);
    ui.newErr = "";
    save();
    if (c.status === "draft") {
      go("#/board");
      toast("Sent to " + esc(mname(ownerId)) + " to confirm: " + esc(c.title));
    } else {
      setFlash(c.id); go("#/board");
      toast((c.status === "needs-owner" ? "On the board as Needs an owner: " : "On the board: ") + esc(c.title) + ' <a href="#/card/' + esc(c.id) + '">View card</a>');
    }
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
  // Anyone can give a "Needs an owner" card to a member (open point 2, decided 3 Dec).
  function assignForm(c) {
    var me = state.viewer;
    var opts = D.members.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === me ? " selected" : "") + ">" + esc(m.name) + (m.id === me ? " (you)" : "") + "</option>";
    }).join("");
    return '<form class="assign" data-form="assign" data-id="' + esc(c.id) + '"><label for="f-owner">Give it to</label>' +
      '<div class="assign-row"><select id="f-owner" name="owner" data-mode="assign">' + opts + '</select><button type="submit" class="btn btn-primary btn-sm">Assign</button></div>' +
      '<div class="help" data-owner-help aria-live="polite">' + esc(ownerHelp(me, "assign")) + "</div></form>";
  }
  function assignOwner(c, ownerId) {
    if (!c || c.status !== "needs-owner" || !member(ownerId)) return;
    var at = tick(), me = state.viewer;
    c.owner = ownerId; c.draftOwner = ownerId;
    if (ownerId === me) {
      c.status = "confirmed"; c.assignedBy = null;
      c.history.push(hist(at, "Taken by " + mname(me), me, "By hand"));
      save(); setFlash(c.id); render();
      toast("You own this card now: " + esc(c.title));
    } else {
      // Like any card given to someone: they confirm it first, with the usual reminder (Q7, Q12).
      c.status = "draft"; c.waiting = false; c.draftedAt = at; c.assignedBy = me;
      c.history.push(hist(at, "Given to " + mname(ownerId) + " by " + mname(me) + ", to confirm", me, "By hand"));
      save(); go("#/board");
      toast("Sent to " + esc(mname(ownerId)) + " to confirm: " + esc(c.title));
    }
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
    var head = '<div class="page-head"><div>' + crumbs + "<h1>Card</h1></div>" + (actions ? '<div class="head-actions">' + actions + "</div>" : "") + "</div>";
    var ownerRow = c.status === "needs-owner"
      ? '<div class="v"><span class="chip needs">Needs an owner</span></div><div class="reason" style="margin-top:6px">' + (c.followedBy ? "Followed up by " + esc(mname(c.followedBy)) : c.meeting ? "Nobody took it on in the meeting" : "Added by " + esc(mname(c.addedBy)) + " with no owner") + "</div>" + assignForm(c)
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
      (TEAM ? '<div class="side-row"><div class="k">Estimate</div><div class="v">' + esc(hoursText(c.hours)) + "</div></div>" : "") +
      checkRow +
      '<div class="side-row"><div class="k">From</div><div class="v">' + esc(fromLong(c)) + "</div></div>" +
      "</aside></div>";
  }
  function diffText(prev, next) {
    var out = [];
    if (prev.title !== next.title) out.push("title changed");
    if (prev.due !== next.due) out.push("due " + fmtDate(prev.due) + " → " + fmtDate(next.due));
    if (prev.priority !== next.priority) out.push("priority " + prev.priority + " → " + next.priority);
    if (prev.stage !== next.stage) out.push(STAGES[prev.stage] + " → " + STAGES[next.stage]);
    if (FLAG_RULE && !!prev.checkWhenDone !== !!next.checkWhenDone) out.push("check when done " + onOff(prev.checkWhenDone) + " → " + onOff(next.checkWhenDone));
    if ((prev.hours || null) !== (next.hours || null)) out.push("estimate " + hoursText(prev.hours) + " → " + hoursText(next.hours));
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
    var s = (IN_DEMO && X.checks[c.id]) || D.checks["default"];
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
      // (Whoever added a card by hand for someone else can see it, as they made it.)
      if (c.status === "draft" && !c.waiting && c.owner !== state.viewer && c.addedBy !== state.viewer && c.assignedBy !== state.viewer) return;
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
    ["title", "due", "priority", "stage", "desc", "hours"].forEach(function (k) {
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
      else if (f === "hours") c.hours = vals.hours ? Math.max(0.25, +vals.hours) : null; // empty: counts as 1 hour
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
  function othersCard(c) { return !!c.owner && c.owner !== state.viewer; }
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
    if (!c || !canDrag(c)) {
      ev.preventDefault();
      if (c && othersCard(c)) toast("This is " + esc(mname(c.owner)) + "'s card. Only they can move it.");
      return;
    }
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
      case "hand-to": ui.handTo = id; render(); restoreFocus('[data-act="hand-to"][data-id="' + id + '"]'); break;
      case "handoff": handOff(c, t.getAttribute("data-to")); break;
      case "go": ui.menu = false; go(id); break;
      case "switch-board": ui.menu = false; if (TEAM) TEAM.home(); break;
      case "sign-out": ui.menu = false; if (TEAM) TEAM.signOut(); break;
      case "copy-code":
        ui.menu = false; render();
        var code = TEAM.board.code;
        (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(function () { toast("Copied the board code " + esc(code)); }, function () { toast("The board code is " + esc(code)); });
        break;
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
        if (!IN_DEMO) break;
        clearInterval(recTimer);
        if (window.Transcriber) Transcriber.cancel();
        try { window.localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
        state = freshState(); ui.dialog = null; ui.editing = null; ui.uploadText = null; ui.uploadErr = ""; ui.evFile = null; ui.addMore = null;
        save(); go("#/board"); toast("Demo reset. Meeting 3 has not been recorded yet.");
        break;
      case "close-dialog": ui.dialog = null; render(); restoreFocus(ui.dialogReturn); break;
      case "rec-start": if (isLive()) { if (liveReady()) startLive(); } else startRecording(); break;
      case "rec-stop": stopRecording("record"); break;
      case "space-demo":
      case "space-real":
        var busyRec = ["loading", "recording", "stopping", "making"].indexOf(state.rec.status) >= 0;
        if (busyRec) { ui.menu = false; render(); toast("Finish or cancel the recording first."); break; }
        if (act === "space-demo" && !X) break;
        try { window.localStorage.setItem(SPACE_KEY, act === "space-demo" ? "demo" : "real"); } catch (e) { toast("This browser blocks saving, so the demo cannot open."); break; }
        if (window.Transcriber) Transcriber.cancel();
        location.hash = "#/board";
        location.reload();
        break;
      case "clear-skip":
        state.skip = 0; ui.menu = false; save(); render();
        toast("Back to today: " + esc(fmtStamp(now())) + ".");
        break;
      case "live-cancel": if (window.Transcriber) Transcriber.cancel(); state.rec = idleRec(curNo()); save(); render(); break;
      case "live-stop": if (state.rec.status === "recording") stopLive(); break;
      case "play": if (window.Transcriber) Transcriber.play(+id); break;
      case "live-make": if (state.rec.status === "naming") makeLive(); break;
      case "ask-discard": ui.dialog = { kind: "discard" }; ui.dialogReturn = '[data-act="ask-discard"]'; render(); break;
      case "do-discard":
        if (window.Transcriber) Transcriber.forget();
        state.rec = idleRec(curNo()); ui.dialog = null; ui.namingErr = "";
        save(); render(); toast("Meeting discarded. Nothing was drafted.");
        break;
      case "rec-new": if (state.rec.status === "done") newMeeting(); break;
      case "pick-file": var fi = document.getElementById("up-file"); if (fi) fi.click(); break;
      case "pick-ev-file": var ef = document.getElementById("ev-file"); if (ef) ef.click(); break;
      case "up-go":
        var ta = document.getElementById("up-text");
        ui.uploadText = ta ? ta.value : "";
        if (!ui.uploadText.trim()) { ui.uploadErr = "Paste a transcript or choose a file first."; render(); break; }
        if (isLive()) {
          var parsed = parseTranscript(ui.uploadText);
          if (!parsed.lines.length) { ui.uploadErr = "No lines with a speaker's name were found. Each line needs one, like “Member A: I'll book the room.”"; render(); break; }
          var un = curNo();
          state.meetings[un] = state.meetings[un] || { label: "Meeting " + un, date: now().slice(0, 10) };
          state.rec = { status: "naming", source: "upload", heard: 0, meeting: un, mode: "live", lines: parsed.lines, speakers: parsed.speakers, error: "" };
          ui.uploadErr = ""; ui.namingErr = "";
          save(); location.replace("#/record");
          break;
        }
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
    if (kind === "assign") { assignOwner(c, form.elements.owner.value); return; }
    if (kind === "new") {
      if (!vals.title) { ui.newErr = "Give the card a title."; render(); restoreFocus("#f-title"); return; }
      addCard(vals, form.elements.owner.value);
      return;
    }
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
    if (ev.target.id === "f-owner") {
      var oh = document.querySelector("[data-owner-help]");
      if (oh) oh.textContent = ownerHelp(ev.target.value, ev.target.getAttribute("data-mode"));
      return;
    }
    if (act === "spk-member") {
      var sp = state.rec.speakers[+ev.target.getAttribute("data-spk")];
      if (sp) { sp.member = ev.target.value; ui.namingErr = ""; save(); render(); }
      return;
    }
    if (act === "line-spk") {
      var lid = +ev.target.getAttribute("data-id");
      state.rec.lines.forEach(function (l) { if (l.id === lid) l.spk = +ev.target.value; });
      save(); render();
      return;
    }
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
      return '<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">Reset the demo?</h2><p>The board goes back to how it was before Meeting 3, and any skipped days are cleared, so the next tester starts from the same place.</p><div class="row"><button class="btn" data-act="close-dialog">Cancel</button><button class="btn btn-primary" data-act="do-reset">Reset demo</button></div></div></div>';
    }
    if (ui.dialog.kind === "discard") {
      return '<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t"><h2 id="dlg-t">Discard this meeting?</h2><p>The transcript is thrown away and no cards are drafted. This cannot be undone.</p><div class="row"><button class="btn" data-act="close-dialog">Cancel</button><button class="btn btn-danger" data-act="do-discard">Discard meeting</button></div></div></div>';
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
      case "new": body = newCardScreen(); break;
      case "history": body = historyScreen(); break;
      case "team": body = teamScreen(); break;
      case "settings": body = TEAM ? TEAM.settingsScreen() : boardScreen(); break;
      default: body = boardScreen();
    }
    document.getElementById("app").innerHTML = topbar(r) + "<main>" + body + "</main>" + dialog();
    var titles = { record: "Record transcript", upload: "Upload a transcript", cards: "Your cards", card: ui.screen || "Card", board: "Board", history: "Change history", "new": "New card", team: "Team workload", settings: "Settings" };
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
    if (!state) return; // still on sign in or the home page
    ui.menu = false; ui.editing = null; ui.uploadErr = ""; ui.evidenceErr = ""; ui.newErr = ""; ui.evFile = null; ui.addMore = null;
    if (route().name !== "upload") ui.uploadText = null;
    var hadFocus = document.activeElement && document.activeElement !== document.body;
    render(); window.scrollTo(0, 0);
    if (hadFocus && !document.querySelector(".dialog")) focusTitle();
  });

  // Something is being typed or chosen: a change from someone else waits.
  function busyTyping() {
    var a = document.activeElement;
    return !!(ui.editing || ui.dialog || ui.menu || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest("main")));
  }
  function boot() {
    TEAM = window.TEAM || null;
    if (TEAM) {
      TEAM.attach({
        setRemote: function (r) {
          state.cards = r.cards; state.meetings = r.meetings || {}; state.nextHand = r.nextHand || 0;
          if (ui.editing && !cardById(ui.editing)) ui.editing = null;
          if (!busyTyping()) renderKeepScroll();
        },
        onLoad: function () { if (["cards", "team", "board", "card"].indexOf(route().name) >= 0 && !busyTyping()) renderKeepScroll(); },
        render: function () { renderKeepScroll(); },
        toast: function (h) { toast(h); }
      });
    }
    document.title = APP;
    state = load();
    save();
    render();
    checkHealth();
  }
  if (window.TeamGate) window.TeamGate.ready(boot); else boot();
})();

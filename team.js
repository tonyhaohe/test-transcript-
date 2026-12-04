/*
  Team layer for the real board: accounts, the home page (your boards, create
  a board, join with a code), keeping a board in step between everyone on it,
  calendar links, busyness from server.py, and phone notifications (PWA).

  It runs before app.js. The demo does not use it. When a board is opened it
  sets window.TEAM and starts app.js with that board's members and cards.
*/
(function () {
  "use strict";

  var D = window.APP_DATA;
  var TOKEN_KEY = "consilium-token";
  var BOARD_KEY = "consilium-current-board";
  var POLL_MS = 5000, LOAD_MS = 60000;
  var token = null, me = null, boards = [], view = { tab: "signin", err: "", busy: false };
  var bootApp = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { if (v == null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function app() { return document.getElementById("app"); }

  function api(method, path, body) {
    var opts = { method: method, headers: {}, cache: "no-store" };
    if (token) opts.headers.Authorization = "Bearer " + token;
    if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); opts.keepalive = opts.body.length < 60000; }
    return fetch("api/team/" + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && path !== "login") { signedOut(); throw new Error(j.error || "Please sign in again."); }
        if (!r.ok) throw new Error(j.error || "Something went wrong. Try again.");
        return j;
      });
    }, function () { throw new Error("Could not reach the server. Check your connection and try again."); });
  }

  /* ---------------- service worker (installable app, phone notifications) ---------------- */
  var swReg = null;
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then(function (r) { swReg = r; }, function () { /* not available */ });
  }

  /* ---------------- shared bits ---------------- */
  var LOGO = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="1" y="2" width="4.5" height="14" rx="1.3" fill="#fff"/><rect x="6.75" y="2" width="4.5" height="9.5" rx="1.3" fill="#fff"/><rect x="12.5" y="2" width="4.5" height="6" rx="1.3" fill="#fff"/></svg>';
  function bar(right) {
    return '<header class="topbar"><span class="brand"><span class="brand-mark">' + LOGO + '</span><span><div class="brand-name">' + esc(D.APP_NAME) + "</div>" +
      '<div class="brand-team">Your team boards</div></span></span><div class="spacer"></div>' + (right || "") + "</header>";
  }
  function demoBtn() { return window.DEMO_SCRIPT ? '<button class="btn btn-sm btn-ghost" data-tact="demo">View demo</button>' : ""; }

  /* ---------------- sign in / create account ---------------- */
  function authScreen() {
    var up = view.tab === "signup";
    document.title = (up ? "Create account" : "Sign in") + " · " + D.APP_NAME;
    app().innerHTML = bar(demoBtn()) + '<main><div class="team-auth panel">' +
      '<h1>' + (up ? "Create your account" : "Sign in") + "</h1>" +
      '<p class="sub">' + (up ? "Then make a board for your team, or join one with its code." : "Welcome back.") + "</p>" +
      '<form data-tform="' + (up ? "signup" : "login") + '" class="form">' +
      (up ? '<div class="field"><label for="t-name">Your name</label><input id="t-name" name="name" autocomplete="name" required></div>' : "") +
      '<div class="field"><label for="t-email">Email</label><input id="t-email" name="email" type="email" autocomplete="email" required></div>' +
      '<div class="field"><label for="t-pw">Password</label><input id="t-pw" name="password" type="password" minlength="6" autocomplete="' + (up ? "new-password" : "current-password") + '" required>' +
      (up ? '<div class="help">At least 6 characters.</div>' : "") + "</div>" +
      (view.err ? '<p class="err" role="alert">' + esc(view.err) + "</p>" : "") +
      '<div class="form-actions"><button class="btn btn-primary" type="submit"' + (view.busy ? " disabled" : "") + ">" + (up ? "Create account" : "Sign in") + "</button></div></form>" +
      '<p class="team-switch">' + (up ? 'Already have an account? <button class="linkish" data-tact="tab" data-tab="signin">Sign in</button>'
        : 'New here? <button class="linkish" data-tact="tab" data-tab="signup">Create an account</button>') + "</p></div></main>";
    var f = document.getElementById(up ? "t-name" : "t-email"); if (f) f.focus();
  }

  function signedOut() {
    token = null; me = null; set(TOKEN_KEY, null);
    if (window.TEAM) { location.reload(); return; }
    view = { tab: "signin", err: "", busy: false };
    authScreen();
  }

  /* ---------------- home: your boards ---------------- */
  function homeScreen() {
    document.title = "Your boards · " + D.APP_NAME;
    var list = boards.map(function (b) {
      return '<li class="team-board"><div><div class="tb-name">' + esc(b.name) + (b.leader ? ' <span class="chip lead">Leader</span>' : "") + '</div><div class="muted">Code <b class="code">' + esc(b.code) + "</b> · " + b.members + (b.members === 1 ? " member" : " members") + "</div></div>" +
        '<button class="btn btn-primary btn-sm" data-tact="open" data-id="' + esc(b.id) + '">Open</button></li>';
    }).join("") || '<li class="team-empty muted">No boards yet. Make one for your team, or join one with the code someone shared.</li>';
    app().innerHTML = bar(demoBtn() + '<span class="team-user">' + esc(me.name) + '</span><button class="btn btn-sm" data-tact="signout">Sign out</button>') +
      '<main><div class="page-head"><div><h1>Your boards</h1><p class="sub">Signed in as ' + esc(me.email) + "</p></div></div>" +
      (view.err ? '<p class="err" role="alert">' + esc(view.err) + "</p>" : "") +
      '<div class="team-home"><section class="panel"><h2>Boards</h2><ul class="team-boards">' + list + "</ul></section>" +
      '<div class="team-side"><section class="panel"><h2>Make a board</h2><p class="muted">You become its leader. Share its code so others can join.</p><form data-tform="create" class="team-inline"><label class="sr-only" for="t-bname">Board name</label><input id="t-bname" name="name" placeholder="Board name, e.g. HCI group project" required><button class="btn btn-primary" type="submit">Make board</button></form></section>' +
      '<section class="panel"><h2>Join a board</h2><p class="muted">Enter the 6-letter code the board\'s leader shared.</p><form data-tform="join" class="team-inline"><label class="sr-only" for="t-code">Board code</label><input id="t-code" name="code" placeholder="e.g. K7QM3P" autocapitalize="characters" maxlength="8" required><button class="btn" type="submit">Join</button></form></section></div></div></main>';
  }

  function goHome() {
    set(BOARD_KEY, null);
    if (window.TEAM) { location.hash = ""; location.reload(); return; }
    api("GET", "me").then(function (j) { me = j.user; boards = j.boards; view.err = ""; homeScreen(); }, function (e) { view.err = e.message; homeScreen(); });
  }

  /* ---------------- one open board ---------------- */
  var B = null; // { id, board, version, snap: {id: json}, inflight, dirty, timer, hooks, load }
  function cardKey(c) { var o = {}; for (var k in c) if (k !== "_t") o[k] = c[k]; return JSON.stringify(o); }
  function localKey() { return "consilium-local-" + B.id; }

  function openBoard(bid) {
    app().innerHTML = '<main><div class="panel making"><div class="spinner" aria-hidden="true"></div><h2>Opening the board</h2></div></main>';
    api("GET", "board/" + bid).then(function (j) {
      set(BOARD_KEY, bid);
      B = { id: bid, board: j.board, version: j.version, snap: {}, inflight: false, dirty: false, timer: null, hooks: null, load: null, loadErr: "", state: j.state };
      j.state.cards.forEach(function (c) { B.snap[c.id] = cardKey(c); });
      setMembers(j.members);
      D.team = j.board.name;
      D.startViewer = me.id;
      window.TEAM = TEAM;
      bootApp();
      setInterval(poll, POLL_MS);
      setInterval(refreshLoad, LOAD_MS);
      refreshLoad();
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) { poll(); refreshLoad(); }
        else if (B.timer) { clearTimeout(B.timer); B.timer = null; sync(); } // the app is being closed: send changes now
      });
    }, function (e) { set(BOARD_KEY, null); view.err = e.message; goHome(); });
  }
  function setMembers(list) {
    // Changed in place, so app.js keeps seeing the same list.
    D.members.length = 0;
    list.forEach(function (m) { D.members.push({ id: m.id, name: m.name, colour: m.colour, initials: m.initials, calendar: m.calendar }); });
    if (B) B.memberInfo = list;
  }

  function rawState() {
    var local = {};
    try { local = JSON.parse(get(localKey()) || "{}") || {}; } catch (e) { local = {}; }
    return { v: 2, viewer: me.id, skip: local.skip || 0, meetings: B.state.meetings || {}, cards: B.state.cards || [], nextHand: B.state.nextHand || 0, rec: local.rec || null };
  }

  // app.js calls this every time it saves.
  function save(state) {
    set(localKey(), JSON.stringify({ rec: state.rec, skip: state.skip || 0 }));
    B.appState = state;
    if (B.inflight) { B.dirty = true; return; }
    clearTimeout(B.timer);
    B.timer = setTimeout(sync, 250);
  }
  function sync() {
    B.timer = null;
    var st = B.appState;
    if (!st) return;
    var now = Date.now();
    var changed = st.cards.filter(function (c) { return B.snap[c.id] !== cardKey(c); });
    changed.forEach(function (c) { c._t = now; });
    var meetingsChanged = JSON.stringify(st.meetings || {}) !== JSON.stringify(B.state.meetings || {});
    if (!changed.length && !meetingsChanged && (st.nextHand || 0) <= (B.state.nextHand || 0)) return;
    B.inflight = true; B.dirty = false;
    api("POST", "board/" + B.id + "/sync", { cards: changed, meetings: st.meetings, nextHand: st.nextHand || 0 }).then(function (j) {
      B.inflight = false; B.offline = false;
      if (B.dirty) { B.dirty = false; sync(); return; } // more changes came in meanwhile: send them first
      apply(j);
    }, function (e) {
      B.inflight = false; B.offline = true;
      if (B.hooks) B.hooks.toast("Not saved to the team yet: " + esc(e.message) + " Trying again.");
      setTimeout(sync, 5000);
    });
  }
  function apply(j) {
    B.version = j.version;
    B.state = j.state;
    B.snap = {};
    j.state.cards.forEach(function (c) { B.snap[c.id] = cardKey(c); });
    if (j.members) setMembers(j.members);
    if (B.hooks) B.hooks.setRemote(j.state);
    refreshLoad();
  }
  function poll() {
    if (!B || B.inflight || document.hidden) return;
    var pending = B.appState && B.appState.cards.some(function (c) { return B.snap[c.id] !== cardKey(c); });
    if (pending) return;
    api("GET", "board/" + B.id + "?v=" + B.version).then(function (j) {
      if (j.same || B.inflight || B.dirty) return;
      apply(j);
    }, function () { /* try again next time */ });
  }
  var loadBusy = false, loadAgain = false;
  function refreshLoad() {
    if (!B) return;
    if (loadBusy) { loadAgain = true; return; } // run once more when this one ends, so it is never stale
    loadBusy = true; loadAgain = false;
    api("GET", "board/" + B.id + "/load").then(function (j) {
      loadBusy = false; B.load = j; B.loadErr = "";
      if (loadAgain) refreshLoad(); else if (B.hooks) B.hooks.onLoad();
    }, function (e) { loadBusy = false; B.loadErr = e.message; if (loadAgain) refreshLoad(); });
  }

  /* ---------------- phone notifications ---------------- */
  function b64ToBytes(s) {
    var pad = "=".repeat((4 - s.length % 4) % 4), raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); }
  function standalone() { return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true; }
  function pushSupport() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      return isIOS() && !standalone()
        ? "On iPhone, first add this app to your Home Screen: tap Share, then Add to Home Screen. Open it from there and turn notifications on."
        : "This browser cannot show notifications from web apps.";
    }
    if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return "Notifications need the app's https:// address (the one from Render).";
    return "";
  }
  var pushMsg = "";
  function enablePush() {
    var no = pushSupport();
    if (no) { pushMsg = no; rerender(); return; }
    pushMsg = "Asking your browser…"; rerender();
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") throw new Error("Notifications are blocked. Allow them for this site in your browser or phone settings, then try again.");
      return Promise.all([navigator.serviceWorker.ready, api("GET", "push-key")]);
    }).then(function (r) {
      if (!r[1].key) throw new Error(r[1].error || "The server cannot send notifications yet.");
      return r[0].pushManager.getSubscription().then(function (old) {
        return old || r[0].pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(r[1].key) });
      });
    }).then(function (sub) {
      return api("POST", "push/subscribe", { subscription: sub.toJSON() });
    }).then(function () {
      me.push = (me.push || 0) + 1; pushMsg = "Notifications are on for this device.";
      rerender();
    }, function (e) { pushMsg = e.message; rerender(); });
  }
  function testPush() {
    pushMsg = "Sending…"; rerender();
    api("POST", "push/test").then(function () { pushMsg = "Sent. It should arrive in a few seconds."; rerender(); }, function (e) { pushMsg = e.message; rerender(); });
  }

  /* ---------------- settings: calendar, notifications, this board ---------------- */
  var calMsg = "", calErr = false;
  var SAMPLES = ["alex", "sam", "priya", "jordan", "mei"];
  function settingsScreen() {
    var perm = "Notification" in window ? Notification.permission : "unsupported";
    var origin = location.origin + location.pathname.replace(/[^/]*$/, "");
    var members = (B.memberInfo || []).map(function (m) {
      return "<li>" + esc(m.name) + (m.id === me.id ? " (you)" : "") + (m.id === B.board.leaderId ? ' <span class="chip lead">Leader</span>' : "") + (m.calendar ? ' <span class="muted">· calendar linked</span>' : ' <span class="muted">· no calendar yet</span>') + "</li>";
    }).join("");
    return '<div class="page-head"><div><h1>Settings</h1><p class="sub">' + esc(me.name) + " · " + esc(me.email) + "</p></div></div>" +
      '<div class="team-settings">' +
      '<section class="panel"><h2>Your calendar</h2>' +
      "<p>Link your calendar so the board can see how full your week is. Only your total hours are used: nobody else sees your events or this link.</p>" +
      '<details class="howto"><summary>Where do I find the link?</summary><p><b>Google Calendar</b> (on a computer): Settings → click your calendar on the left → Integrate calendar → copy <b>Secret address in iCal format</b>.</p>' +
      "<p><b>Outlook</b>: Settings → Calendar → Shared calendars → Publish a calendar → choose your calendar and <b>Can view all details</b> → Publish → copy the <b>ICS</b> link.</p>" +
      "<p><b>Apple Calendar</b>: share the calendar as a Public Calendar and copy its link.</p></details>" +
      '<form data-tform="calendar" class="team-inline"><label class="sr-only" for="t-cal">Calendar link</label><input id="t-cal" name="url" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value="' + esc(me.calendarUrl || "") + '"><button class="btn btn-primary" type="submit">Save</button>' +
      (me.calendar ? '<button class="btn" type="button" data-tact="cal-remove">Remove</button>' : "") + "</form>" +
      (calMsg ? '<p class="' + (calErr ? "err" : "ok-line") + '" role="status">' + esc(calMsg) + "</p>" : "") +
      '<p class="fine">Trying it out? Use a sample calendar: ' + SAMPLES.map(function (s) {
        return '<button class="linkish" data-tact="cal-sample" data-url="' + esc(origin + "samples/" + s + ".ics") + '">' + s.charAt(0).toUpperCase() + s.slice(1) + "</button>";
      }).join(" · ") + "</p></section>" +
      '<section class="panel"><h2>Phone notifications</h2>' +
      "<p>A gentle nudge when your week is much fuller than the team's, and when someone hands you a card. At most one busy-week nudge a week.</p>" +
      '<div class="form-actions">' + (perm === "granted" && me.push ? '<button class="btn" data-tact="push-test">Send a test notification</button><button class="btn btn-ghost" data-tact="push-on">Set up again on this device</button>'
        : '<button class="btn btn-primary" data-tact="push-on">Turn on notifications</button>') + "</div>" +
      (pushMsg ? '<p class="fine" role="status">' + esc(pushMsg) + "</p>" : "") +
      (isIOS() && !standalone() ? '<p class="fine">On iPhone: tap Share, then <b>Add to Home Screen</b>, and open the app from there first.</p>' : "") + "</section>" +
      '<section class="panel"><h2>This board</h2><p><b>' + esc(B.board.name) + "</b>" + (B.board.leader ? ' <span class="chip lead">You lead it</span>' : "") + "</p>" +
      '<p>Join code: <b class="code">' + esc(B.board.code) + '</b> <button class="btn btn-sm" data-tact="copy-code">Copy</button></p>' +
      '<div class="section-label">Members</div><ul class="team-members">' + members + "</ul>" +
      '<div class="form-actions"><button class="btn" data-tact="home">Switch board</button><button class="btn btn-ghost" data-tact="signout">Sign out</button></div></section>' +
      "</div>";
  }
  function saveCalendar(url) {
    calMsg = "Checking the link…"; calErr = false; rerender();
    api("POST", "calendar", { url: url }).then(function (j) {
      me.calendar = j.calendar; me.calendarUrl = url;
      calErr = false;
      calMsg = !url ? "Calendar removed." : "Linked. This week it shows " + j.week.events + (j.week.events === 1 ? " work event" : " work events") + ", " + j.week.hours + " hours (meals, gym and all-day events are left out).";
      return api("GET", "board/" + B.id).then(apply);
    }).then(function () { rerender(); }, function (e) { calErr = true; calMsg = e.message; rerender(); });
  }
  function rerender() {
    if (B && B.hooks) B.hooks.render();
  }

  /* ---------------- events (only elements marked data-tact / data-tform) ---------------- */
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-tact]");
    if (!t) return;
    var a = t.getAttribute("data-tact");
    if (a === "tab") { view.tab = t.getAttribute("data-tab"); view.err = ""; authScreen(); }
    else if (a === "demo") { set("consilium-space", "demo"); location.hash = "#/board"; location.reload(); }
    else if (a === "signout") { api("POST", "logout").then(signedOut, signedOut); }
    else if (a === "open") openBoard(t.getAttribute("data-id"));
    else if (a === "home") goHome();
    else if (a === "push-on") enablePush();
    else if (a === "push-test") testPush();
    else if (a === "cal-remove") saveCalendar("");
    else if (a === "cal-sample") { var u = t.getAttribute("data-url"); var inp = document.getElementById("t-cal"); if (inp) inp.value = u; saveCalendar(u); }
    else if (a === "copy-code") {
      var code = B.board.code;
      (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(function () { B.hooks.toast("Copied the code " + esc(code)); }, function () { B.hooks.toast("The code is " + esc(code)); });
    }
  });
  document.addEventListener("submit", function (ev) {
    var f = ev.target, kind = f.getAttribute("data-tform");
    if (!kind) return;
    ev.preventDefault();
    var val = function (n) { return f.elements[n] ? f.elements[n].value.trim() : ""; };
    if (kind === "login" || kind === "signup") {
      view.busy = true; view.err = "";
      var body = { email: val("email"), password: f.elements.password.value };
      if (kind === "signup") body.name = val("name");
      api("POST", kind, body).then(function (j) {
        token = j.token; set(TOKEN_KEY, token); me = j.user; view.busy = false; goHome();
      }, function (e) { view.busy = false; view.err = e.message; authScreen(); var p = document.getElementById("t-email"); if (p && kind === "login") p.value = body.email; });
    } else if (kind === "create") {
      api("POST", "boards", { name: val("name") }).then(function (b) { openBoard(b.id); }, function (e) { view.err = e.message; homeScreen(); });
    } else if (kind === "join") {
      api("POST", "join", { code: val("code") }).then(function (b) { openBoard(b.id); }, function (e) { view.err = e.message; homeScreen(); });
    } else if (kind === "calendar") {
      saveCalendar(val("url"));
    }
  });

  /* ---------------- what app.js uses ---------------- */
  var TEAM = {
    get me() { return me; },
    get board() { return B.board; },
    get isLeader() { return !!B.board.leader; },
    get load() { return B.load; },
    get loadErr() { return B.loadErr; },
    rawState: rawState,
    save: save,
    attach: function (hooks) { B.hooks = hooks; },
    refreshLoad: refreshLoad,
    settingsScreen: settingsScreen,
    home: goHome,
    signOut: function () { api("POST", "logout").then(signedOut, signedOut); }
  };

  /* ---------------- start ---------------- */
  window.TeamGate = {
    ready: function (boot) {
      bootApp = boot;
      var demo = window.DEMO_SCRIPT && get("consilium-space") === "demo";
      if (demo) { boot(); return; }
      if (location.protocol === "file:") {
        app().innerHTML = bar(demoBtn()) + '<main><div class="panel team-auth"><h1>Start the app with server.py</h1><p>Accounts and team boards need the server. In this folder run <code>python3 server.py</code>, then open <b>http://localhost:8000</b>. The README has the details.</p></div></main>';
        return;
      }
      token = get(TOKEN_KEY);
      if (!token) { authScreen(); return; }
      api("GET", "me").then(function (j) {
        me = j.user; boards = j.boards;
        var want = get(BOARD_KEY);
        if (want && boards.some(function (b) { return b.id === want; })) openBoard(want);
        else homeScreen();
      }, function (e) { if (token) { view.err = e.message; authScreen(); } });
    }
  };
})();
